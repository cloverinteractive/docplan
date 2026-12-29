// Writes down each search and each document read, in .docplan/usage.db. It stays on this computer: git
// never sees the folder, and nothing is sent anywhere. Apart from the index, which is built again often.

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readOpenPlans } from '../plans/plans.js'
import type { Plan } from '../plans/plans.js'
import { hasTaskId } from '../plans/taskIds.js'
import type { SectionHit } from '../search/findSections.js'
import { estimateTokens } from '../shared/estimateTokens.js'
import { createLocalFolder, LOCAL_FOLDER } from '../shared/localFolder.js'
import type { Project } from '../shared/project.js'
import { writeRows } from '../shared/sqlite.js'
import type { SqlValue } from '../shared/sqlite.js'

const USAGE_FILE = 'usage.db'

/** Since 0.3.0: a file from before doesn't have it until the next use is written down. */
export const TERMINAL_READS_TABLE = 'terminal_reads'

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS searches (
  id INTEGER PRIMARY KEY,
  happened_at TEXT NOT NULL,
  session TEXT NOT NULL,
  plan TEXT NOT NULL,
  plan_status TEXT NOT NULL,
  question TEXT NOT NULL,
  path_prefix TEXT NOT NULL,
  is_full INTEGER NOT NULL,
  hits TEXT NOT NULL,
  output_tokens INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS document_reads (
  id INTEGER PRIMARY KEY,
  happened_at TEXT NOT NULL,
  session TEXT NOT NULL,
  plan TEXT NOT NULL,
  plan_status TEXT NOT NULL,
  path TEXT NOT NULL,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  is_whole INTEGER NOT NULL,
  read_tokens INTEGER NOT NULL,
  whole_tokens INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ${TERMINAL_READS_TABLE} (
  id INTEGER PRIMARY KEY,
  happened_at TEXT NOT NULL,
  session TEXT NOT NULL,
  plan TEXT NOT NULL,
  plan_status TEXT NOT NULL,
  path TEXT NOT NULL
);
`

export type SearchUse = {
  /** The agent's session. Empty when the agent doesn't say, or a person searched. */
  readonly session: string
  readonly question: string
  readonly pathPrefix: string
  readonly isFull: boolean
  readonly hits: readonly SectionHit[]
  /** What the search printed. */
  readonly output: string
}

export type DocumentUse = {
  readonly session: string
  /** Relative to the project root. */
  readonly path: string
  /** Counted from 1. Undefined when the read starts at the top. */
  readonly firstLine: number | undefined
  /** Undefined when the read goes to the end. */
  readonly lineCount: number | undefined
}

export type TerminalReads = {
  readonly session: string
  /** Relative to the project root. A folder that was searched ends in "/". */
  readonly paths: readonly string[]
}

export function toUsagePath(root: string): string {
  return join(root, LOCAL_FOLDER, USAGE_FILE)
}

/** Empty outside a git repository, and when no branch is checked out. */
function readCurrentBranch(root: string): string {
  const result = spawnSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' })

  return result.error || result.status !== 0 ? '' : result.stdout.trim()
}

/** The open plan that names the current branch, or else one whose task is in the branch's name. */
function findCurrentPlan(project: Project): Plan | undefined {
  const openPlans = readOpenPlans(project)
  const currentBranch = openPlans.length === 0 ? '' : readCurrentBranch(project.root)

  if (currentBranch === '') {
    return undefined
  }

  return (
    openPlans.find(({ branch }) => branch === currentBranch) ??
    openPlans.find(({ tasks }) => tasks.some((task) => hasTaskId(currentBranch, task)))
  )
}

type Row = Readonly<Record<string, SqlValue>>

function addRows(project: Project, table: string, rows: readonly Row[]): void {
  const plan = findCurrentPlan(project)

  const inserts = rows.map((row) => {
    const fullRow: Row = {
      happened_at: new Date().toISOString(),
      plan: plan?.name ?? '',
      plan_status: plan?.status ?? '',
      ...row,
    }

    const columns = Object.keys(fullRow)
    const placeholders = columns.map(() => '?').join(', ')

    return {
      sql: `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders});`,
      values: Object.values(fullRow),
    }
  })

  createLocalFolder(project.root)
  writeRows(toUsagePath(project.root), SCHEMA_SQL, inserts)
}

/** Never fails: a search must answer even when its use can't be written down. */
export function recordSearch(project: Project, use: SearchUse): void {
  if (!project.settings.recordUsage) {
    return
  }

  try {
    // The size of each document too: a full search prints the text, so it counts as reading, and that
    // works with every agent.
    const hits = use.hits.map(({ path, startLine, endLine }) => ({
      path,
      startLine,
      endLine,
      wholeTokens: estimateTokens(readFileSync(join(project.root, path), 'utf8')),
    }))

    addRows(project, 'searches', [
      {
        session: use.session,
        question: use.question,
        path_prefix: use.pathPrefix,
        is_full: Number(use.isFull),
        hits: JSON.stringify(hits),
        output_tokens: estimateTokens(use.output),
      },
    ])
  } catch {
    // Such as a folder that can't be written to.
  }
}

/** Measures the lines in the file itself: what an agent's tool returns isn't documented. */
export function recordDocumentRead(project: Project, use: DocumentUse): void {
  if (!project.settings.recordUsage) {
    return
  }

  const text = readFileSync(join(project.root, use.path), 'utf8')
  const lines = text.replace(/\n$/, '').split('\n')
  const startLine = Math.max(use.firstLine ?? 1, 1)
  const endLine = Math.min(startLine + (use.lineCount ?? lines.length) - 1, lines.length)
  const isWhole = startLine === 1 && endLine === lines.length
  const readText = isWhole ? text : lines.slice(startLine - 1, endLine).join('\n')

  addRows(project, 'document_reads', [
    {
      session: use.session,
      path: use.path,
      start_line: startLine,
      end_line: endLine,
      is_whole: Number(isWhole),
      read_tokens: estimateTokens(readText),
      whole_tokens: estimateTokens(text),
    },
  ])
}

/** Only which ones: how much of them the command printed isn't known. */
export function recordTerminalReads(project: Project, { session, paths }: TerminalReads): void {
  if (!project.settings.recordUsage || paths.length === 0) {
    return
  }

  addRows(
    project,
    TERMINAL_READS_TABLE,
    paths.map((path) => ({ session, path })),
  )
}
