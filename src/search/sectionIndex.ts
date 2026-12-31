// Builds the section index (.docplan/index.db) from the project's markdown. The index is derived: the
// markdown is the source of truth.

import { existsSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { withoutClosingQuestions } from '../shared/closingQuestions.js'
import { createLocalFolder, LOCAL_FOLDER } from '../shared/localFolder.js'
import type { Project } from '../shared/project.js'
import { readTextFile } from '../shared/readTextFile.js'
import { replaceFile } from '../shared/replaceFile.js'
import { toSectionParts } from '../shared/sectionParts.js'
import { readHeader, splitMarkdown } from '../shared/sections.js'
import type { Section } from '../shared/sections.js'
import { findSources } from '../shared/sources.js'
import { readRows, writeRows } from '../shared/sqlite.js'
import type { SqlStatement, SqlValue } from '../shared/sqlite.js'
import { findCodeNameWords } from './codeNames.js'

const INDEX_FILE = 'index.db'

// Raise it when the tables or the way sections are split change: older indexes are rebuilt.
const INDEX_VERSION = 6

// The header fields stored per document, in column order. `path` and `stamp` come first.
const DOCUMENT_FIELDS = ['title', 'summary', 'status', 'suggested_model'] as const

const SCHEMA_SQL = `
PRAGMA user_version = ${INDEX_VERSION};
CREATE VIRTUAL TABLE sections USING fts5(
  path,
  heading,
  body,
  keywords,
  code_names,
  trail UNINDEXED,
  start_line UNINDEXED,
  end_line UNINDEXED,
  tokenize = 'porter unicode61'
);
CREATE VIRTUAL TABLE section_parts USING fts5(
  body,
  code_names,
  path UNINDEXED,
  section_start_line UNINDEXED,
  start_line UNINDEXED,
  end_line UNINDEXED,
  tokenize = 'porter unicode61'
);
CREATE TABLE documents (
  path TEXT PRIMARY KEY,
  stamp TEXT NOT NULL,
  ${DOCUMENT_FIELDS.map((field) => `${field} TEXT NOT NULL`).join(',\n  ')}
);
`

type SourceDocument = {
  readonly path: string
  readonly stamp: string
  readonly text: string
}

/**
 * What tells that a file changed: another date or size. Not whether it is newer than the index, since an older
 * file can take the place of another, and a date can be in the future.
 */
function readStamp(root: string, path: string): string {
  const { mtimeMs, size } = statSync(join(root, path))

  return `${mtimeMs} ${size}`
}

function toIndexPath(root: string): string {
  return join(root, LOCAL_FOLDER, INDEX_FILE)
}

function toInsert(table: string, values: SqlStatement['values']): SqlStatement {
  return { sql: `INSERT INTO ${table} VALUES (${values.map(() => '?').join(', ')});`, values }
}

function toSectionInsert(section: Section, keywords: string): SqlStatement {
  return toInsert('sections', [
    section.path,
    section.heading,
    section.body,
    keywords,
    findCodeNameWords(section.body),
    section.trail,
    section.startLine,
    section.endLine,
  ])
}

/**
 * The parts of a long section. None for the others: the section itself is what a search shows. A question at
 * its end finds the section, but would also bring up its last part instead of the one that answers.
 */
function toPartInserts(section: Section): readonly SqlStatement[] {
  const parts = toSectionParts({ ...section, body: withoutClosingQuestions(section.body) })

  return parts.length === 1
    ? []
    : parts.map((part) =>
        toInsert('section_parts', [
          part.body,
          findCodeNameWords(part.body),
          section.path,
          section.startLine,
          part.startLine,
          part.endLine,
        ]),
      )
}

function toDocumentInserts({ path, stamp, text }: SourceDocument): readonly SqlStatement[] {
  const header = readHeader(text)

  return [
    toInsert('documents', [path, stamp, ...DOCUMENT_FIELDS.map((field) => header[field] ?? '')]),
    ...splitMarkdown(text, path).flatMap((section) => [
      toSectionInsert(section, header.keywords ?? ''),
      ...toPartInserts(section),
    ]),
  ]
}

/** One document at a time, so the memory it takes depends on the largest one and not on all of them. */
function* readAllInserts(project: Project): Generator<SqlStatement> {
  for (const path of findSources(project)) {
    // Before the text, so a document that is saved during the build counts as changed.
    const stamp = readStamp(project.root, path)

    yield* toDocumentInserts({ path, stamp, text: readTextFile(project.root, path) })
  }
}

/**
 * Splits every source and writes the index. It writes a temporary file and renames it, so a search never
 * reads a half-built index. The file is named after the process, so two searches that rebuild at once
 * never write to the same one.
 */
function buildIndex(project: Project): void {
  const indexPath = toIndexPath(project.root)
  const temporaryPath = `${indexPath}.${process.pid}.building`

  createLocalFolder(project.root)
  rmSync(temporaryPath, { force: true })

  try {
    writeRows(temporaryPath, SCHEMA_SQL, readAllInserts(project))
    replaceFile(temporaryPath, indexPath)
  } finally {
    rmSync(temporaryPath, { force: true })
  }
}

/** The stamp of each document in the index, by its path. Undefined when it's from another version or can't be read. */
function readIndexedStamps(indexPath: string): ReadonlyMap<string, string> | undefined {
  try {
    // The version first: an index from another one may have no documents table.
    const [versionRow] = readRows(indexPath, 'PRAGMA user_version;') as readonly {
      readonly user_version: number
    }[]

    if (versionRow?.user_version !== INDEX_VERSION) {
      return undefined
    }

    const rows = readRows(indexPath, 'SELECT path, stamp FROM documents;') as readonly {
      readonly path: string
      readonly stamp: string
    }[]

    return new Map(rows.map(({ path, stamp }) => [path, stamp]))
  } catch {
    // Such as a damaged file. Building the index again fixes it, or fails with the real reason.
    return undefined
  }
}

/** Whether the index is missing, damaged, from another version, or has other documents than the project. */
function isIndexStale(project: Project): boolean {
  const indexPath = toIndexPath(project.root)
  // SQLite would create the file.
  const indexedStamps = existsSync(indexPath) ? readIndexedStamps(indexPath) : undefined
  const sources = findSources(project)

  return (
    indexedStamps?.size !== sources.length ||
    sources.some((path) => indexedStamps.get(path) !== readStamp(project.root, path))
  )
}

/**
 * Queries the index. When that fails, builds it again and tries once more: the markdown has everything,
 * so a damaged index is never a reason to stop.
 */
export function readIndex(
  project: Project,
  sql: string,
  values: Readonly<Record<string, SqlValue>>,
): readonly unknown[] {
  const indexPath = toIndexPath(project.root)

  try {
    return readRows(indexPath, sql, values)
  } catch {
    buildIndex(project)

    return readRows(indexPath, sql, values)
  }
}

export function updateIndex(project: Project, shouldRebuild = false): void {
  if (shouldRebuild || isIndexStale(project)) {
    buildIndex(project)
  }
}
