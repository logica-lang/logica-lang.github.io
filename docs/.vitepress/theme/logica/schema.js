// Convert user-pasted tables into the schema format the model was trained on:
//
//   Tables:
//   - employees
//     - employee_id -> employee_id: number (primary key)
//   Foreign keys:
//   - employees.department_id -> departments.department_id
//
// Accepts CREATE TABLE statements or compact lines such as `employees(id, name, salary)`.
// Text already in the trained format, or text that cannot be parsed, is returned unchanged.

const NUMBER_TYPES = /int|real|float|double|decimal|numeric|number|serial|bool|bit/i
const TIME_TYPES = /date|time|year/i
const TEXT_TYPES = /char|text|string|clob|uuid|json|enum/i
const CONSTRAINT = /^(primary|foreign|unique|constraint|check|key|index)\b/i

function bare(name) {
  return name.trim().replace(/^[`"'[]|[`"'\]]$/g, '')
}

/** Map a SQL type, or guess from the column name when no type is given. */
export function columnType(name, sqlType = '') {
  if (sqlType) {
    if (TIME_TYPES.test(sqlType)) return 'time'
    if (NUMBER_TYPES.test(sqlType)) return 'number'
    if (TEXT_TYPES.test(sqlType)) return 'text'
    return 'others'
  }
  const lower = name.toLowerCase()
  if (/(^|_)(date|time|day|year|at)$|_on$|^(created|updated|hired)/.test(lower)) return 'time'
  if (/(^|_)id$|_(count|num|no)$|^(num|number)_|(^|_)(amount|price|cost|salary|age|qty|quantity|total|score|rating|budget|revenue|population|weight|height)$/.test(lower)) return 'number'
  return 'text'
}

/** Split on commas that are not inside parentheses. */
function splitTopLevel(text) {
  const parts = []
  let depth = 0, current = ''
  for (const char of text) {
    if (char === '(') depth++
    if (char === ')') depth--
    if (char === ',' && depth === 0) { parts.push(current); current = '' } else current += char
  }
  if (current.trim()) parts.push(current)
  return parts.map(part => part.trim()).filter(Boolean)
}

function parseCreateTables(text) {
  const tables = [], foreignKeys = []
  const pattern = /create\s+table\s+(?:if\s+not\s+exists\s+)?([`"[\]\w.]+)\s*\(([\s\S]*?)\)\s*;/gi
  for (const match of `${text.trim().replace(/;?\s*$/, ';')}`.matchAll(pattern)) {
    const table = { name: bare(match[1].split('.').pop()), columns: [] }
    for (const part of splitTopLevel(match[2])) {
      const tablePk = part.match(/^primary\s+key\s*\(([^)]*)\)/i)
      const tableFk = part.match(/^(?:constraint\s+\S+\s+)?foreign\s+key\s*\(([^)]*)\)\s*references\s+([`"[\]\w.]+)\s*\(([^)]*)\)/i)
      if (tablePk) {
        const keys = tablePk[1].split(',').map(bare)
        table.columns.forEach(column => { if (keys.includes(column.name)) column.primary = true })
      } else if (tableFk) {
        foreignKeys.push([table.name, bare(tableFk[1]), bare(tableFk[2].split('.').pop()), bare(tableFk[3])])
      } else if (!CONSTRAINT.test(part)) {
        const [, rawName, rest = ''] = part.match(/^([`"[\]\w]+)\s*(.*)$/s) || []
        if (!rawName) continue
        const name = bare(rawName)
        const sqlType = rest.match(/^[a-z]+(?:\s+varying)?/i)?.[0] || ''
        table.columns.push({ name, type: columnType(name, sqlType || 'text'), primary: /primary\s+key/i.test(rest) })
        const inlineFk = rest.match(/references\s+([`"[\]\w.]+)\s*\(([^)]*)\)/i)
        if (inlineFk) foreignKeys.push([table.name, name, bare(inlineFk[1].split('.').pop()), bare(inlineFk[2])])
      }
    }
    if (table.columns.length) tables.push(table)
  }
  return { tables, foreignKeys }
}

function parseCompact(text) {
  const tables = []
  for (const line of text.split(/\n|;/).map(part => part.trim()).filter(Boolean)) {
    const match = line.match(/^[-*•\s]*([A-Za-z_]\w*)\s*\((.*)\)\s*,?$/)
    if (!match) return null
    const columns = splitTopLevel(match[2]).map(item => {
      const [, name, sqlType = ''] = item.match(/^([A-Za-z_]\w*)\s*:?\s*(.*)$/) || []
      return name && { name, type: columnType(name, sqlType.replace(/\b(pk|primary key)\b/i, '').trim()), primary: /\b(pk|primary key)\b/i.test(sqlType) }
    })
    if (!columns.length || columns.some(column => !column)) return null
    tables.push({ name: match[1], columns })
  }
  return tables.length ? inferKeys(tables) : null
}

/** For compact input: guess primary keys (id or <table>_id) and foreign keys (matching *_id columns). */
function inferKeys(tables) {
  const singular = name => name.toLowerCase().replace(/ies$/, 'y').replace(/s$/, '')
  for (const table of tables) {
    if (table.columns.some(column => column.primary)) continue
    const key = table.columns.find(column => [`id`, `${singular(table.name)}_id`].includes(column.name.toLowerCase()))
    if (key) key.primary = true
  }
  const foreignKeys = []
  for (const table of tables) {
    for (const column of table.columns) {
      if (column.primary || !/_id$/i.test(column.name)) continue
      const target = tables.find(other => other !== table && singular(other.name) === column.name.toLowerCase().replace(/_id$/, ''))
      const targetKey = target?.columns.find(candidate => candidate.primary)
      if (targetKey) foreignKeys.push([table.name, column.name, target.name, targetKey.name])
    }
  }
  return { tables, foreignKeys }
}

function format({ tables, foreignKeys }) {
  const lines = ['Tables:']
  for (const table of tables) {
    lines.push(`- ${table.name}`)
    for (const column of table.columns) {
      lines.push(`  - ${column.name} -> ${column.name.toLowerCase()}: ${column.type}${column.primary ? ' (primary key)' : ''}`)
    }
  }
  if (foreignKeys.length) {
    lines.push('Foreign keys:')
    for (const [table, column, target, targetColumn] of foreignKeys) lines.push(`- ${table}.${column} -> ${target}.${targetColumn}`)
  }
  return lines.join('\n')
}

/** Return the schema in the trained format when the input can be parsed; otherwise return it unchanged. */
export function normalizeSchema(text) {
  if (typeof text !== 'string' || !text.trim() || /^\s*Tables:\s*\n/.test(text)) return text
  if (/create\s+table/i.test(text)) {
    const parsed = parseCreateTables(text)
    return parsed.tables.length ? format(parsed) : text
  }
  const compact = parseCompact(text)
  return compact ? format(compact) : text
}
