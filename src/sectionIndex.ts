// Builds the section index (.docplan/index.db) from the project's markdown. The index is derived: the
// markdown is the source of truth.

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { findCodeNameWords } from './codeNames.js'
import type { Project } from './project.js'
import { readHeader, splitMarkdown } from './sections.js'
import type { Section } from './sections.js'
import { findSources } from './sources.js'
import { runSqlite, toSqlString } from './sqlite.js'

const INDEX_FOLDER = '.docplan'
const INDEX_FILE = 'index.db'
const MILLISECONDS_PER_SECOND = 1000

// Raise it when the tables or the way sections are split change: older indexes are rebuilt.
const INDEX_VERSION = 2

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
  return join(root, INDEX_FOLDER, INDEX_FILE)
}

function toSectionInsert(section: Section, keywords: string): string {
  const values = [
    toSqlString(section.path),
    toSqlString(section.heading),
    toSqlString(section.body),
    toSqlString(keywords),
    toSqlString(findCodeNameWords(section.body)),
    toSqlString(section.trail),
    section.startLine,
    section.endLine,
  ]

  return `INSERT INTO sections VALUES (${values.join(', ')});`
}

function toDocumentInserts({ path, text }: SourceDocument): readonly string[] {
  const header = readHeader(text)
  const values = [path, ...DOCUMENT_FIELDS.map((field) => header[field] ?? '')]

  return [
    `INSERT INTO documents VALUES (${values.map((value) => toSqlString(value)).join(', ')});`,
    ...splitMarkdown(text, path).map((section) => toSectionInsert(section, header.keywords ?? '')),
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
  const sql = [SCHEMA_SQL, 'BEGIN;', ...inserts, 'COMMIT;'].join('\n')

  mkdirSync(join(project.root, INDEX_FOLDER), { recursive: true })
  // Hides the whole folder from git, without touching the project's own .gitignore.
  writeFileSync(join(project.root, INDEX_FOLDER, '.gitignore'), '*\n')
  rmSync(temporaryPath, { force: true })

  try {
    runSqlite(temporaryPath, sql)
    // Dated from before the sources were read, so one that is saved during the build counts as newer.
    utimesSync(temporaryPath, startTime, startTime)
    renameSync(temporaryPath, indexPath)
  } finally {
    rmSync(temporaryPath, { force: true })
  }
}

/** Whether the index is missing, from another version, or older than the documents it was built from. */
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

  // The version comes first, on a line of its own, and then the paths.
  const [indexVersion] = runSqlite(indexPath, 'PRAGMA user_version;').split('\n')

  if (indexVersion?.trim() !== String(INDEX_VERSION)) {
    return true
  }

  const indexedPaths = runSqlite(indexPath, 'SELECT path FROM documents;')
    .split(/\r?\n/)
    .filter((path) => path.length > 0)
    .toSorted()

  return indexedPaths.join('\n') !== sources.join('\n')
}

export function updateIndex(project: Project, shouldRebuild = false): void {
  if (shouldRebuild || isIndexStale(project)) {
    buildIndex(project)
  }
}
