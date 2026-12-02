<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { LogicaAssistant } from '../theme/logica/assistant.js'
import { EXAMPLE, modelRecordURL } from '../theme/logica/contracts.js'
import { handleComposerKeydown } from '../theme/logica/composer.js'
import { normalizeSchema } from '../theme/logica/schema.js'

// The prompt needs a database name; for the user's own tables, the schema and question carry the meaning.
const OWN_DATABASE = 'database'
const OWN_PLACEHOLDER = 'One table per line, e.g.\nemployees(employee_id, name, salary, department_id)\ndepartments(department_id, name)\n\nCREATE TABLE statements also work.'

const mounted = ref(false), open = ref(false), state = ref('idle'), progress = ref(0), error = ref('')
// schemaSource: 'none' | 'example' | 'own'. The example schema text is never shown; only its summary.
const schemaSource = ref('none'), ownSchema = ref(''), editing = ref(false), question = ref(''), turns = ref([])
const launcher = ref(null), panel = ref(null), transcript = ref(null), questionField = ref(null), schemaField = ref(null)
let assistant, previousFocus, nextId = 0
const busy = computed(() => state.value === 'loading' || state.value === 'generating')
const loaded = computed(() => state.value === 'ready' || state.value === 'generating')
const percent = computed(() => Math.round(Math.max(0, Math.min(1, progress.value)) * 100))
const schema = computed(() => schemaSource.value === 'example' ? EXAMPLE.schema : schemaSource.value === 'own' ? normalizeSchema(ownSchema.value) : '')
const hasSchema = computed(() => Boolean(schema.value.trim()))
const canSend = computed(() => state.value === 'ready' && hasSchema.value && question.value.trim())
const status = computed(() => ({ idle: 'Not loaded', error: 'Not loaded', loading: `Loading ${percent.value}%`, ready: 'Ready', generating: 'Writing…' })[state.value])

function openPanel() {
  previousFocus = document.activeElement
  open.value = true
  nextTick(() => panel.value?.focus())
}
function closePanel() {
  open.value = false
  nextTick(() => (previousFocus?.isConnected ? previousFocus : launcher.value)?.focus())
}
function scrollToEnd() {
  nextTick(() => { if (transcript.value) transcript.value.scrollTop = transcript.value.scrollHeight })
}
function useExample() {
  schemaSource.value = 'example'; editing.value = false
  nextTick(() => questionField.value?.focus())
}
function runExample() {
  useExample()
  question.value = EXAMPLE.question
  send()
}
function useOwnTables() {
  schemaSource.value = 'own'; editing.value = true
  nextTick(() => schemaField.value?.focus())
}
function doneEditing() {
  editing.value = false
  if (!ownSchema.value.trim()) schemaSource.value = 'none'
  nextTick(() => questionField.value?.focus())
}
async function start() {
  error.value = ''; progress.value = 0
  try {
    await assistant.load(modelRecordURL(import.meta.env.BASE_URL, import.meta.env.VITE_LOGICA_MODEL_RECORD_URL, window.location.href))
    nextTick(() => questionField.value?.focus())
  } catch (failure) {
    if (failure.name !== 'AbortError') error.value = failure.message
  }
}
async function send() {
  if (!canSend.value) return
  error.value = ''; editing.value = false
  const turn = reactive({ id: ++nextId, question: question.value, text: '', status: 'writing', note: '', copied: false })
  turns.value.push(turn)
  const input = { databaseName: schemaSource.value === 'example' ? EXAMPLE.databaseName : OWN_DATABASE, schema: schema.value, question: question.value }
  question.value = ''
  scrollToEnd()
  try {
    const result = await assistant.generate(input, { onText: text => { turn.text = text; scrollToEnd() } })
    turn.status = 'done'
    if (!turn.text.trim()) turn.note = 'The model returned nothing. Try a more specific question.'
    else if (result?.finishReason === 'length') turn.note = 'This query may be cut off. Try a shorter schema or question.'
  } catch (failure) {
    turn.status = 'done'
    turn.note = failure.name === 'AbortError' ? 'Stopped. Press Start to load the model again.'
      : failure.message.includes('context window') ? 'The schema and question are too long. Keep only the tables you need.' : failure.message
  }
  scrollToEnd()
}
function stop() { assistant.cancel() }
async function copy(turn) {
  try { await navigator.clipboard.writeText(turn.text); turn.copied = true; setTimeout(() => { turn.copied = false }, 2000) }
  catch { turn.note = 'Copy is not available here. Select the text to copy it.' }
}
onMounted(() => {
  assistant = new LogicaAssistant({ onState: value => { state.value = value },
    onProgress: value => { progress.value = Number(value.progress) || 0 }, onError: failure => { error.value = failure.message } })
  window.addEventListener('logica-assistant:open', openPanel)
  mounted.value = true
})
onBeforeUnmount(() => {
  window.removeEventListener('logica-assistant:open', openPanel)
  assistant?.dispose()
})
</script>

<template>
  <div v-if="mounted" class="logica-assistant">
    <section v-show="open" id="logica-assistant-panel" ref="panel" class="la-panel" role="dialog" aria-modal="false"
      aria-labelledby="logica-assistant-title" tabindex="-1" data-testid="logica-assistant-panel" @keydown.esc.stop.prevent="closePanel">
      <header class="la-header">
        <div class="la-title">
          <h2 id="logica-assistant-title">Ask Logica</h2>
          <span class="la-status" :data-state="state" data-testid="model-state" aria-live="polite"><i aria-hidden="true" />{{ status }}</span>
        </div>
        <button class="la-close" type="button" aria-label="Close" @click="closePanel">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
        </button>
      </header>

      <div ref="transcript" class="la-body">
        <div v-if="(state === 'idle' || state === 'error') && !turns.length" class="la-card">
          <h3>Ask your data a question, get a Logica query</h3>
          <div class="la-sample" aria-label="Example">
            <span>Tables</span><code>employees, departments</code>
            <span>Ask</span><em>{{ EXAMPLE.question }}</em>
          </div>
          <button type="button" class="la-primary" data-testid="model-load" @click="start">{{ state === 'error' ? 'Try again' : 'Start' }}</button>
          <p class="la-muted la-center">Runs privately in your browser · 900 MB one-time download · Chrome or Edge</p>
        </div>
        <div v-else-if="state === 'idle' || state === 'error'" class="la-banner">
          <span>Model is not loaded.</span>
          <button type="button" class="la-link" data-testid="model-load" @click="start">Start again</button>
        </div>

        <div v-if="state === 'loading'" class="la-card">
          <h3>Loading the model… {{ percent }}%</h3>
          <progress :value="percent" max="100" aria-label="Model loading progress" />
          <p class="la-muted">The first time can take a few minutes. Keep this tab open.</p>
          <button type="button" class="la-secondary" data-testid="cancel" @click="stop">Cancel</button>
        </div>

        <div v-if="loaded && !turns.length" class="la-card">
          <h3>Try it on a sample company database</h3>
          <div class="la-sample">
            <span>Tables</span><code>employees, departments</code>
            <span>Ask</span><em>{{ EXAMPLE.question }}</em>
          </div>
          <button type="button" class="la-primary" data-testid="use-example" :disabled="busy" @click="runExample">Run example</button>
          <p class="la-muted la-center">Or <button type="button" class="la-link" @click="useOwnTables">use your own tables</button></p>
        </div>

        <p v-if="error" class="la-note" role="alert" data-testid="assistant-error">{{ error }}</p>

        <div role="log" aria-label="Questions and Logica queries" class="la-turns">
          <article v-for="turn in turns" :key="turn.id" class="la-turn">
            <p class="la-question">{{ turn.question }}</p>
            <div class="la-answer-head">
              <span>Logica query</span>
              <button v-if="turn.text && turn.status === 'done'" type="button" class="la-link" data-testid="copy-draft" @click="copy(turn)">{{ turn.copied ? 'Copied ✓' : 'Copy' }}</button>
            </div>
            <pre v-if="turn.text" tabindex="0" aria-label="Logica query"><code data-testid="assistant-output">{{ turn.text }}</code></pre>
            <p v-else-if="turn.status === 'writing'" class="la-muted">Writing…</p>
            <p v-if="turn.note" class="la-note">{{ turn.note }}</p>
          </article>
        </div>
      </div>

      <form v-if="loaded" class="la-composer" @submit.prevent="send">
        <div class="la-schema-line">
          <template v-if="schemaSource === 'example'">
            <span>Tables: <strong>employees, departments</strong> (example)</span>
            <button type="button" class="la-link" :disabled="busy" @click="useOwnTables">Use my own tables</button>
          </template>
          <template v-else-if="schemaSource === 'own' && !editing">
            <span>Tables: <strong>your own</strong></span>
            <button type="button" class="la-link" :disabled="busy" @click="editing = true">Edit</button>
          </template>
          <template v-else-if="!editing">
            <span>No tables yet</span>
            <span class="la-choices">
              <button type="button" class="la-link" :disabled="busy" @click="useExample">Use example</button>
              <button type="button" class="la-link" :disabled="busy" @click="useOwnTables">Add my tables</button>
            </span>
          </template>
          <template v-else>
            <span>Your tables and columns</span>
            <button type="button" class="la-link" @click="doneEditing">Done</button>
          </template>
        </div>
        <textarea v-if="editing" id="logica-schema" ref="schemaField" v-model="ownSchema" data-testid="database-schema" rows="5" :disabled="busy"
          aria-label="Your tables and columns" :placeholder="OWN_PLACEHOLDER" spellcheck="false" autocapitalize="off" />
        <div class="la-ask">
          <label for="logica-question" class="la-sr-only">Question</label>
          <textarea id="logica-question" ref="questionField" v-model="question" data-testid="question-input" rows="1" :disabled="busy"
            :placeholder="hasSchema ? 'Ask a question about your data' : 'Choose tables above first'" spellcheck="false"
            @keydown="handleComposerKeydown($event, send)" />
          <button v-if="state === 'generating'" type="button" class="la-send" data-testid="cancel" aria-label="Stop writing" title="Stop" @click="stop">■</button>
          <button v-else type="submit" class="la-send" data-testid="generate" aria-label="Send question" title="Send (Enter)" :disabled="!canSend">↑</button>
        </div>
      </form>
      <p class="la-footer">Queries can contain mistakes. Review before running.</p>
    </section>

    <button ref="launcher" class="la-launcher" type="button" aria-label="Ask Logica" aria-controls="logica-assistant-panel"
      :aria-expanded="open" data-testid="logica-assistant-toggle" @click="open ? closePanel() : openPanel()">
      <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M23 13.5a9 9 0 0 1-9 9H6l-3 3V13.5a10 10 0 0 1 20 0Z" /></svg>
      <span>Ask Logica</span>
    </button>
  </div>
</template>

<style scoped>
.logica-assistant { --la-accent: var(--vp-c-brand-1, #3482fa); font-family: var(--vp-font-family-base); color: var(--vp-c-text-1); font-size: 14px; line-height: 1.5; }
.logica-assistant * { box-sizing: border-box; }
.la-launcher { position: fixed; z-index: 29; right: max(24px, env(safe-area-inset-right)); bottom: max(22px, env(safe-area-inset-bottom)); display: flex; align-items: center; gap: 8px; padding: 10px 16px 10px 13px; border-radius: 999px; color: white; font-weight: 600; background: var(--la-accent); box-shadow: 0 4px 16px rgb(0 0 0 / .15); cursor: pointer; }
.la-launcher svg { width: 20px; height: 20px; }
.la-panel { position: fixed; z-index: 29; right: max(24px, env(safe-area-inset-right)); bottom: calc(max(22px, env(safe-area-inset-bottom)) + 60px); width: 420px; max-width: calc(100vw - 32px); height: min(640px, calc(100dvh - 120px)); display: flex; flex-direction: column; border: 1px solid var(--vp-c-divider); border-radius: 14px; background: var(--vp-c-bg); box-shadow: 0 12px 48px rgb(0 0 0 / .16); overflow: hidden; }
.la-panel:focus { outline: none; }

.la-header { display: flex; align-items: center; justify-content: space-between; padding: 12px 12px 12px 16px; border-bottom: 1px solid var(--vp-c-divider); }
.la-title { display: flex; align-items: center; gap: 10px; }
.la-title h2 { margin: 0; padding: 0; border: 0; font-size: 15px; font-weight: 600; }
.la-status { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--vp-c-text-2); }
.la-status i { width: 7px; height: 7px; border-radius: 50%; background: var(--vp-c-text-3); }
.la-status[data-state="ready"] i { background: #2a9d63; }
.la-status[data-state="loading"] i, .la-status[data-state="generating"] i { background: var(--la-accent); }
.la-close { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 6px; color: var(--vp-c-text-2); cursor: pointer; }
.la-close:hover { background: var(--vp-c-bg-soft); }
.la-close svg { width: 18px; height: 18px; }

.la-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 16px; }
.la-card { padding: 16px; border: 1px solid var(--vp-c-divider); border-radius: 10px; background: var(--vp-c-bg-soft); }
.la-card h3 { margin: 0 0 12px; padding: 0; border: 0; font-size: 15px; font-weight: 600; }
.la-card progress { display: block; width: 100%; height: 6px; margin: 4px 0 8px; accent-color: var(--la-accent); }
.la-card progress + .la-muted { margin-bottom: 12px; }
.la-sample { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0 0 14px; padding: 10px 12px; border-radius: 8px; background: var(--vp-c-bg); font-size: 13px; }
.la-sample span { padding-top: 2px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--vp-c-text-3); }
.la-sample code { font-family: var(--vp-font-family-mono); font-size: 12px; }
.la-sample em { font-style: normal; }
.la-banner { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; padding: 8px 12px; border-radius: 8px; background: var(--vp-c-bg-soft); font-size: 13px; }
.la-primary, .la-secondary { padding: 8px 16px; border-radius: 8px; font-weight: 600; font-size: 13px; cursor: pointer; }
.la-primary { width: 100%; background: var(--la-accent); color: white; }
.la-primary:hover { opacity: .9; }
.la-secondary { border: 1px solid var(--vp-c-divider); background: var(--vp-c-bg); }
.la-secondary:hover { border-color: var(--la-accent); color: var(--la-accent); }
.la-link { color: var(--la-accent); font-size: inherit; cursor: pointer; }
.la-link:hover { text-decoration: underline; }
.la-muted { margin: 0; font-size: 12px; color: var(--vp-c-text-2); }
.la-center { margin-top: 10px; text-align: center; }
.la-note { margin: 6px 0 0; font-size: 12px; color: var(--vp-c-danger-1); overflow-wrap: anywhere; }

.la-turn + .la-turn { margin-top: 20px; }
.la-question { margin: 0 0 10px auto; width: fit-content; max-width: 85%; padding: 8px 12px; border-radius: 12px; background: var(--vp-c-brand-soft); white-space: pre-wrap; overflow-wrap: anywhere; }
.la-answer-head { display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 12px; font-weight: 600; color: var(--vp-c-text-2); }
.la-turn pre { margin: 0; padding: 12px; border-radius: 8px; background: var(--vp-code-block-bg); font-family: var(--vp-font-family-mono); font-size: 12.5px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }

.la-composer { padding: 10px 12px 0; border-top: 1px solid var(--vp-c-divider); }
.la-schema-line { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin: 0 2px 6px; font-size: 12px; color: var(--vp-c-text-2); }
.la-schema-line strong { font-weight: 600; color: var(--vp-c-text-1); }
.la-choices { display: flex; gap: 12px; }
.la-composer textarea { display: block; width: 100%; resize: none; border: 1px solid var(--vp-c-divider); border-radius: 8px; padding: 7px 10px; background: var(--vp-c-bg); color: var(--vp-c-text-1); font: inherit; font-size: 13px; }
#logica-schema { margin-bottom: 8px; font-family: var(--vp-font-family-mono); font-size: 12px; resize: vertical; max-height: 200px; }
.la-composer textarea:focus { outline: none; border-color: var(--la-accent); }
.la-ask { display: flex; gap: 8px; align-items: flex-end; }
.la-send { flex-shrink: 0; width: 36px; height: 36px; border-radius: 8px; background: var(--la-accent); color: white; font-size: 15px; cursor: pointer; }
.la-footer { margin: 0; padding: 8px 16px 10px; font-size: 11px; color: var(--vp-c-text-2); text-align: center; }

.logica-assistant button:disabled { opacity: .4; cursor: not-allowed; }
.logica-assistant button:focus-visible, .logica-assistant pre:focus-visible { outline: 2px solid var(--la-accent); outline-offset: 2px; }
.la-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
@media (max-width: 520px) {
  .la-launcher { right: 14px; bottom: 14px; padding: 11px; }
  .la-launcher span { display: none; }
  /* Stay below the navbar so its menu and search keep their layers. */
  .la-panel { top: calc(var(--vp-nav-height, 64px) + 8px); right: 8px; bottom: 70px; width: calc(100vw - 16px); max-width: none; height: auto; }
  .la-composer textarea { font-size: 16px; }
}
</style>
