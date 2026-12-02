<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { LogicaAssistant } from '../theme/logica/assistant.js'
import { EXAMPLE, modelRecordURL } from '../theme/logica/contracts.js'
import { handleComposerKeydown } from '../theme/logica/composer.js'

// The prompt needs a database name; the schema and question carry the meaning.
const DEFAULT_DATABASE = 'database'

const mounted = ref(false), open = ref(false), state = ref('idle'), progress = ref(0), error = ref('')
const databaseName = ref(DEFAULT_DATABASE), schema = ref(''), question = ref(''), turns = ref([])
const launcher = ref(null), panel = ref(null), transcript = ref(null), questionField = ref(null), schemaField = ref(null)
let assistant, previousFocus, nextId = 0
const busy = computed(() => state.value === 'loading' || state.value === 'generating')
const percent = computed(() => Math.round(Math.max(0, Math.min(1, progress.value)) * 100))
const canSend = computed(() => state.value === 'ready' && schema.value.trim() && question.value.trim())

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
  databaseName.value = EXAMPLE.databaseName
  schema.value = EXAMPLE.schema
  question.value = EXAMPLE.question
  nextTick(() => questionField.value?.focus())
}
function onSchemaInput() {
  // Typing a new schema replaces the example's database name.
  if (databaseName.value === EXAMPLE.databaseName && schema.value !== EXAMPLE.schema) databaseName.value = DEFAULT_DATABASE
}
async function start() {
  error.value = ''; progress.value = 0
  try {
    await assistant.load(modelRecordURL(import.meta.env.BASE_URL, import.meta.env.VITE_LOGICA_MODEL_RECORD_URL, window.location.href))
    nextTick(() => (schema.value.trim() ? questionField : schemaField).value?.focus())
  } catch (failure) {
    if (failure.name !== 'AbortError') error.value = failure.message
  }
}
async function send() {
  if (!canSend.value) {
    if (state.value === 'ready' && !schema.value.trim()) schemaField.value?.focus()
    return
  }
  error.value = ''
  const turn = reactive({ id: ++nextId, question: question.value, text: '', status: 'writing', note: '' })
  turns.value.push(turn)
  const input = { databaseName: databaseName.value, schema: schema.value, question: question.value }
  question.value = ''
  scrollToEnd()
  try {
    const result = await assistant.generate(input, { onText: text => { turn.text = text; scrollToEnd() } })
    turn.status = 'done'
    if (!turn.text.trim()) turn.note = 'No draft returned. Try a more specific question.'
    else if (result?.finishReason === 'length') turn.note = 'Draft may be cut off. Try a shorter schema or question.'
  } catch (failure) {
    turn.status = 'done'
    turn.note = failure.name === 'AbortError' ? 'Stopped. Press Start to load the model again.'
      : failure.message.includes('context window') ? 'Schema and question are too long. Keep only the relevant tables.' : failure.message
  }
  scrollToEnd()
}
function stop() { assistant.cancel() }
async function copy(turn) {
  try { await navigator.clipboard.writeText(turn.text); turn.copied = true; setTimeout(() => { turn.copied = false }, 2000) }
  catch { turn.note = 'Copy is unavailable here. Select the text instead.' }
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
        <h2 id="logica-assistant-title">Ask Logica</h2>
        <button class="la-close" type="button" aria-label="Close" @click="closePanel">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
        </button>
      </header>

      <div ref="transcript" class="la-body" data-testid="model-state" :data-state="state">
        <div v-if="state === 'idle' || state === 'error'" class="la-intro" :class="{ 'la-intro-top': turns.length }">
          <p>Turn a question about your tables into a Logica query. Runs privately in your browser.</p>
          <button type="button" class="la-start" data-testid="model-load" @click="start">{{ state === 'error' ? 'Try again' : 'Start' }} · 900 MB download</button>
        </div>
        <div v-else-if="state === 'loading'" class="la-intro">
          <p>Loading model… first time takes a few minutes.</p>
          <progress :value="percent" max="100" aria-label="Model loading progress" />
          <button type="button" class="la-link" data-testid="cancel" @click="stop">Cancel</button>
        </div>
        <p v-else-if="!turns.length" class="la-hint">Paste your tables below, then ask a question. <button type="button" class="la-link" data-testid="use-example" @click="useExample">Try an example</button></p>

        <div role="log" aria-label="Questions and Logica drafts" class="la-turns">
          <article v-for="turn in turns" :key="turn.id" class="la-turn">
            <p class="la-question">{{ turn.question }}</p>
            <pre v-if="turn.text" tabindex="0" aria-label="Logica draft"><code data-testid="assistant-output">{{ turn.text }}</code></pre>
            <p v-else-if="turn.status === 'writing'" class="la-muted">Writing…</p>
            <p v-if="turn.note" class="la-note">{{ turn.note }}</p>
            <button v-if="turn.text && turn.status === 'done'" type="button" class="la-link la-copy" data-testid="copy-draft" @click="copy(turn)">{{ turn.copied ? 'Copied' : 'Copy' }}</button>
          </article>
        </div>
        <p v-if="error" class="la-note" role="alert" data-testid="assistant-error">{{ error }}</p>
      </div>

      <form v-if="state === 'ready' || state === 'generating'" class="la-composer" @submit.prevent="send">
        <label for="logica-schema" class="la-label">Schema</label>
        <textarea id="logica-schema" ref="schemaField" v-model="schema" data-testid="database-schema" rows="2" :disabled="busy"
          :placeholder="EXAMPLE.schema" spellcheck="false" autocapitalize="off" @input="onSchemaInput" />
        <div class="la-ask">
          <label for="logica-question" class="la-sr-only">Question</label>
          <textarea id="logica-question" ref="questionField" v-model="question" data-testid="question-input" rows="1" :disabled="busy"
            placeholder="Ask a question…" spellcheck="false" @keydown="handleComposerKeydown($event, send)" />
          <button v-if="state === 'generating'" type="button" class="la-send" data-testid="cancel" aria-label="Stop" @click="stop">■</button>
          <button v-else type="submit" class="la-send" data-testid="generate" aria-label="Send" :disabled="!canSend">↑</button>
        </div>
      </form>
      <p class="la-footer">Drafts can be wrong. Review before running.</p>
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
.la-panel { position: fixed; z-index: 29; right: max(24px, env(safe-area-inset-right)); bottom: calc(max(22px, env(safe-area-inset-bottom)) + 60px); width: 400px; max-width: calc(100vw - 32px); height: min(600px, calc(100dvh - 120px)); display: flex; flex-direction: column; border: 1px solid var(--vp-c-divider); border-radius: 14px; background: var(--vp-c-bg); box-shadow: 0 12px 48px rgb(0 0 0 / .16); overflow: hidden; }
.la-panel:focus { outline: none; }
.la-header { display: flex; align-items: center; justify-content: space-between; padding: 12px 12px 12px 16px; border-bottom: 1px solid var(--vp-c-divider); }
.la-header h2 { margin: 0; padding: 0; border: 0; font-size: 15px; font-weight: 600; }
.la-close { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 6px; color: var(--vp-c-text-2); cursor: pointer; }
.la-close:hover { background: var(--vp-c-bg-soft); }
.la-close svg { width: 18px; height: 18px; }
.la-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 16px; }
.la-intro { display: flex; flex-direction: column; align-items: center; gap: 12px; margin-top: 30%; text-align: center; }
.la-intro-top { margin: 0 0 20px; }
.la-intro p, .la-hint { margin: 0; color: var(--vp-c-text-2); font-size: 13px; }
.la-intro progress { width: 80%; height: 6px; accent-color: var(--la-accent); }
.la-start { padding: 9px 18px; border-radius: 8px; background: var(--la-accent); color: white; font-weight: 600; cursor: pointer; }
.la-start:hover { opacity: .9; }
.la-link { color: var(--la-accent); cursor: pointer; font-size: 13px; }
.la-link:hover { text-decoration: underline; }
.la-turn + .la-turn { margin-top: 20px; }
.la-question { margin: 0 0 8px auto; width: fit-content; max-width: 85%; padding: 8px 12px; border-radius: 12px; background: var(--vp-c-bg-soft); white-space: pre-wrap; overflow-wrap: anywhere; }
.la-turn pre { margin: 0; padding: 12px; border-radius: 8px; background: var(--vp-code-block-bg); font-family: var(--vp-font-family-mono); font-size: 12.5px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.la-copy { margin-top: 4px; font-size: 12px; }
.la-muted { margin: 0; color: var(--vp-c-text-2); font-size: 13px; }
.la-note { margin: 6px 0 0; color: var(--vp-c-danger-1); font-size: 12px; overflow-wrap: anywhere; }
.la-composer { padding: 10px 12px 0; border-top: 1px solid var(--vp-c-divider); }
.la-label { display: block; margin: 0 0 4px 2px; font-size: 12px; color: var(--vp-c-text-2); }
.la-composer textarea { display: block; width: 100%; resize: none; border: 1px solid var(--vp-c-divider); border-radius: 8px; padding: 7px 10px; background: var(--vp-c-bg); color: var(--vp-c-text-1); font: inherit; font-size: 13px; }
#logica-schema { font-family: var(--vp-font-family-mono); font-size: 12px; resize: vertical; max-height: 200px; }
.la-composer textarea:focus { outline: none; border-color: var(--la-accent); }
.la-ask { display: flex; gap: 8px; align-items: flex-end; margin-top: 8px; }
.la-send { flex-shrink: 0; width: 34px; height: 34px; border-radius: 8px; background: var(--la-accent); color: white; font-size: 15px; cursor: pointer; }
.la-footer { margin: 0; padding: 8px 16px 10px; font-size: 11px; color: var(--vp-c-text-3); text-align: center; }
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
