// WebLLM model lifecycle (load, generate, cancel, unload) for the assistant.
import { buildMessages, GENERATION_TOKENS, resolveModelRecord } from './contracts.js'

export function normalizeError(error) {
  return error instanceof Error ? error : new Error(String(error?.message ?? error ?? 'The model stopped unexpectedly.'))
}

export async function checkWebGPU() {
  if (!globalThis.isSecureContext || !globalThis.navigator?.gpu) {
    throw new Error('WebGPU is unavailable. Use a current WebGPU-capable browser over HTTPS or localhost.')
  }
  const adapter = await navigator.gpu.requestAdapter()
  if (!adapter) throw new Error('No compatible GPU was found. Check that hardware acceleration is enabled in your browser.')
  if (!adapter.features.has('shader-f16')) {
    throw new Error('This model needs shader-f16 support, which this browser or GPU does not provide.')
  }
  return { shaderF16: true }
}

async function fetchRecord(url, signal) {
  const response = await fetch(url, { signal, credentials: 'omit' })
  if (!response.ok) throw new Error('The model download is not available yet. Please try again later.')
  try { return await response.json() }
  catch { throw new Error('The model download configuration is unavailable. Please try again later.') }
}

async function runtimeFactory({ record, onProgress, onError }) {
  const { WebWorkerMLCEngine } = await import('@mlc-ai/web-llm')
  // Keep this literal new Worker/new URL expression for Vite's asset bundler.
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  worker.addEventListener('error', event => onError(new Error(event.message || 'The model worker stopped. Reload the model to try again.')))
  worker.addEventListener('messageerror', () => onError(new Error('The model worker sent an unreadable response.')))
  const engine = new WebWorkerMLCEngine(worker, {
    appConfig: { model_list: [record], useIndexedDBCache: false },
    initProgressCallback: onProgress, logLevel: 'WARN',
  })
  return { engine, terminate: () => worker.terminate() }
}

/** In-memory only. Construction and opening the panel cause no model downloads. */
export class LogicaAssistant {
  constructor(options = {}) {
    this.options = { checkSupport: checkWebGPU, fetchRecord, runtimeFactory,
      onState: () => {}, onProgress: () => {}, onError: () => {}, ...options }
    this.state = 'idle'
    this.epoch = 0
    this.operation = null
    this.runtime = null
    this.record = null
  }

  setState(state) { this.state = state; this.options.onState(state) }

  async operationRun(state, task) {
    if (this.operation) throw new Error('Another model operation is in progress.')
    const operation = { controller: new AbortController(), epoch: this.epoch }
    const stopped = new Promise((_, reject) => { operation.reject = reject })
    this.operation = operation
    this.setState(state)
    try {
      const result = await Promise.race([task(operation), stopped])
      operation.controller.signal.throwIfAborted()
      if (this.operation === operation) this.setState('ready')
      return result
    } catch (failure) {
      const error = normalizeError(failure)
      if (error.name !== 'AbortError' && this.operation === operation) {
        operation.controller.abort(error)
        this.runtime?.terminate()
        this.runtime = null
        this.setState('error')
      }
      throw error
    } finally {
      if (this.operation === operation) this.operation = null
    }
  }

  async load(configURL) {
    const url = new URL(configURL, globalThis.location?.href)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new Error('Model configuration requires an HTTP(S) URL without credentials.')
    }
    if (this.operation) throw new Error('Another model operation is in progress.')
    this.runtime?.terminate()
    this.runtime = null
    const epoch = ++this.epoch
    return this.operationRun('loading', async operation => {
      const signal = operation.controller.signal
      await this.options.checkSupport()
      signal.throwIfAborted()
      this.record = resolveModelRecord(await this.options.fetchRecord(url.href, signal), url.href)
      signal.throwIfAborted()
      const runtime = await this.options.runtimeFactory({ record: this.record,
        onProgress: value => { if (this.epoch === epoch && !signal.aborted) this.options.onProgress(value) },
        onError: failure => {
          if (this.epoch !== epoch) return
          const error = normalizeError(failure)
          if (this.operation) this.operation.reject(error)
          else {
            this.runtime?.terminate()
            this.runtime = null
            this.setState('error')
            this.options.onError(error)
          }
        } })
      if (signal.aborted) { runtime.terminate(); signal.throwIfAborted() }
      this.runtime = runtime
      await runtime.engine.reload(this.record.model_id)
      return { modelId: this.record.model_id }
    })
  }

  async generate(input, { onText = () => {} } = {}) {
    if (!this.runtime || this.state !== 'ready') throw new Error('Load the model and wait until it is ready before generating.')
    const messages = buildMessages(input)
    return this.operationRun('generating', async operation => {
      const engine = this.runtime.engine
      await engine.resetChat()
      operation.controller.signal.throwIfAborted()
      const started = performance.now()
      let text = '', usage = null, finishReason = null
      const decoding = { temperature: 0, top_p: 1, seed: 13, repetition_penalty: 1,
        frequency_penalty: 0, presence_penalty: 0, max_tokens: GENERATION_TOKENS }
      const stream = await engine.chat.completions.create({ messages, ...decoding,
        stream: true, stream_options: { include_usage: true }, extra_body: { resumable: { enabled: false } } })
      for await (const chunk of stream) {
        operation.controller.signal.throwIfAborted()
        const delta = chunk.choices?.[0]?.delta?.content ?? ''
        text += delta
        if (delta) onText(text)
        usage = chunk.usage ?? usage
        finishReason = chunk.choices?.[0]?.finish_reason ?? finishReason
      }
      return { text, modelId: this.record.model_id, finishReason, decoding,
        tokens: { prompt: usage?.prompt_tokens ?? null, completion: usage?.completion_tokens ?? null },
        elapsedMs: performance.now() - started }
    })
  }

  /** Termination interrupts both loading and inference; cached model files remain. */
  cancel() {
    const error = new DOMException('Stopped. Load the model again to continue.', 'AbortError')
    ++this.epoch
    const operation = this.operation
    this.operation = null
    operation?.controller.abort(error)
    operation?.reject(error)
    this.runtime?.terminate()
    this.runtime = null
    this.setState('idle')
  }

  unload() { this.cancel() }
  dispose() { this.cancel() }
}
