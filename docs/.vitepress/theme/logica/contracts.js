// Baseline Text-to-Logica prompt (system/user messages) used by the assistant.
export const SYSTEM_PROMPT = "You are an expert Logica programmer. Generate a Logica program for SQLite that answers the user's question. Return only the Logica program. The final predicate must be named Report. Do not include Markdown, comments, or explanations."
export const CONTEXT_TOKENS = 4096
export const GENERATION_TOKENS = 512

function requiredText(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`)
  return value
}

export function buildMessages({ databaseName, schema, question }) {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: `Database name: ${requiredText(databaseName, 'Database name')}\n\nDatabase schema:\n${requiredText(schema, 'Database schema')}\n\nQuestion:\n${requiredText(question, 'Question')}` },
  ]
}

function httpURL(value, base) {
  const url = new URL(requiredText(value, 'Model URL'), base)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Model URLs require HTTP(S) without credentials.')
  }
  return url.href
}

export function modelRecordURL(base, override, pageURL) {
  const path = override || `${base.replace(/\/?$/, '/')}models/text-to-logica/webllm-model-record.json`
  return httpURL(path, pageURL)
}

export function resolveModelRecord(record, configURL) {
  requiredText(record?.model_id, 'model_id')
  if (!Array.isArray(record.required_features) || !record.required_features.includes('shader-f16')) {
    throw new Error('This model record must declare shader-f16 support.')
  }
  if (record.overrides?.context_window_size != null && record.overrides.context_window_size !== CONTEXT_TOKENS) {
    throw new Error('This assistant requires a 4096-token context.')
  }
  return { ...record, model: httpURL(record.model, configURL), model_lib: httpURL(record.model_lib, configURL),
    overrides: { ...record.overrides, context_window_size: CONTEXT_TOKENS } }
}

// The classic company salary example (employees and departments), written for this UI.
export const EXAMPLE = Object.freeze({
  databaseName: 'company',
  schema: 'Tables:\n- employees\n  - employee_id -> employee_id: number (primary key)\n  - name -> name: text\n  - job_title -> job_title: text\n  - salary -> salary: number\n  - hire_date -> hire_date: time\n  - department_id -> department_id: number\n- departments\n  - department_id -> department_id: number (primary key)\n  - name -> name: text\n  - location -> location: text\nForeign keys:\n- employees.department_id -> departments.department_id',
  question: 'What is the average salary in each department? Show the department name and average salary, highest first.',
})
