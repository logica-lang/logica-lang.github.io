#!/usr/bin/env node
// Stage configuration only. No model copying, downloads or public uploads.
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { resolveModelRecord } from '../docs/.vitepress/theme/logica/contracts.js'

try {
  const { values } = parseArgs({ options: {
    record: { type: 'string' }, 'asset-base': { type: 'string' }, output: { type: 'string' },
  } })
  if (!values.record || !values['asset-base']) {
    throw new Error('Usage: npm run model:stage -- --record /path/record.json --asset-base https://host/immutable/ [--output path]')
  }
  const base = new URL(values['asset-base'])
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('Asset base must be an HTTP(S) directory URL without credentials, query or fragment.')
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/'
  const source = JSON.parse(await readFile(resolve(values.record), 'utf8'))
  const record = resolveModelRecord(source, new URL('webllm-model-record.json', base).href)
  const output = resolve(values.output || 'docs/public/models/text-to-logica/webllm-model-record.json')
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' })
  console.log(`Staged model record: ${output}\nNo model assets were copied or uploaded.`)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
