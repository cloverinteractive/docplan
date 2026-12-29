import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { readRows, writeRows } from '../sqlite.js'
import { createProject } from './temporaryProject.js'

const COMMAND_PATH = fileURLToPath(new URL('../../bin.js', import.meta.url))
const SCHEMA_SQL = 'CREATE TABLE IF NOT EXISTS notes (note TEXT NOT NULL);'
const INSERT_SQL = 'INSERT INTO notes VALUES (?);'

const runFile = promisify(execFile)

describe('the database', () => {
  it('keeps quotes, line breaks and SQL as they are', (test) => {
    const databasePath = join(createProject(test, {}), 'notes.db')
    const notes = [`it's "quoted"`, 'one\ntwo\r\nthree', "'); DROP TABLE notes; --", '¿Qué? 👋', '']

    writeRows(
      databasePath,
      SCHEMA_SQL,
      notes.map((note) => ({ sql: INSERT_SQL, values: [note] })),
    )

    assert.deepEqual(
      readRows(databasePath, 'SELECT note FROM notes'),
      notes.map((note) => ({ note })),
    )

    assert.deepEqual(
      readRows(databasePath, 'SELECT note FROM notes WHERE note = :note', { note: notes[2] ?? '' }),
      [{ note: notes[2] }],
    )
  })

  it('writes all the rows or none', (test) => {
    const databasePath = join(createProject(test, {}), 'notes.db')

    writeRows(databasePath, SCHEMA_SQL, [{ sql: INSERT_SQL, values: ['first'] }])

    assert.throws(() => {
      writeRows(databasePath, SCHEMA_SQL, [
        { sql: INSERT_SQL, values: ['second'] },
        { sql: 'INSERT INTO notes VALUES (NULL);', values: [] },
      ])
    }, /NOT NULL/)

    assert.deepEqual(readRows(databasePath, 'SELECT note FROM notes'), [{ note: 'first' }])
  })

  it('lets several commands write at once, without a warning from Node', async (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/forms.md': '# Forms\nA form goes to the server.\n',
    })

    const words = ['form', 'forms', 'server', 'goes', 'zebra', 'the server']

    const results = await Promise.all(
      words.map((word) => runFile(process.execPath, [COMMAND_PATH, 'search', word], { cwd: root })),
    )

    assert.deepEqual(
      results.map(({ stderr }) => stderr),
      words.map(() => ''),
    )

    const usagePath = join(root, '.docplan', 'usage.db')

    assert.deepEqual(
      readRows(usagePath, 'SELECT question FROM searches ORDER BY question'),
      words.toSorted().map((question) => ({ question })),
    )
  })
})
