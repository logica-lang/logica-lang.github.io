import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const input = { databaseName: 'studio', schema: 'Tables:\n- prints', question: 'Count prints' }
const url = 'http://localhost:8000/model/record.json'

async function api() {
  const path = new URL('../docs/.vitepress/theme/logica/assistant.js', import.meta.url)
  assert.ok(await readFile(path).catch(() => null), 'Assistant lifecycle must exist')
  return import(path)
}

function dependencies(changes = {}) {
  const calls = []
  const engine = {
    async reload(...args) { calls.push(['reload', ...args]) },
    async resetChat() { calls.push(['reset']) },
    chat: { completions: { async create(request) {
      calls.push(['generate', request])
      return (async function* () {
        yield { choices: [{ delta: { content: 'Report(' } }] }
        yield { choices: [{ delta: { content: 'total: 3);' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 42, completion_tokens: 7, total_tokens: 49 } }
      })()
    } } },
  }
  return { calls, engine, options: {
    checkSupport: async () => { calls.push(['support']); return { shaderF16: true } },
    fetchRecord: async () => { calls.push(['fetch']); return { model_id: 'fixture', model: './mlc/', model_lib: './model.wasm', required_features: ['shader-f16'] } },
    runtimeFactory: async hooks => { calls.push(['runtime', hooks]); return { engine, terminate() { calls.push(['terminate']) } } },
    ...changes,
  } }
}

test('construction is SSR-safe and inert; explicit load then fixed greedy streaming works', async () => {
  const { LogicaAssistant } = await api()
  const { calls, options } = dependencies()
  const assistant = new LogicaAssistant(options)
  assert.deepEqual(calls, [])
  await assistant.load(url)
  const text = []
  const result = await assistant.generate(input, { onText: value => text.push(value) })
  assert.deepEqual(text, ['Report(', 'Report(total: 3);'])
  assert.equal(result.text, 'Report(total: 3);')
  assert.equal(result.finishReason, 'stop')
  assert.equal(result.tokens.completion, 7)
  assert.equal(assistant.state, 'ready')
  const request = calls.find(c => c[0] === 'generate')[1]
  assert.equal(request.max_tokens, 512)
  assert.equal(request.temperature, 0)
  assert.equal(request.top_p, 1)
  assert.equal(request.seed, 13)
  assert.equal(request.messages.length, 2)
  assert.ok(calls.findIndex(c => c[0] === 'reset') < calls.findIndex(c => c[0] === 'generate'))
})

test('unsupported devices and missing records fail without creating a worker', async () => {
  const { LogicaAssistant } = await api()
  const a = dependencies({ checkSupport: async () => { throw new Error('WebGPU unavailable') } })
  await assert.rejects(new LogicaAssistant(a.options).load(url), /WebGPU/)
  assert.deepEqual(a.calls, [])
  const b = dependencies({ fetchRecord: async () => { throw new Error('Model download is not available yet') } })
  const assistant = new LogicaAssistant(b.options)
  await assert.rejects(assistant.load(url), /not available/)
  assert.equal(assistant.state, 'error')
  assert.equal(b.calls.some(c => c[0] === 'runtime'), false)
})

test('cancel settles a hung download; a late worker is terminated and cannot corrupt a reload', async () => {
  const { LogicaAssistant } = await api()
  let deliver
  const baseline = dependencies()
  let first = true
  const options = { ...baseline.options, runtimeFactory: hooks => {
    if (!first) return baseline.options.runtimeFactory(hooks)
    first = false
    return new Promise(resolve => { deliver = () => resolve({ engine: baseline.engine, terminate() { baseline.calls.push(['old-terminated']) } }) })
  } }
  const assistant = new LogicaAssistant(options)
  const load = assistant.load(url)
  await tick()
  assistant.cancel()
  await assert.rejects(load, { name: 'AbortError' })
  await assistant.load(url)
  deliver()
  await tick()
  assert.equal(assistant.state, 'ready')
  assert.ok(baseline.calls.some(c => c[0] === 'old-terminated'))
  assert.equal(baseline.calls.filter(c => c[0] === 'reload').length, 1)
})

test('stale worker errors/progress after unload do not affect the new model', async () => {
  const { LogicaAssistant } = await api()
  const progress = []
  const { calls, options } = dependencies({ onProgress: value => progress.push(value) })
  const assistant = new LogicaAssistant(options)
  await assistant.load(url)
  const old = calls.find(c => c[0] === 'runtime')[1]
  assistant.unload()
  await assistant.load(url)
  old.onError(new Error('old worker crashed'))
  old.onProgress({ progress: .9 })
  assert.equal(assistant.state, 'ready')
  assert.deepEqual(progress, [])
})

test('cancel stops an unfinished stream and prevents late tokens reaching the UI', async () => {
  const { LogicaAssistant } = await api()
  let resume
  const { engine, options } = dependencies()
  engine.chat.completions.create = async () => (async function* () {
    yield { choices: [{ delta: { content: 'partial' } }] }
    await new Promise(resolve => { resume = resolve })
    yield { choices: [{ delta: { content: 'stale' } }] }
  })()
  const assistant = new LogicaAssistant(options)
  await assistant.load(url)
  const text = []
  const run = assistant.generate(input, { onText: value => text.push(value) })
  await tick()
  assistant.cancel()
  await assert.rejects(run, { name: 'AbortError' })
  resume()
  await tick()
  assert.deepEqual(text, ['partial'])
  assert.equal(assistant.state, 'idle')
})

test('worker string failures invalidate the runtime and allow explicit retry', async () => {
  const { LogicaAssistant } = await api()
  const { calls, engine, options } = dependencies()
  engine.reload = async () => { throw 'fixture worker rejection' }
  const assistant = new LogicaAssistant(options)
  await assert.rejects(assistant.load(url), { message: 'fixture worker rejection' })
  assert.equal(assistant.state, 'error')
  assert.ok(calls.some(c => c[0] === 'terminate'))
  engine.reload = async () => {}
  await assistant.load(url)
  assert.equal(assistant.state, 'ready')
  assistant.dispose()
  assert.equal(assistant.state, 'idle')
})

test('concurrent generation is rejected and all requests reset history', async () => {
  const { LogicaAssistant } = await api()
  const { calls, options } = dependencies()
  const assistant = new LogicaAssistant(options)
  await assistant.load(url)
  const first = assistant.generate(input)
  await assert.rejects(assistant.generate(input), /progress|ready/)
  await first
  await assistant.generate({ ...input, question: 'Another question' })
  assert.equal(calls.filter(c => c[0] === 'reset').length, 2)
})

test('a worker error settles generation and prevents late stream tokens', async () => {
  const { LogicaAssistant } = await api()
  const { calls, engine, options } = dependencies()
  let resume
  engine.chat.completions.create = async () => (async function* () {
    yield { choices: [{ delta: { content: 'partial' } }] }
    await new Promise(resolve => { resume = resolve })
    yield { choices: [{ delta: { content: 'stale' } }] }
  })()
  const assistant = new LogicaAssistant(options)
  await assistant.load(url)
  const text = []
  const run = assistant.generate(input, { onText: value => text.push(value) })
  await tick()
  calls.find(c => c[0] === 'runtime')[1].onError(new Error('GPU worker failed'))
  await assert.rejects(run, /GPU worker failed/)
  resume()
  await tick()
  assert.deepEqual(text, ['partial'])
  assert.equal(assistant.state, 'error')
})
