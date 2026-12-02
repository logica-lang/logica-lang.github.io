<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { withBase } from 'vitepress'
import { LogicaAssistant } from '../theme/logica/assistant.js'
import { buildMessages, EXAMPLE, modelRecordURL } from '../theme/logica/contracts.js'
import { handleComposerKeydown } from '../theme/logica/composer.js'

const mounted = ref(false), open = ref(false), state = ref('idle'), progress = ref(0)
const error = ref(''), notice = ref(''), databaseName = ref(''), schema = ref(''), question = ref('')
const contextOpen = ref(false), turns = ref([])
const launcher = ref(null), panel = ref(null), transcript = ref(null), questionField = ref(null), schemaField = ref(null)
let assistant, previousFocus, activeTurn, copyTimer
let nextId = 0, followOutput = true
const busy = computed(() => ['loading', 'generating'].includes(state.value))
const hasContext = computed(() => databaseName.value.trim() && schema.value.trim())
const percent = computed(() => Math.round(Math.max(0, Math.min(1, progress.value)) * 100))
const statusLabel = computed(() => ({ idle: 'Model not loaded', loading: 'Loading model', ready: 'Ready on your device', generating: 'Writing a draft', error: 'Model needs attention' })[state.value])

function focusPanel() {
  previousFocus = document.activeElement
  open.value = true
  nextTick(() => panel.value?.focus())
}
function closePanel() {
  open.value = false
  const target = previousFocus?.isConnected ? previousFocus : launcher.value
  nextTick(() => target?.focus())
}
function trackScroll() {
  const node = transcript.value
  if (node) followOutput = node.scrollHeight - node.scrollTop - node.clientHeight < 70
}
function scrollOutput(force = false) {
  if (!force && !followOutput) return
  nextTick(() => { if (transcript.value) transcript.value.scrollTop = transcript.value.scrollHeight })
}
function useExample() {
  databaseName.value = EXAMPLE.databaseName
  schema.value = EXAMPLE.schema
  question.value = EXAMPLE.question
  contextOpen.value = true
  nextTick(() => questionField.value?.focus())
}
async function loadModel() {
  error.value = ''; notice.value = ''; progress.value = 0
  try {
    await assistant.load(modelRecordURL(import.meta.env.BASE_URL, import.meta.env.VITE_LOGICA_MODEL_RECORD_URL, window.location.href))
    nextTick(() => questionField.value?.focus())
    return true
  } catch (failure) {
    if (failure.name !== 'AbortError') error.value = failure.message
    return false
  }
}
function stop() {
  assistant.cancel()
  if (activeTurn) activeTurn.status = 'stopped'
  notice.value = 'Stopped. Load the model again to continue; cached files can be reused.'
}
function unload() {
  assistant.unload()
  notice.value = 'Model unloaded from GPU memory. Your conversation stays here until you clear it or leave.'
}
async function run(input, existingTurn) {
  error.value = ''; notice.value = ''
  try { buildMessages(input) }
  catch (failure) {
    error.value = failure.message
    if (!hasContext.value) { contextOpen.value = true; nextTick(() => schemaField.value?.focus()) }
    return
  }
  if (state.value !== 'ready') return
  const turn = existingTurn || reactive({ id: ++nextId, input: { ...input }, text: '', status: 'writing', error: '', result: null })
  if (!existingTurn) turns.value.push(turn)
  Object.assign(turn, { text: '', status: 'writing', error: '', result: null })
  activeTurn = turn
  followOutput = true
  if (!existingTurn) question.value = ''
  scrollOutput(true)
  try {
    turn.result = await assistant.generate(input, { onText: text => { turn.text = text; scrollOutput() } })
    turn.status = 'complete'
    if (!turn.text.trim()) turn.error = 'The model returned an empty draft. Try a more specific question.'
  } catch (failure) {
    turn.status = failure.name === 'AbortError' ? 'stopped' : 'error'
    if (failure.name !== 'AbortError') turn.error = failure.message.includes('context window')
      ? 'This question and schema exceed the model’s context. Use fewer relevant tables or a shorter question.' : failure.message
  } finally {
    if (activeTurn === turn) activeTurn = null
    scrollOutput()
  }
}
function send() {
  if (!busy.value) run({ databaseName: databaseName.value, schema: schema.value, question: question.value })
}
async function retry(turn) {
  if (busy.value) return
  if (state.value !== 'ready' && !await loadModel()) return
  await run(turn.input, turn)
}
async function copyDraft(turn) {
  try {
    await navigator.clipboard.writeText(turn.text)
    notice.value = 'Draft copied.'
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => { notice.value = '' }, 2500)
  } catch { notice.value = 'Clipboard is unavailable. Select the draft text to copy it.' }
}
function downloadDraft(turn) {
  const url = URL.createObjectURL(new Blob([turn.text], { type: 'text/plain;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = 'logica-draft.l'; anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
function clearConversation() {
  if (!busy.value) { turns.value = []; notice.value = ''; error.value = '' }
}
onMounted(() => {
  assistant = new LogicaAssistant({ onState: value => { state.value = value },
    onProgress: value => { progress.value = Number(value.progress) || 0 }, onError: failure => { error.value = failure.message } })
  window.addEventListener('logica-assistant:open', focusPanel)
  mounted.value = true
})
onBeforeUnmount(() => {
  window.removeEventListener('logica-assistant:open', focusPanel)
  clearTimeout(copyTimer)
  assistant?.dispose()
})
</script>

<template>
  <div v-if="mounted" class="logica-assistant">
    <section v-show="open" id="logica-assistant-panel" ref="panel" class="la-panel" role="dialog" aria-modal="false"
      aria-labelledby="logica-assistant-title" tabindex="-1" data-testid="logica-assistant-panel" @keydown.esc.stop.prevent="closePanel">
      <header class="la-header">
        <span class="la-mark" aria-hidden="true">∴</span>
        <div class="la-heading"><h2 id="logica-assistant-title">Ask Logica</h2><span>Turn a question into a query draft</span></div>
        <button class="la-icon-button" type="button" aria-label="Close query assistant" @click="closePanel">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
        </button>
      </header>
      <div class="la-model" :data-state="state" data-testid="model-state">
        <div class="la-status-line"><span class="la-status-dot" :class="{ ready: state === 'ready', working: busy }" /><span>{{ statusLabel }}</span>
          <button v-if="state === 'ready'" type="button" class="la-text-button" data-testid="unload" @click="unload">Unload</button>
        </div>
        <template v-if="state === 'idle' || state === 'error'">
          <p>Download the model to generate locally. About 900 MB; cached files can be reused.</p>
          <button type="button" class="la-primary la-load" data-testid="model-load" @click="loadModel">{{ state === 'error' ? 'Retry model download' : 'Download & load model' }} <span aria-hidden="true">↓</span></button>
        </template>
        <div v-if="state === 'loading'" class="la-progress">
          <progress :value="percent" max="100" aria-label="Model loading progress" /><span>{{ percent }}%</span>
          <button type="button" class="la-text-button" data-testid="cancel" @click="stop">Cancel</button>
          <p>The first load can take a few minutes. Keep this tab open.</p>
        </div>
      </div>
      <div ref="transcript" class="la-body" @scroll="trackScroll">
        <details :open="contextOpen" class="la-context" @toggle="contextOpen = $event.target.open">
          <summary>Database context <span>{{ hasContext ? databaseName : 'Add your schema' }}</span></summary>
          <div class="la-context-fields">
            <p>Tell the model your table and column names. No database connection or row data is needed.</p>
            <label for="logica-database">Database name</label>
            <input id="logica-database" v-model="databaseName" data-testid="database-name" :disabled="busy" placeholder="e.g. community_workshops" autocomplete="off" spellcheck="false" />
            <label for="logica-schema">Tables, columns & relationships</label>
            <textarea id="logica-schema" ref="schemaField" v-model="schema" data-testid="database-schema" :disabled="busy" rows="6"
              :placeholder="EXAMPLE.schema" autocomplete="off" autocapitalize="off" spellcheck="false" />
            <p class="la-small">Use the example format, or describe your schema explicitly. Include join keys when relevant.</p>
          </div>
        </details>
        <div v-if="!turns.length" class="la-welcome">
          <div class="la-welcome-symbol" aria-hidden="true">{ ∴ }</div>
          <h3>What would you like to find?</h3>
          <p>Add your database schema, then ask a complete question. I’ll draft a Logica <code>Report</code> predicate for SQLite.</p>
          <button type="button" class="la-example" :disabled="busy" @click="useExample" data-testid="use-example">
            <span>Try an example</span><strong>Find workshops with room for 12 people</strong><span aria-hidden="true">↗</span>
          </button>
          <p class="la-small">Each question uses the current schema independently. Earlier chat turns are not sent to the model.</p>
        </div>
        <div role="log" aria-label="Questions and Logica drafts" aria-live="off" class="la-turns">
          <article v-for="turn in turns" :key="turn.id" class="la-turn">
            <p class="la-question">{{ turn.input.question }}</p>
            <div class="la-reply">
              <div class="la-reply-label"><span>Logica draft</span><span v-if="turn.status === 'writing'" class="la-typing">Writing…</span><span v-else-if="turn.status === 'stopped'">Stopped · partial draft</span></div>
              <pre v-if="turn.text" tabindex="0" aria-label="Generated Logica draft"><code data-testid="assistant-output">{{ turn.text }}</code></pre>
              <p v-else-if="turn.status === 'writing'" class="la-wait">Working through your question…</p>
              <p v-if="turn.error" class="la-error">{{ turn.error }}</p>
              <p v-if="turn.result?.finishReason === 'length'" class="la-error">This draft reached the output or context limit and may be incomplete. Try a shorter question or schema.</p>
              <div v-if="turn.status !== 'writing'" class="la-actions">
                <button v-if="turn.text" type="button" @click="copyDraft(turn)" data-testid="copy-draft">Copy</button>
                <button v-if="turn.text" type="button" @click="downloadDraft(turn)" data-testid="download-draft">Download .l</button>
                <button type="button" :disabled="busy" @click="retry(turn)" data-testid="retry-draft">{{ state === 'ready' ? 'Retry' : 'Reload & retry' }}</button>
              </div>
            </div>
          </article>
        </div>
      </div>
      <div class="la-composer">
        <p v-if="error" class="la-error" role="alert" data-testid="assistant-error">{{ error }}</p>
        <p v-if="notice" class="la-notice" role="status">{{ notice }}</p>
        <form @submit.prevent="send">
          <label for="logica-question" class="la-sr-only">Your database question</label>
          <textarea id="logica-question" ref="questionField" v-model="question" data-testid="question-input" rows="2"
            placeholder="Ask a complete question about your data…" :disabled="busy" autocomplete="off" spellcheck="false" @keydown="handleComposerKeydown($event, send)" />
          <button v-if="state === 'generating'" type="button" class="la-send la-stop" data-testid="cancel" aria-label="Stop generation" @click="stop"><span aria-hidden="true">■</span></button>
          <button v-else type="submit" class="la-send" data-testid="generate" :disabled="state !== 'ready' || !question.trim()" aria-label="Generate Logica draft">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg>
          </button>
        </form>
        <div class="la-footer"><span>Draft only. Review before running.</span><button v-if="turns.length" type="button" :disabled="busy" @click="clearConversation">Clear chat</button><a :href="withBase('/logica-ai/nl2sql')">About</a></div>
        <p class="la-privacy">Your questions, schema and drafts stay in this tab.</p>
        <span class="la-sr-only" aria-live="polite">{{ statusLabel }}</span>
      </div>
    </section>
    <button ref="launcher" class="la-launcher" type="button" aria-label="Ask Logica: open query assistant" aria-controls="logica-assistant-panel"
      :aria-expanded="open" data-testid="logica-assistant-toggle" @click="open ? closePanel() : focusPanel()">
      <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M23 13.5a9 9 0 0 1-9 9H6l-3 3V13.5a10 10 0 0 1 20 0Z" /><circle cx="13" cy="9" r="1" fill="currentColor" stroke="none" /><circle cx="10" cy="15" r="1" fill="currentColor" stroke="none" /><circle cx="16" cy="15" r="1" fill="currentColor" stroke="none" /></svg>
      <span>Ask Logica</span>
    </button>
  </div>
</template>

<style scoped>
.logica-assistant { --la-blue: var(--vp-c-brand-1, #3482fa); font-family: var(--vp-font-family-base); color: var(--vp-c-text-1); font-size: 14px; line-height: 1.5; }
.logica-assistant *, .logica-assistant *::before, .logica-assistant *::after { box-sizing: border-box; }
.la-launcher { position: fixed; z-index: 29; right: max(24px, env(safe-area-inset-right)); bottom: max(22px, env(safe-area-inset-bottom)); display: flex; align-items: center; gap: 10px; padding: 13px 20px 13px 15px; border: 1px solid rgb(255 255 255 / .2); border-radius: 999px; color: white; font-weight: 650; background: linear-gradient(125deg, #2468df, #3482fa); box-shadow: 0 6px 24px rgb(25 71 141 / .24); cursor: pointer; transition: transform .16s; }
.la-launcher:hover { transform: translateY(-2px); }
.la-launcher svg { width: 25px; height: 25px; }
.la-panel { position: fixed; z-index: 29; right: max(24px, env(safe-area-inset-right)); bottom: calc(max(22px, env(safe-area-inset-bottom)) + 70px); width: 440px; max-width: calc(100vw - 32px); height: min(730px, calc(100dvh - 125px)); min-height: 300px; display: flex; flex-direction: column; border: 1px solid var(--vp-c-divider); border-radius: 20px; background: var(--vp-c-bg); box-shadow: 0 16px 70px rgb(0 0 0 / .18), 0 2px 10px rgb(0 0 0 / .05); overflow: hidden; text-align: left; }
.la-panel:focus { outline: none; }
.la-header { display: flex; align-items: center; gap: 11px; padding: 17px 18px; border-bottom: 1px solid var(--vp-c-divider); }
.la-mark { display: grid; place-items: center; width: 37px; height: 37px; border-radius: 12px; background: var(--vp-c-brand-soft); color: var(--la-blue); font-size: 29px; line-height: 1; }
.la-heading { flex: 1; }
.la-heading h2 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.02em; }
.la-heading > span { font-size: 11px; color: var(--vp-c-text-2); }
.la-icon-button { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 8px; cursor: pointer; color: var(--vp-c-text-2); }
.la-icon-button:hover { background: var(--vp-c-bg-soft); }
.la-icon-button svg, .la-send svg { width: 21px; height: 21px; }
.la-model { padding: 12px 18px; background: var(--vp-c-bg-soft); border-bottom: 1px solid var(--vp-c-divider); }
.la-model p { margin: 5px 0 9px; font-size: 12px; color: var(--vp-c-text-2); }
.la-status-line { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 600; }
.la-status-line .la-text-button { margin-left: auto; font-weight: 400; }
.la-status-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--vp-c-text-3); }
.la-status-dot.ready { background: #299b64; }
.la-status-dot.working { background: var(--la-blue); }
.la-primary { border-radius: 8px; background: var(--vp-button-brand-bg); color: white; padding: 9px 12px; font-weight: 600; cursor: pointer; }
.la-primary:hover { background: var(--vp-button-brand-hover-bg); }
.la-load { display: flex; justify-content: space-between; width: 100%; }
.la-text-button { color: var(--la-blue); cursor: pointer; }
.la-progress { display: flex; flex-wrap: wrap; align-items: center; gap: 9px; margin-top: 10px; font-size: 12px; }
.la-progress progress { flex: 1; width: 50%; height: 6px; accent-color: var(--la-blue); }
.la-progress p { width: 100%; margin: 0; }
.la-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 14px 18px 18px; scrollbar-width: thin; }
.la-context { border: 1px solid var(--vp-c-divider); border-radius: 10px; font-size: 12px; }
.la-context summary { padding: 10px 12px; cursor: pointer; font-weight: 600; }
.la-context summary span { float: right; max-width: 175px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 400; color: var(--vp-c-text-2); }
.la-context-fields { padding: 0 12px 12px; }
.la-context p { margin: 0 0 10px; color: var(--vp-c-text-2); }
.la-context label { display: block; margin: 10px 0 5px; font-weight: 600; }
.la-context input, .la-context textarea { display: block; width: 100%; border: 1px solid var(--vp-c-divider); border-radius: 7px; padding: 8px 9px; background: var(--vp-c-bg); color: var(--vp-c-text-1); }
.la-context textarea { resize: vertical; font-family: var(--vp-font-family-mono); font-size: 11px; line-height: 1.55; min-height: 80px; max-height: 260px; }
.la-context .la-small { margin: 8px 0 0; }
.la-welcome { text-align: center; padding: 22px 6px 2px; }
.la-welcome-symbol { color: var(--la-blue); font-family: var(--vp-font-family-mono); font-size: 26px; margin-bottom: 8px; }
.la-welcome h3 { font-size: 18px; font-weight: 600; letter-spacing: -.025em; margin: 0 0 8px; }
.la-welcome p { color: var(--vp-c-text-2); font-size: 13px; margin: 0 0 14px; }
.la-welcome code { font-family: var(--vp-font-family-mono); font-size: .9em; }
.la-example { display: grid; grid-template-columns: 1fr auto; gap: 3px; width: 100%; padding: 12px 14px; border: 1px solid var(--vp-c-divider); border-radius: 10px; text-align: left; cursor: pointer; background: var(--vp-c-bg-soft); }
.la-example > span:first-child { font-size: 11px; color: var(--la-blue); }
.la-example strong { grid-row: 2; font-size: 12px; font-weight: 500; }
.la-example > span:last-child { grid-row: 1 / 3; grid-column: 2; align-self: center; font-size: 18px; color: var(--la-blue); }
.la-welcome .la-small { font-size: 11px; margin: 14px 0 0; }
.la-small { font-size: 11px; }
.la-turn { margin-top: 20px; }
.la-question { margin: 0 0 14px 32px; padding: 11px 14px; border-radius: 14px 14px 3px 14px; background: var(--vp-c-brand-soft); font-size: 13px; white-space: pre-wrap; overflow-wrap: anywhere; }
.la-reply-label { display: flex; gap: 10px; align-items: center; margin-bottom: 7px; font-size: 11px; color: var(--vp-c-text-2); }
.la-reply-label > span:first-child { font-weight: 650; color: var(--vp-c-text-1); }
.la-typing { color: var(--la-blue); }
.la-reply pre { white-space: pre-wrap; overflow-wrap: anywhere; overflow-x: auto; border: 1px solid var(--vp-c-divider); background: var(--vp-code-block-bg); border-radius: 10px; padding: 12px; margin: 0; line-height: 1.65; font-size: 12px; font-family: var(--vp-font-family-mono); tab-size: 2; }
.la-wait { font-size: 12px; color: var(--vp-c-text-2); margin: 8px 0; }
.la-actions { display: flex; gap: 14px; margin-top: 8px; font-size: 11px; color: var(--vp-c-text-2); }
.la-actions button, .la-footer button { cursor: pointer; }
.la-actions button:hover, .la-footer button:hover, .la-footer a:hover { color: var(--la-blue); }
.la-composer { flex-shrink: 0; padding: 12px 16px 10px; border-top: 1px solid var(--vp-c-divider); background: var(--vp-c-bg); }
.la-composer form { display: flex; align-items: flex-end; gap: 8px; border: 1px solid var(--vp-c-divider); border-radius: 12px; padding: 9px 8px 9px 11px; background: var(--vp-c-bg-soft); }
.la-composer form:focus-within { border-color: var(--la-blue); }
.la-composer textarea { flex: 1; min-width: 0; padding: 2px 0; resize: none; background: transparent; color: var(--vp-c-text-1); font: inherit; font-size: 13px; line-height: 1.5; outline: none; }
.la-send { display: grid; place-items: center; width: 32px; height: 32px; flex-shrink: 0; border-radius: 9px; color: white; background: var(--la-blue); cursor: pointer; }
.la-stop { background: var(--vp-c-text-2); }
.la-footer { display: flex; gap: 10px; align-items: center; margin-top: 8px; font-size: 10px; color: var(--vp-c-text-2); }
.la-footer > span { flex: 1; }
.la-footer a { text-decoration: underline; text-underline-offset: 2px; }
.la-privacy { margin: 3px 0 0; font-size: 10px; color: var(--vp-c-text-2); }
.la-error { color: var(--vp-c-danger-1); margin: 0 0 8px; font-size: 12px; overflow-wrap: anywhere; }
.la-reply .la-error { margin-top: 8px; }
.la-notice { color: var(--vp-c-text-2); font-size: 11px; margin: 0 0 8px; }
.logica-assistant button:disabled { opacity: .45; cursor: not-allowed; }
.logica-assistant button:focus-visible, .logica-assistant summary:focus-visible, .logica-assistant a:focus-visible, .logica-assistant pre:focus-visible { outline: 2px solid var(--la-blue); outline-offset: 3px; }
.la-context input:focus, .la-context textarea:focus { outline: 2px solid var(--la-blue); outline-offset: 1px; }
.la-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 520px) {
  .la-launcher { right: max(14px, env(safe-area-inset-right)); bottom: max(14px, env(safe-area-inset-bottom)); padding: 12px; }
  .la-launcher > span { display: none; }
  /* Stay below the navbar so its mobile menu and site search keep their layers. */
  .la-panel { top: calc(var(--vp-nav-height, 64px) + max(8px, env(safe-area-inset-top))); right: 8px; width: calc(100vw - 16px); max-width: none; bottom: calc(max(14px, env(safe-area-inset-bottom)) + 64px); height: auto; min-height: 0; border-radius: 16px; }
  .la-header { padding: 12px 14px; }
  .la-context input, .la-context textarea, .la-composer textarea { font-size: 16px; }
}
@media (prefers-reduced-motion: reduce) { .la-launcher { transition: none; } }
</style>
