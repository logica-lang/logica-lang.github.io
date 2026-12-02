import assert from 'node:assert/strict'
import test from 'node:test'
import { columnType, normalizeSchema } from '../docs/.vitepress/theme/logica/schema.js'
import { EXAMPLE } from '../docs/.vitepress/theme/logica/contracts.js'

test('compact tables convert to the trained format with inferred keys', () => {
  const input = 'employees(employee_id, name, job_title, salary, hire_date, department_id)\ndepartments(department_id, name, location)'
  assert.equal(normalizeSchema(input), EXAMPLE.schema)
})

test('compact tables accept id primary keys and explicit types', () => {
  assert.equal(normalizeSchema('customers(id, name)\norders(id, customer_id, total: decimal, placed: date)'), [
    'Tables:',
    '- customers',
    '  - id -> id: number (primary key)',
    '  - name -> name: text',
    '- orders',
    '  - id -> id: number (primary key)',
    '  - customer_id -> customer_id: number',
    '  - total -> total: number',
    '  - placed -> placed: time',
    'Foreign keys:',
    '- orders.customer_id -> customers.id',
  ].join('\n'))
})

test('CREATE TABLE statements convert, including table-level and inline keys', () => {
  const sql = `CREATE TABLE "Departments" (
    DeptID INTEGER PRIMARY KEY,
    Name VARCHAR(100) NOT NULL
  );
  CREATE TABLE Employees (
    EmpID INT,
    Name TEXT,
    Salary DECIMAL(10, 2),
    HireDate DATE,
    DeptID INT REFERENCES Departments(DeptID),
    PRIMARY KEY (EmpID)
  );`
  assert.equal(normalizeSchema(sql), [
    'Tables:',
    '- Departments',
    '  - DeptID -> deptid: number (primary key)',
    '  - Name -> name: text',
    '- Employees',
    '  - EmpID -> empid: number (primary key)',
    '  - Name -> name: text',
    '  - Salary -> salary: number',
    '  - HireDate -> hiredate: time',
    '  - DeptID -> deptid: number',
    'Foreign keys:',
    '- Employees.DeptID -> Departments.DeptID',
  ].join('\n'))
})

test('table-level FOREIGN KEY clauses are kept', () => {
  const sql = 'CREATE TABLE a (id INT PRIMARY KEY, b_id INT, FOREIGN KEY (b_id) REFERENCES b(id));'
  assert.match(normalizeSchema(sql), /Foreign keys:\n- a\.b_id -> b\.id$/)
})

test('trained-format and unparseable text pass through unchanged', () => {
  assert.equal(normalizeSchema(EXAMPLE.schema), EXAMPLE.schema)
  const prose = 'There is a table of employees with their salaries.'
  assert.equal(normalizeSchema(prose), prose)
  assert.equal(normalizeSchema(''), '')
})

test('column types are guessed from names when no type is given', () => {
  assert.equal(columnType('hire_date'), 'time')
  assert.equal(columnType('salary'), 'number')
  assert.equal(columnType('department_id'), 'number')
  assert.equal(columnType('location'), 'text')
  assert.equal(columnType('blob_data', 'BLOB'), 'others')
})
