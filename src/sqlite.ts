// The only module that talks to SQLite, through its sqlite3 command.

import { spawnSync } from 'node:child_process'
import { devNull } from 'node:os'

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024
const MISSING_FTS5_ERROR = 'no such module: fts5'

// -init: skip the user's ~/.sqliterc, which can change how results are printed.
const BASE_OPTIONS = ['-batch', '-bail', '-init', devNull]

const INSTALL_HINT = [
  'Install SQLite 3.33 or later with FTS5 and put sqlite3 on the PATH:',
  'macOS ships it (/usr/bin/sqlite3);',
  'Windows: `winget install SQLite.SQLite`;',
  'Linux: the sqlite3 package (Debian and Ubuntu: `apt install sqlite3`).',
].join(' ')

/** Quotes a value as an SQL string literal. SQLite would cut the text at a NUL character. */
export function toSqlString(value: string): string {
  return `'${value.replaceAll('\0', '').replaceAll("'", "''")}'`
}

/** Runs SQL and returns what sqlite3 prints. */
export function runSqlite(
  databasePath: string,
  sql: string,
  options: readonly string[] = [],
): string {
  const result = spawnSync('sqlite3', [...BASE_OPTIONS, ...options, databasePath], {
    input: sql,
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT_BYTES,
  })

  if (result.error && 'code' in result.error && result.error.code === 'ENOENT') {
    throw new Error(`sqlite3 was not found on the PATH. ${INSTALL_HINT}`)
  }

  // Before result.error: sqlite3 can stop at the error before reading all its input, which also fails
  // the write to it (EPIPE).
  if (result.stderr.includes(MISSING_FTS5_ERROR)) {
    throw new Error(`This sqlite3 has no full-text search (FTS5). ${INSTALL_HINT}`)
  }

  if (result.error) {
    throw new Error(`sqlite3 could not run: ${result.error.message}`)
  }

  if (result.status !== 0) {
    throw new Error(`sqlite3 failed: ${result.stderr.trim()}`)
  }

  return result.stdout
}

/** Runs a query and returns its rows. The caller names the row's type after the query's columns. */
export function readRows(databasePath: string, sql: string): readonly unknown[] {
  const output = runSqlite(databasePath, sql, ['-json'])
  const rows: unknown = output.trim().length > 0 ? JSON.parse(output) : []

  return Array.isArray(rows) ? rows : []
}
