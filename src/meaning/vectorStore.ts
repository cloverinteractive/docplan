// The vectors of the documents (.docplan/meaning.db). Apart from the index, which is built again whenever a
// document changes: a vector takes long to make, and stays right for as long as its text is the same.

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createLocalFolder, LOCAL_FOLDER } from '../shared/localFolder.js'
import { readRows, writeRows } from '../shared/sqlite.js'

const VECTORS_FILE = 'meaning.db'

const SCHEMA_SQL =
  'CREATE TABLE IF NOT EXISTS vectors (key TEXT PRIMARY KEY, vector BLOB NOT NULL) WITHOUT ROWID;'

export type KeyedVector = {
  readonly key: string
  readonly vector: Uint8Array
}

function toVectorsPath(root: string): string {
  return join(root, LOCAL_FOLDER, VECTORS_FILE)
}

/** The same text has another key with another model, so its old vector is never used. */
export function toVectorKey(model: string, text: string): string {
  return createHash('sha256').update(`${model}\n${text}`).digest('hex')
}

/** The 32-bit numbers in the bytes. Copied, since they have to start at a multiple of four. */
export function toNumbers(vector: Uint8Array): Float32Array {
  return new Float32Array(Uint8Array.from(vector).buffer)
}

export function createVectorStore(root: string): void {
  createLocalFolder(root)
  writeRows(toVectorsPath(root), SCHEMA_SQL, [])
}

export function readVectorKeys(root: string): ReadonlySet<string> {
  const rows = readRows(toVectorsPath(root), 'SELECT key FROM vectors;') as readonly {
    readonly key: string
  }[]

  return new Set(rows.map(({ key }) => key))
}

/** Every vector by its key. Empty before the first `docplan index`. */
export function readVectors(root: string): ReadonlyMap<string, Float32Array> {
  if (!existsSync(toVectorsPath(root))) {
    return new Map()
  }

  const rows = readRows(
    toVectorsPath(root),
    'SELECT key, vector FROM vectors;',
  ) as readonly KeyedVector[]

  return new Map(rows.map(({ key, vector }) => [key, toNumbers(vector)]))
}

export function addVectors(root: string, vectors: readonly KeyedVector[]): void {
  writeRows(
    toVectorsPath(root),
    SCHEMA_SQL,
    vectors.map(({ key, vector }) => ({
      sql: 'INSERT OR REPLACE INTO vectors VALUES (?, ?);',
      values: [key, vector],
    })),
  )
}

export function removeVectors(root: string, keys: readonly string[]): void {
  writeRows(
    toVectorsPath(root),
    SCHEMA_SQL,
    keys.map((key) => ({ sql: 'DELETE FROM vectors WHERE key = ?;', values: [key] })),
  )
}
