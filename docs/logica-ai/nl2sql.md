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

1. Open the assistant and press **Start**. The first download is about 900 MB. Your browser may cache the model for later visits.
2. Press **Run example** to try a sample company database, or choose **Use my own tables** and paste your tables, columns and relationships. You do not need to connect a database or upload its rows.
3. Ask a complete question. The assistant streams a Logica draft with a final `Report` predicate.
4. Review the draft, then copy it. Nothing is executed automatically.

The example uses a company salary database with `employees` and `departments` tables. For your own tables, write one table per line, such as `employees(employee_id, name, salary, department_id)`, or paste `CREATE TABLE` statements. Columns named like `department_id` are linked to the matching table automatically. Each request uses the current schema and that question; earlier chat turns are displayed for convenience but are not included in the model prompt.

## Your data stays in the tab

Generation runs on your device with WebGPU. Questions, schemas and drafts are kept in memory only: the assistant does not send them to a server, save them in browser storage or add them to analytics. Closing the panel preserves the session; reloading or leaving the site clears it. Downloading the model does contact the configured asset host.

Use **Cancel** or the stop button to interrupt loading or generation; press **Start** again to continue. Cached model files may remain in your browser.

## Browser support and draft quality

Use a current browser with WebGPU, hardware acceleration and `shader-f16` support, over HTTPS or localhost. Support depends on your browser, GPU and available memory. If loading fails, the assistant shows the error and lets you retry.

This preview uses a quantized Qwen2.5-Coder-1.5B model adapted for Text-to-Logica. It generates one greedy draft with a 4,096-token context and a maximum of 512 generated tokens. Long schemas may exceed that context; include only the relevant tables. A draft can be incomplete or incorrect even when it looks plausible. Review its table names, joins, filters and ordering before running it with your data.

The browser preview does **not** run the research system’s multi-candidate execution voting or its benchmark scorer, so benchmark execution accuracy is not a browser accuracy claim. For running reviewed programs, see [Logica installation](../usrguide/installation) and the [query engine guide](../usrguide/query-engine).
