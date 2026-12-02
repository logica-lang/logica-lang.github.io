---
outline: deep
---

<script setup>
function openAssistant() {
  window.dispatchEvent(new Event('logica-assistant:open'))
}
</script>

# From a question to a Logica query

Describe what you want to find in your data. **Ask Logica**, the assistant at the bottom right of every page, drafts a Logica program for SQLite using your database schema.

<button class="VPButton medium brand" type="button" @click="openAssistant">Open Ask Logica ↗</button>

## Try it locally in your browser

1. Open the assistant and choose **Download & load model**. The first download is about 900 MB. Your browser may cache the model for later visits.
2. Expand **Database context** and enter your database name, tables, column names, types and relationships. You do not need to connect a database or upload its rows.
3. Ask a complete question. The assistant streams a Logica draft with a final `Report` predicate.
4. Review the draft, then copy it or download a `.l` file. Nothing is executed automatically.

The **Try an example** button fills an original community-workshops schema and a sample question. Adapt that format to your own tables. Each request uses the current schema and that question; earlier chat turns are displayed for convenience but are not included in the model prompt.

## Your data stays in the tab

Generation runs on your device with WebGPU. Questions, schemas and drafts are kept in memory only: the assistant does not send them to a server, save them in browser storage or add them to analytics. Closing the panel preserves the session; reloading or leaving the site clears it. Downloading the model does contact the configured asset host.

Use **Stop** to interrupt loading or generation. Stopping terminates the worker; load the model again to continue. **Unload** releases model resources while retaining the current conversation. Cached model files may remain in your browser.

## Browser support and draft quality

Use a current browser with WebGPU, hardware acceleration and `shader-f16` support, over HTTPS or localhost. Support depends on your browser, GPU and available memory. If loading fails, the assistant shows the error and lets you retry.

This preview uses a quantized Qwen2.5-Coder-1.5B model adapted for Text-to-Logica. It generates one greedy draft with a 4,096-token context and a maximum of 512 generated tokens. Long schemas may exceed that context; include only the relevant tables. A draft can be incomplete or incorrect even when it looks plausible. Review its table names, joins, filters and ordering before running it with your data.

The browser preview does **not** run the research system’s multi-candidate execution voting or its benchmark scorer, so benchmark execution accuracy is not a browser accuracy claim. For running reviewed programs, see [Logica installation](../usrguide/installation) and the [query engine guide](../usrguide/query-engine).
