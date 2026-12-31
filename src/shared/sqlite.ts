// The only module that talks to SQLite, through the one that comes with Node.

import type { DatabaseSync, StatementSync } from 'node:sqlite'

const MISSING_FTS5_ERROR = 'no such module: fts5'
const DAMAGED_FILE_PATTERN = /file is not a database|disk image is malformed/
const EXPERIMENTAL_WARNING = 'SQLite is an experimental feature'
const NODE_HINT = 'Use Node 22.16 or later: the ones from nodejs.org have it.'

// Two sessions can write at the same time: the second one waits.
const WAIT_MILLISECONDS = 2000

export type SqlValue = string | number | Uint8Array

export type SqlStatement = {
  readonly sql: string
  /** One for each "?", in order. */
  readonly values: readonly SqlValue[]
}

type SqliteModule = { readonly DatabaseSync: typeof DatabaseSync }

function readSqliteModule(): SqliteModule | undefined {
  return process.getBuiltinModule('node:sqlite')
}

/**
 * Loads SQLite without the warning that Node 22 prints for it: agents read it as part of the answer. Any
 * other warning still shows. An import would load it before the warning can be stopped.
 */
function loadSqlite(): SqliteModule {
  const emitWarning = process.emitWarning.bind(process)

  process.emitWarning = (warning: string | Error, ...options: readonly unknown[]) => {
    if (!String(warning).startsWith(EXPERIMENTAL_WARNING)) {
      Reflect.apply(emitWarning, undefined, [warning, ...options])
    }
  }

  try {
    const sqlite = readSqliteModule()

    if (sqlite === undefined) {
      throw new Error(`This Node has no SQLite. ${NODE_HINT}`)
    }

    return sqlite
  } finally {
    process.emitWarning = emitWarning
  }
}

/** Opens the database, creating it when it doesn't exist, and always closes it. */
function useDatabase<Result>(
  databasePath: string,
  toResult: (database: DatabaseSync) => Result,
): Result {
  const sqlite = loadSqlite()
  const database = new sqlite.DatabaseSync(databasePath)

  try {
    database.exec(`PRAGMA busy_timeout = ${WAIT_MILLISECONDS};`)

    return toResult(database)
  } catch (error) {
    if (error instanceof Error && error.message.includes(MISSING_FTS5_ERROR)) {
      throw new Error(`This Node has no full-text search (FTS5). ${NODE_HINT}`, { cause: error })
    }

    if (error instanceof Error && DAMAGED_FILE_PATTERN.test(error.message)) {
      throw new Error(`${databasePath} is damaged. Delete it to start over.`, { cause: error })
    }

    throw error
  } finally {
    database.close()
  }
}

/**
 * Runs the schema and then every statement, all of them or none.
 *
 * @param statements a list, or a generator when all of them together would take too much memory
 */
export function writeRows(
  databasePath: string,
  schemaSql: string,
  statements: Iterable<SqlStatement>,
): void {
  useDatabase(databasePath, (database) => {
    // IMMEDIATE takes the lock now. Taken later, halfway through, SQLite fails instead of waiting.
    // Closing the database after an error undoes what was written.
    database.exec('BEGIN IMMEDIATE;')
    database.exec(schemaSql)

    // Most statements only differ in their values, and preparing one takes longer than running it.
    const preparedStatements = new Map<string, StatementSync>()

    for (const { sql, values } of statements) {
      const statement = preparedStatements.get(sql) ?? database.prepare(sql)

      preparedStatements.set(sql, statement)
      statement.run(...values)
    }

    database.exec('COMMIT;')
  })
}

/**
 * Runs a query and returns its rows. The caller names the row's type after the query's columns.
 *
 * @param values by name: "path" for ":path" in the query
 */
export function readRows(
  databasePath: string,
  sql: string,
  values: Readonly<Record<string, SqlValue>> = {},
): readonly unknown[] {
  return useDatabase(databasePath, (database) =>
    // SQLite's rows have no prototype. These are plain objects.
    database
      .prepare(sql)
      .all(values)
      .map((row) => ({ ...row })),
  )
}
