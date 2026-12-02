import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

async function contracts() {
  const path = new URL('../docs/.vitepress/theme/logica/contracts.js', import.meta.url)
  assert.ok(await readFile(path).catch(() => null), 'Assistant contracts must exist')
  return import(path)
}

test('baseline prompt preserves user text and sends no prior turns or answer fields', async () => {
  const { buildMessages } = await contracts()
  assert.deepEqual(buildMessages({ databaseName: 'studio', schema: 'Tables:\n- prints\n', question: ' Count prints? ',
    history: 'DO NOT SEND', difficulty: 'DO NOT SEND', referenceSQL: 'DO NOT SEND' }), [
    { role: 'system', content: "You are an expert Logica programmer. Generate a Logica program for SQLite that answers the user's question. Return only the Logica program. The final predicate must be named Report. Do not include Markdown, comments, or explanations." },
    { role: 'user', content: 'Database name: studio\n\nDatabase schema:\nTables:\n- prints\n\n\nQuestion:\n Count prints? ' },
  ])
  for (const field of ['databaseName', 'schema', 'question']) {
    assert.throws(() => buildMessages({ databaseName: 'd', schema: 's', question: 'q', [field]: '  ' }), /required/)
  }
})

test('record and default paths respect site bases, relative assets and explicit HTTPS overrides', async () => {
  const { modelRecordURL, resolveModelRecord } = await contracts()
  assert.equal(modelRecordURL('/project/', '', 'https://example.org/project/guide/'), 'https://example.org/project/models/text-to-logica/webllm-model-record.json')
  assert.equal(modelRecordURL('/', 'https://models.example.org/v1/record.json', 'https://example.org/'), 'https://models.example.org/v1/record.json')
  const record = resolveModelRecord({ model_id: 'immutable-q4f16', model: './mlc/', model_lib: './model.wasm',
    required_features: ['shader-f16'], overrides: { context_window_size: 4096, prefill_chunk_size: 1024 } }, 'http://localhost:8000/v1/record.json')
  assert.equal(record.model, 'http://localhost:8000/v1/mlc/')
  assert.equal(record.model_lib, 'http://localhost:8000/v1/model.wasm')
  assert.equal(record.overrides.context_window_size, 4096)
})

test('invalid model URLs, unsupported records and changed context fail before loading', async () => {
  const { resolveModelRecord } = await contracts()
  const record = { model_id: 'fixture', model: './mlc/', model_lib: './model.wasm', required_features: ['shader-f16'] }
  for (const url of ['javascript:alert(1)', 'data:text/plain,x', 'https://user:pass@example.org/model']) {
    assert.throws(() => resolveModelRecord({ ...record, model: url }, 'https://example.org/config.json'), /HTTP|credentials/)
  }
  assert.throws(() => resolveModelRecord({ ...record, model_id: '' }, 'https://example.org/config.json'), /model_id/)
  assert.throws(() => resolveModelRecord({ ...record, required_features: [] }, 'https://example.org/config.json'), /shader-f16/)
  assert.throws(() => resolveModelRecord({ ...record, overrides: { context_window_size: 8192 } }, 'https://example.org/config.json'), /4096/)
})

test('example is original and describes schema identifiers explicitly', async () => {
  const { EXAMPLE } = await contracts()
  assert.equal(EXAMPLE.databaseName, 'company')
  assert.match(EXAMPLE.schema, /^Tables:\n- employees\n/)
  assert.match(EXAMPLE.schema, /salary -> salary: number/)
  assert.match(EXAMPLE.schema, /Foreign keys:\n- employees\.department_id -> departments\.department_id$/)
  assert.match(EXAMPLE.question, /How many employees work in each department/)
})
