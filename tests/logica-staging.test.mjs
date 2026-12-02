import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

test('staging writes only a small validated record and never copies model assets', async () => {
  const script = new URL('../scripts/stage-logica-model.mjs', import.meta.url)
  assert.ok(await readFile(script).catch(() => null), 'Record staging helper must exist')
  const directory = await mkdtemp(join(tmpdir(), 'logica-stage-'))
  const source = join(directory, 'source.json'), output = join(directory, 'record.json')
  const record = { model_id: 'content-addressed-q4f16', model: './mlc/', model_lib: './model.wasm',
    required_features: ['shader-f16'], overrides: { context_window_size: 4096 } }
  await writeFile(source, JSON.stringify(record))
  const args = [script.pathname, '--record', source, '--asset-base', 'https://models.example.org/immutable/', '--output', output]
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), { ...record,
    model: 'https://models.example.org/immutable/mlc/', model_lib: 'https://models.example.org/immutable/model.wasm' })
  assert.deepEqual(JSON.parse(await readFile(source, 'utf8')), record)
  const again = spawnSync(process.execPath, args, { encoding: 'utf8' })
  assert.notEqual(again.status, 0)
  assert.match(again.stderr, /exist/i)
})
