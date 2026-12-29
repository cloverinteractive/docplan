// The text of `docplan usage`.

import type { Project } from '../shared/project.js'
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
import type { RecordedRead, RecordedSearch, RecordedUsage } from './readUsage.js'

const NO_PLAN = 'No plan'
const COLUMN_GAP = '  '
const SESSION_LENGTH = 8
const MINUTE_LENGTH = '2026-01-05T10:00'.length

const COLUMNS = ['Searches', 'Doc reads (partial)', 'Tokens', 'Whole docs', 'Saved']

const OUTCOME_LABELS: Readonly<Record<SearchOutcome, string>> = {
  'printed-in-full': 'printed in full',
  'read-at-lines': 'read at the lines found',
  'read-whole': 'read whole',
  'read-elsewhere': 'read somewhere else',
  'nothing-read': 'nothing read',
  'not-known': 'not known',
}

const NOTES = `"Saved" is an estimate: what was used, against reading the same documents whole once in each session.
Nobody can know what the agent would have read without docplan. Tokens are characters / 4. Documents
opened with a terminal command, such as cat, aren't counted, nor are those of agents without a hook.`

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

function toSavedText({ usedTokens, wholeTokens }: UsageTotals): string {
  return wholeTokens === 0 ? '-' : `${Math.round((1 - usedTokens / wholeTokens) * 100)}%`
}

function toTableLine(label: string, usage: RecordedUsage): TableLine {
  const totals = toTotals(usage)

  return [
    label,
    toNumberText(totals.searchCount),
    `${toNumberText(totals.readCount)} (${toNumberText(totals.partialReadCount)})`,
    toNumberText(totals.usedTokens),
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

function toDetailLines(
  followedSearches: readonly FollowedSearch[],
  docReads: readonly RecordedRead[],
  ruleReads: readonly RecordedRead[],
): readonly string[] {
  const outcomes = followedSearches.map(({ outcome }) => OUTCOME_LABELS[outcome])

  const planStatuses = followedSearches
    .filter(({ search }) => search.plan !== '')
    .map(({ search }) => search.planStatus || 'without a status')

  const ruleTokens = ruleReads.reduce((total, { readTokens }) => total + readTokens, 0)

  return [
    ...(outcomes.length > 0 ? [`After a search: ${toCountsText(outcomes)}.`] : []),
    ...(planStatuses.length > 0
      ? [`Searches by the plan's status: ${toCountsText(planStatuses)}.`]
      : []),
    ...(docReads.length > 0
      ? [`Docs read again in the same session: ${toNumberText(countRepeatReads(docReads))}.`]
      : []),
    ...(ruleReads.length > 0
      ? [
          `Reads of rule files: ${toNumberText(ruleReads.length)}, again in the same session: ${toNumberText(countRepeatReads(ruleReads))}, tokens: ${toNumberText(ruleTokens)}. Not in the table: they are read whole on purpose.`,
        ]
      : []),
  ]
}

function toMissedText(followedSearches: readonly FollowedSearch[]): string {
  const missedSearches = findMissedSearches(followedSearches)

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

function isRuleFile({ settings }: Project, path: string): boolean {
  return settings.rules.some(({ core, folder }) => path === core || path.startsWith(`${folder}/`))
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
  const { searches, reads } = readUsage(project, since)

  if (searches.length === 0 && reads.length === 0) {
    return toEmptyText(project, since)
  }

  const ruleReads = reads.filter(({ path }) => isRuleFile(project, path))
  const docReads = reads.filter(({ path }) => !isRuleFile(project, path))

  // With the rule files: a search can lead to one.
  const followedSearches = followSearches({ searches, reads })

  return [
    toUsageTable({ searches, reads: docReads }, isBySession),
    '',
    ...toDetailLines(followedSearches, docReads, ruleReads),
    '',
    ...(hasMissed ? [toMissedText(followedSearches)] : []),
    NOTES,
    '',
  ].join('\n')
}
