// Reads back what usageRecord.ts wrote down.

import { existsSync } from 'node:fs'
import type { Project } from '../shared/project.js'
import { readRows } from '../shared/sqlite.js'
import { TERMINAL_READS_TABLE, toUsagePath } from './usageRecord.js'

type Use = {
  /** In UTC, as 2026-01-05T10:00:00.000Z. */
  readonly time: string
  /** Empty when the agent doesn't say. */
  readonly session: string
  /** Empty when no plan was for the branch. */
  readonly plan: string
  readonly planStatus: string
}

export type FoundSection = {
  readonly path: string
  readonly startLine: number
  readonly endLine: number
  readonly wholeTokens: number
  /** Whether a normal search printed its text. Since 0.3.0, for the best one. */
  readonly isPrinted?: boolean
}

export type RecordedSearch = Use & {
  readonly question: string
  /** Whether it printed the sections whole. */
  readonly isFull: boolean
  readonly hits: readonly FoundSection[]
  readonly outputTokens: number
}

export type RecordedRead = Use & {
  readonly path: string
  readonly startLine: number
  readonly endLine: number
  readonly isWhole: boolean
  readonly readTokens: number
  readonly wholeTokens: number
}

/** A document that a terminal command read, or a folder that it searched, which ends in "/". */
export type RecordedTerminalRead = Use & { readonly path: string }

export type RecordedUsage = {
  readonly searches: readonly RecordedSearch[]
  readonly reads: readonly RecordedRead[]
}

type AllRecordedUsage = RecordedUsage & { readonly terminalReads: readonly RecordedTerminalRead[] }

type SearchRow = Omit<RecordedSearch, 'isFull' | 'hits'> & {
  readonly isFull: number
  readonly hits: string
}

type ReadRow = Omit<RecordedRead, 'isWhole'> & { readonly isWhole: number }

const USE_COLUMNS = 'happened_at AS time, session, plan, plan_status AS planStatus'

function hasTable(databasePath: string, table: string): boolean {
  const sql = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = :table"

  return readRows(databasePath, sql, { table }).length > 0
}

/**
 * Everything recorded, oldest first.
 *
 * @param since a day, as 2026-01-05, or empty for all of it
 */
export function readUsage(project: Project, since: string): AllRecordedUsage {
  const usagePath = toUsagePath(project.root)

  // SQLite would create the file. An empty one has no tables yet.
  if (!existsSync(usagePath) || !hasTable(usagePath, 'searches')) {
    return { searches: [], reads: [], terminalReads: [] }
  }

  // Dates in this format sort as text.
  const condition = 'WHERE happened_at >= :since ORDER BY happened_at, id;'

  // The columns of each query.
  const searchRows = readRows(
    usagePath,
    `SELECT ${USE_COLUMNS}, question, is_full AS isFull, hits, output_tokens AS outputTokens FROM searches ${condition}`,
    { since },
  ) as readonly SearchRow[]

  const readRowList = readRows(
    usagePath,
    `SELECT ${USE_COLUMNS}, path, start_line AS startLine, end_line AS endLine, is_whole AS isWhole, read_tokens AS readTokens, whole_tokens AS wholeTokens FROM document_reads ${condition}`,
    { since },
  ) as readonly ReadRow[]

  const terminalReads = hasTable(usagePath, TERMINAL_READS_TABLE)
    ? (readRows(
        usagePath,
        `SELECT ${USE_COLUMNS}, path FROM ${TERMINAL_READS_TABLE} ${condition}`,
        { since },
      ) as readonly RecordedTerminalRead[])
    : []

  return {
    terminalReads,
    searches: searchRows.map((row) => ({
      ...row,
      isFull: row.isFull === 1,
      // Written by usageRecord.ts.
      hits: JSON.parse(row.hits) as readonly FoundSection[],
    })),
    reads: readRowList.map((row) => ({ ...row, isWhole: row.isWhole === 1 })),
  }
}
