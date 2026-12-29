// Queries the index. The caller brings it up to date first (updateIndex).

import { PR_SUFFIX } from '../shared/documentHeader.js'
import type { Project } from '../shared/project.js'
import { MARKDOWN_EXTENSION } from '../shared/sources.js'
import { readRows, toSqlString } from '../shared/sqlite.js'
import { toIndexPath } from './sectionIndex.js'

export const DEFAULT_LIMIT = 5

const SNIPPET_TOKENS = 24

// The body's position among the index's columns (path, heading, body...), counted from 0.
const BODY_COLUMN = 2

// bm25 weights, in column order: path, heading, body, keywords, code names, and three that aren't
// indexed. A heading named after the question outranks a passing mention in a body. Only a section's own
// heading counts, so a file's title doesn't lift every section in it. Keywords belong to the whole
// document: they bring it up, but never above a heading that matches. The words of a code name count as
// much as the body they come from.
const COLUMN_WEIGHTS = '2.0, 6.0, 1.0, 2.0, 1.0, 0.0, 0.0, 0.0'

// Plans record how something gets built; the docs record what it is. bm25 scores are negative (lower
// ranks first), so halving a plan's score ranks it below a doc that matches as well.
const PLAN_SCORE_FACTOR = 0.5

export type SearchOptions = {
  readonly matchQuery: string
  readonly limit: number
  /** Only documents whose path starts with this. Empty for all. */
  readonly pathPrefix: string
}

export type SectionHit = {
  readonly path: string
  readonly trail: string
  readonly startLine: number
  readonly endLine: number
  readonly snippet: string
  readonly body: string
}

export type IndexedDocument = {
  readonly path: string
  readonly title: string
  readonly summary: string
  readonly status: string
  readonly suggestedModel: string
}

/** Not LIKE, which reads "_" and "%" in a path as wildcards. */
function toPathCondition(pathPrefix: string): string {
  const prefix = toSqlString(pathPrefix)

  return `substr(path, 1, length(${prefix})) = ${prefix}`
}

/**
 * The sections that match, best first. An open plan repeats the words of what it builds in every section,
 * so only its best one competes with the docs. The rest come after everything else that matches.
 */
export function findSections(project: Project, options: SearchOptions): readonly SectionHit[] {
  const { plansFolder } = project.settings
  const isPlan = toPathCondition(`${plansFolder}/`)
  const isSearchingPlans = options.pathPrefix.startsWith(plansFolder)

  // The inner LIMIT keeps every row. It makes SQLite finish that query first: bm25 and snippet don't
  // work in one that also numbers its rows.
  const rows = readRows(
    toIndexPath(project.root),
    `
WITH matches AS (
  SELECT path, trail, start_line AS startLine, end_line AS endLine,
    snippet(sections, ${BODY_COLUMN}, '[', ']', '...', ${SNIPPET_TOKENS}) AS snippet, body,
    ${isPlan} AS isPlan,
    bm25(sections, ${COLUMN_WEIGHTS}) * (CASE WHEN ${isPlan} THEN ${PLAN_SCORE_FACTOR} ELSE 1 END) AS score
  FROM sections
  WHERE sections MATCH ${toSqlString(options.matchQuery)} AND ${toPathCondition(options.pathPrefix)}
  ORDER BY score
  LIMIT -1
),
ranked AS (
  SELECT *, row_number() OVER (
    PARTITION BY replace(path, ${toSqlString(PR_SUFFIX)}, ${toSqlString(MARKDOWN_EXTENSION)})
    ORDER BY score
  ) AS planRank
  FROM matches
)
SELECT path, trail, startLine, endLine, snippet, body
FROM ranked
ORDER BY ${isSearchingPlans ? '' : '(isPlan AND planRank > 1), '}score
LIMIT ${options.limit};`,
  )

  // The columns of the query above.
  return rows as readonly SectionHit[]
}

export function findDocuments(project: Project, pathPrefix: string): readonly IndexedDocument[] {
  const rows = readRows(
    toIndexPath(project.root),
    `
SELECT path, title, summary, status, suggested_model AS suggestedModel
FROM documents
WHERE ${toPathCondition(pathPrefix)}
ORDER BY path;`,
  )

  // The columns of the query above.
  return rows as readonly IndexedDocument[]
}
