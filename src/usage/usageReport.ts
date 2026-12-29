// The text of `docplan usage`.

import type { Project } from '../shared/project.js'
import { isPlanFile, isRuleFile } from '../shared/sources.js'
import {
  countRepeatReads,
  findMissedSearches,
  followSearches,
  groupBy,
  toSessionKey,
  toTotals,
} from './measureUsage.js'
import type { FollowedSearch, SearchOutcome, UsageTotals } from './measureUsage.js'
import { readUsage } from './readUsage.js'
import type {
  RecordedRead,
  RecordedSearch,
  RecordedTerminalRead,
  RecordedUsage,
} from './readUsage.js'

const NO_PLAN = 'No plan'
const COLUMN_GAP = '  '
const SESSION_LENGTH = 8
const MINUTE_LENGTH = '2026-01-05T10:00'.length

const COLUMNS = [
  'Searches',
  'Search tokens',
  'Doc reads (partial)',
  'Read tokens',
  'Whole docs',
  'Saved',
]

// With fewer documents, one long or short one decides the percentage, for better or worse.
const FEWEST_DOCUMENTS = 3

const OUTCOME_LABELS: Readonly<Record<SearchOutcome, string>> = {
  'printed-in-full': 'printed in full',
  'read-at-lines': 'read at the lines found',
  'read-whole': 'read whole',
  'read-elsewhere': 'read somewhere else',
  'only-printed': 'only what it printed',
  'nothing-read': 'nothing read',
  'not-known': 'not known',
}

const NOTES = `"Saved" is an estimate: what the searches and the reads took, against reading the same documents whole
once in each session. It needs ${FEWEST_DOCUMENTS} documents or more. Nobody can know what the agent would have read
without docplan. "10 to 40%": 10 with the documents that were opened, as in "Whole docs", and 40 with the ones whose
text a search printed too, if each of those had the answer. Tokens are characters / 4. Agents without a hook only
have their searches counted.`

export type ReportOptions = {
  /** A day, as 2026-01-05, or empty for everything. */
  readonly since: string
  /** One line for each session instead of each plan. */
  readonly isBySession: boolean
  /** Also lists the searches that led nowhere. They quote what was searched. */
  readonly hasMissed: boolean
}

type TableLine = readonly string[]

function toNumberText(value: number): string {
  return value.toLocaleString('en-US')
}

/** "39%", "10 to 40%" when what a search printed can have been enough, or "-" with too few documents. */
function toSavedText(totals: UsageTotals): string {
  const { documentCount, documentCountWithPrinted, wholeTokens, wholeTokensWithPrinted } = totals
  const usedTokens = totals.searchTokens + totals.readTokens
  const toPercent = (tokens: number) => Math.round((1 - usedTokens / tokens) * 100)

  if (documentCountWithPrinted < FEWEST_DOCUMENTS) {
    return '-'
  }

  const highestPercent = toPercent(wholeTokensWithPrinted)

  if (documentCount < FEWEST_DOCUMENTS) {
    return `up to ${highestPercent}%`
  }

  const lowestPercent = toPercent(wholeTokens)

  return lowestPercent === highestPercent
    ? `${lowestPercent}%`
    : `${lowestPercent} to ${highestPercent}%`
}

function toTableLine(label: string, usage: RecordedUsage): TableLine {
  const totals = toTotals(usage)

  return [
    label,
    toNumberText(totals.searchCount),
    toNumberText(totals.searchTokens),
    `${toNumberText(totals.readCount)} (${toNumberText(totals.partialReadCount)})`,
    toNumberText(totals.readTokens),
    totals.wholeTokens === 0 ? '-' : toNumberText(totals.wholeTokens),
    toSavedText(totals),
  ]
}

/** The first column to the left, and the numbers to the right. */
function toTableText(lines: readonly TableLine[]): string {
  const widths = (lines[0] ?? []).map((_, columnIndex) =>
    Math.max(...lines.map((line) => line[columnIndex]?.length ?? 0)),
  )

  return lines
    .map((line) =>
      line
        .map((cell, columnIndex) => {
          const width = widths[columnIndex] ?? 0

          return columnIndex === 0 ? cell.padEnd(width) : cell.padStart(width)
        })
        .join(COLUMN_GAP),
    )
    .join('\n')
}

/** "2026-01-05 10:00 3f2a9c1b", or only the day when the agent doesn't name its session. */
function toSessionLabel(firstUse: RecordedSearch | RecordedRead): string {
  const { session, time } = firstUse

  return session === ''
    ? toSessionKey(firstUse)
    : `${time.slice(0, MINUTE_LENGTH).replace('T', ' ')} ${session.slice(0, SESSION_LENGTH)}`
}

function toUsageTable(usage: RecordedUsage, isBySession: boolean): string {
  const { searches, reads } = usage
  const toKey = isBySession ? toSessionKey : ({ plan }: RecordedSearch | RecordedRead) => plan
  const searchGroups = groupBy(searches, toKey)
  const readGroups = groupBy(reads, toKey)

  // Oldest first.
  const allUses = [...searches, ...reads].toSorted((first, second) =>
    first.time.localeCompare(second.time),
  )

  const lines = [...groupBy(allUses, toKey)].map(([key, [firstUse]]) => {
    const planLabel = key === '' ? NO_PLAN : key
    const label = isBySession && firstUse !== undefined ? toSessionLabel(firstUse) : planLabel

    return toTableLine(label, {
      searches: searchGroups.get(key) ?? [],
      reads: readGroups.get(key) ?? [],
    })
  })

  return toTableText([
    [isBySession ? 'Session (UTC)' : 'Plan', ...COLUMNS],
    ...lines,
    ...(lines.length > 1 ? [toTableLine('Total', usage)] : []),
  ])
}

/** "3 read whole, 1 nothing read", the most common first. */
function toCountsText(labels: readonly string[]): string {
  return [...groupBy(labels, (label) => label)]
    .map(([label, items]) => ({ label, count: items.length }))
    .toSorted((first, second) => second.count - first.count)
    .map(({ label, count }) => `${toNumberText(count)} ${label}`)
    .join(', ')
}

/** The reads that aren't in the table, with their tokens: nothing is left out in silence. */
function toOtherReadsLine(
  name: string,
  reason: string,
  reads: readonly RecordedRead[],
): readonly string[] {
  const tokens = reads.reduce((total, { readTokens }) => total + readTokens, 0)

  return reads.length === 0
    ? []
    : [
        `Reads of ${name}: ${toNumberText(reads.length)}, again in the same session: ${toNumberText(countRepeatReads(reads))}, tokens: ${toNumberText(tokens)}. Not in the table: ${reason}.`,
      ]
}

function toFullSearchesLine(followedSearches: readonly FollowedSearch[]): readonly string[] {
  const fullSearches = followedSearches.filter(({ search }) => search.isFull)
  const tokens = fullSearches.reduce((total, { search }) => total + search.outputTokens, 0)

  return fullSearches.length === 0
    ? []
    : [
        `Searches with --full: ${toNumberText(fullSearches.length)}, tokens: ${toNumberText(tokens)}.`,
      ]
}

type Details = {
  readonly followedSearches: readonly FollowedSearch[]
  readonly docReads: readonly RecordedRead[]
  readonly ruleReads: readonly RecordedRead[]
  readonly planReads: readonly RecordedRead[]
  readonly terminalReads: readonly RecordedTerminalRead[]
}

function toDetailLines(details: Details): readonly string[] {
  const { followedSearches, docReads, ruleReads, planReads, terminalReads } = details
  const outcomes = followedSearches.map(({ outcome }) => OUTCOME_LABELS[outcome])

  const planStatuses = followedSearches
    .filter(({ search }) => search.plan !== '')
    .map(({ search }) => search.planStatus || 'without a status')

  return [
    ...(outcomes.length > 0 ? [`After a search: ${toCountsText(outcomes)}.`] : []),
    ...toFullSearchesLine(followedSearches),
    ...(planStatuses.length > 0
      ? [`Searches by the plan's status: ${toCountsText(planStatuses)}.`]
      : []),
    ...(docReads.length > 0
      ? [`Docs read again in the same session: ${toNumberText(countRepeatReads(docReads))}.`]
      : []),
    ...(terminalReads.length > 0
      ? [
          `Docs read or searched from the terminal: ${toNumberText(terminalReads.length)}. Not in the table: how much was printed isn't known.`,
        ]
      : []),
    ...toOtherReadsLine('plans', 'an agent rereads the plan it works on', planReads),
    ...toOtherReadsLine('rule files', 'they are read whole on purpose', ruleReads),
  ]
}

function toMissedText(followedSearches: readonly FollowedSearch[], { settings }: Project): string {
  const missedSearches = findMissedSearches(followedSearches, settings.synonyms)

  if (missedSearches.length === 0) {
    return 'No search led nowhere and then worked with other words.\n'
  }

  const lines = missedSearches.map(
    ({ question, nextQuestion, nextPath }) =>
      `  "${question}", then "${nextQuestion}" found ${nextPath}`,
  )

  return [
    'Searches that led nowhere until the words changed. The first words may belong in the "keywords" of',
    'the document:',
    ...lines,
    '',
  ].join('\n')
}

function toEmptyText(project: Project, since: string): string {
  if (!project.settings.recordUsage) {
    return 'Nothing to report: "recordUsage" is false in this project.\n'
  }

  return since === ''
    ? 'Nothing recorded yet. Each docplan search is, and the documents that Claude Code reads are too, once docplan init --write has added its hook.\n'
    : `Nothing recorded since ${since}.\n`
}

export function toUsageReport(
  project: Project,
  { since, isBySession, hasMissed }: ReportOptions,
): string {
  const { searches, reads, terminalReads } = readUsage(project, since)

  if (searches.length === 0 && reads.length === 0 && terminalReads.length === 0) {
    return toEmptyText(project, since)
  }

  const isDoc = (path: string) => !isRuleFile(project, path) && !isPlanFile(project, path)
  const docReads = reads.filter(({ path }) => isDoc(path))

  // A --full search counts as reading its best document, and here only when that is a doc. What it
  // printed always counts.
  const tableSearches = searches.map((search) => ({
    ...search,
    hits: search.hits.slice(0, 1).filter(({ path }) => isDoc(path)),
  }))

  // With the rule files and the plans: a search can lead to one.
  const followedSearches = followSearches({ searches, reads })

  return [
    // Only plans, rule files or terminal commands leave no row for it.
    ...(searches.length > 0 || docReads.length > 0
      ? [toUsageTable({ searches: tableSearches, reads: docReads }, isBySession), '']
      : []),
    ...toDetailLines({
      followedSearches,
      docReads,
      ruleReads: reads.filter(({ path }) => isRuleFile(project, path)),
      planReads: reads.filter(({ path }) => isPlanFile(project, path)),
      terminalReads: terminalReads.filter(({ path }) => isDoc(path)),
    }),
    '',
    ...(hasMissed ? [toMissedText(followedSearches, project)] : []),
    NOTES,
    '',
  ].join('\n')
}
