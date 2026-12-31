// Builds the section index (.docplan/index.db) from the project's markdown. The index is derived: the
// markdown is the source of truth.

import { existsSync, readFileSync, rmSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { withoutClosingQuestions } from '../shared/closingQuestions.js'
import { createLocalFolder, LOCAL_FOLDER } from '../shared/localFolder.js'
import type { Project } from '../shared/project.js'
import { replaceFile } from '../shared/replaceFile.js'
import { readHeader, splitMarkdown } from '../shared/sections.js'
import { toSectionParts } from '../shared/sectionParts.js'
import type { Section } from '../shared/sections.js'
import { findSources } from '../shared/sources.js'
import { readRows, writeRows } from '../shared/sqlite.js'
import type { SqlStatement, SqlValue } from '../shared/sqlite.js'
import { findCodeNameWords } from './codeNames.js'

const INDEX_FILE = 'index.db'
const MILLISECONDS_PER_SECOND = 1000

// Raise it when the tables or the way sections are split change: older indexes are rebuilt.
const INDEX_VERSION = 5

// The header fields stored per document, in column order. `path` comes first.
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
  ${DOCUMENT_FIELDS.map((field) => `${field} TEXT NOT NULL`).join(',\n  ')}
);
`

export type IndexSummary = {
  readonly documentCount: number
  readonly sectionCount: number
}

type SourceDocument = {
  readonly path: string
  readonly text: string
}

export function toIndexPath(root: string): string {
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

function toDocumentInserts({ path, text }: SourceDocument): readonly SqlStatement[] {
  const header = readHeader(text)

  return [
    toInsert('documents', [path, ...DOCUMENT_FIELDS.map((field) => header[field] ?? '')]),
    ...splitMarkdown(text, path).flatMap((section) => [
      toSectionInsert(section, header.keywords ?? ''),
      ...toPartInserts(section),
    ]),
  ]
}

/**
 * Splits every source and writes the index. It writes a temporary file and renames it, so a search never
 * reads a half-built index. The file is named after the process, so two searches that rebuild at once
 * never write to the same one.
 */
export function buildIndex(project: Project): void {
  const indexPath = toIndexPath(project.root)
  const temporaryPath = `${indexPath}.${process.pid}.building`
  const startTime = Date.now() / MILLISECONDS_PER_SECOND

  const documents = findSources(project).map((path) => ({
    path,
    text: readFileSync(join(project.root, path), 'utf8'),
  }))

  const inserts = documents.flatMap((document) => toDocumentInserts(document))

  createLocalFolder(project.root)
  rmSync(temporaryPath, { force: true })

  try {
    writeRows(temporaryPath, SCHEMA_SQL, inserts)
    // Dated from before the sources were read, so one that is saved during the build counts as newer.
    utimesSync(temporaryPath, startTime, startTime)
    replaceFile(temporaryPath, indexPath)
  } finally {
    rmSync(temporaryPath, { force: true })
  }
}

/** The documents in the index. Undefined when it's from another version or can't be read. */
function readIndexedPaths(indexPath: string): readonly string[] | undefined {
  try {
    // The version first: an index from another one may have no documents table.
    const [versionRow] = readRows(indexPath, 'PRAGMA user_version;') as readonly {
      readonly user_version: number
    }[]

    if (versionRow?.user_version !== INDEX_VERSION) {
      return undefined
    }

    const pathRows = readRows(indexPath, 'SELECT path FROM documents;') as readonly {
      readonly path: string
    }[]

    return pathRows.map(({ path }) => path).toSorted()
  } catch {
    // Such as a damaged file. Building the index again fixes it, or fails with the real reason.
    return undefined
  }
}

/** Whether the index is missing, damaged, from another version, or older than its documents. */
export function isIndexStale(project: Project): boolean {
  const indexPath = toIndexPath(project.root)

  if (!existsSync(indexPath)) {
    return true
  }

  const sources = findSources(project)
  const indexTime = statSync(indexPath).mtimeMs

  const hasNewerSource = sources.some(
    (path) => statSync(join(project.root, path)).mtimeMs >= indexTime,
  )

  if (hasNewerSource) {
    return true
  }

  return readIndexedPaths(indexPath)?.join('\n') !== sources.join('\n')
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
