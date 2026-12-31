// Keeps the result of `docplan benchmark`, and says what moved since then: a new document can take the place of
// a better one, and the totals alone don't say which.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createLocalFolder, LOCAL_FOLDER } from '../shared/localFolder.js'
import { isRecord } from '../shared/project.js'

const RESULT_FILE = 'benchmark.json'
const JSON_INDENT = 2

const MISS_PLACE = 0
const SHOWN_COSTS = 3

// Less than this is a word here and there in the documents, not a search that got worse.
const NOTABLE_TOKENS_PERCENT = 1

export type QuestionResult = {
  readonly question: string
  readonly path: string
  readonly heading: string
  /** The place of the right section among the results, from 1. 0 when the search doesn't show it. */
  readonly place: number
  readonly firstHit: string
  readonly searchTokens: number
}

export type KeptBenchmark = {
  /** The local day, as YYYY-MM-DD. */
  readonly date: string
  /** Whether it also searched by meaning. Undefined in a run that a version before 0.5.1 kept. */
  readonly isByMeaning: boolean | undefined
  readonly results: readonly QuestionResult[]
}

/** The same question in two runs. */
type Comparison = {
  readonly before: QuestionResult
  readonly now: QuestionResult
}

function isQuestionResult(value: unknown): value is QuestionResult {
  return (
    isRecord(value) &&
    [value.question, value.path, value.heading, value.firstHit].every(
      (field) => typeof field === 'string',
    ) &&
    [value.place, value.searchTokens].every((field) => typeof field === 'number')
  )
}

/** The result of an earlier run. Undefined when there is none, or when the file can't be understood. */
export function readKeptBenchmark(root: string): KeptBenchmark | undefined {
  const resultPath = join(root, LOCAL_FOLDER, RESULT_FILE)

  if (!existsSync(resultPath)) {
    return undefined
  }

  try {
    const kept: unknown = JSON.parse(readFileSync(resultPath, 'utf8'))

    return isRecord(kept) &&
      typeof kept.date === 'string' &&
      Array.isArray(kept.results) &&
      kept.results.every(isQuestionResult)
      ? {
          date: kept.date,
          isByMeaning: typeof kept.isByMeaning === 'boolean' ? kept.isByMeaning : undefined,
          results: kept.results,
        }
      : undefined
  } catch {
    return undefined
  }
}

export function keepBenchmark(root: string, benchmark: KeptBenchmark): void {
  createLocalFolder(root)

  writeFileSync(
    join(root, LOCAL_FOLDER, RESULT_FILE),
    `${JSON.stringify(benchmark, undefined, JSON_INDENT)}\n`,
  )
}

function toKey({ question, path, heading }: QuestionResult): string {
  return JSON.stringify([question, path, heading])
}

/** The only result with these words. Undefined when there is none, or when several have them. */
function findOnlyResult(
  results: readonly QuestionResult[],
  question: string,
): QuestionResult | undefined {
  const [result, ...others] = results.filter((item) => item.question === question)

  return others.length === 0 ? result : undefined
}

/**
 * The questions that are in both runs. One that expects another place now, such as when its document moved, is
 * found by its words, if no other question has the same ones.
 */
function compareResults(
  before: readonly QuestionResult[],
  now: readonly QuestionResult[],
): readonly Comparison[] {
  const resultsBefore = new Map(before.map((result) => [toKey(result), result]))

  return now.flatMap((result) => {
    const { question } = result
    const isOnlyOne = findOnlyResult(now, question) !== undefined

    const resultBefore =
      resultsBefore.get(toKey(result)) ?? (isOnlyOne ? findOnlyResult(before, question) : undefined)

    return resultBefore === undefined ? [] : [{ before: resultBefore, now: result }]
  })
}

function hasOtherPlace({ before, now }: Comparison): boolean {
  return toKey(before) !== toKey(now)
}

/** A miss is below every place. */
function toOrder(place: number): number {
  return place === MISS_PLACE ? Infinity : place
}

function isLower({ before, now }: Comparison): boolean {
  return toOrder(now.place) > toOrder(before.place)
}

function isHigher({ before, now }: Comparison): boolean {
  return toOrder(now.place) < toOrder(before.place)
}

function toPlaceText(place: number): string {
  return place === MISS_PLACE ? 'miss' : `#${place}`
}

/** For a question that went down, also what comes first now: often the document that took its place. */
function toMoveLines(comparison: Comparison): readonly string[] {
  const { before, now } = comparison
  const line = `  ${toPlaceText(before.place)} to ${toPlaceText(now.place)}: ${now.question}`

  return isLower(comparison) ? [line, `    now first: ${now.firstHit}`] : [line]
}

function toGroupLines(title: string, comparisons: readonly Comparison[]): readonly string[] {
  return comparisons.length === 0
    ? []
    : [`${title}: ${comparisons.length}`, ...comparisons.flatMap((item) => toMoveLines(item))]
}

function countFirst(results: readonly QuestionResult[]): number {
  return results.filter(({ place }) => place === 1).length
}

function countFound(results: readonly QuestionResult[]): number {
  return results.filter(({ place }) => place !== MISS_PLACE).length
}

function sumTokens(results: readonly QuestionResult[]): number {
  return results.reduce((total, { searchTokens }) => total + searchTokens, 0)
}

/** The questions whose searches grew the most, when all of them together did. */
function toCostLines(comparisons: readonly Comparison[]): readonly string[] {
  const costs = comparisons
    .map(({ before, now }) => ({
      question: now.question,
      addedTokens: now.searchTokens - before.searchTokens,
    }))
    .filter(({ addedTokens }) => addedTokens > 0)
    .toSorted((first, second) => second.addedTokens - first.addedTokens)
    .slice(0, SHOWN_COSTS)

  return [
    'Most of the added tokens:',
    ...costs.map(({ question, addedTokens }) => `  +${addedTokens}: ${question}`),
  ]
}

/** When only one of the runs used the add-on, the documents may not be what changed the results. */
function toOtherSearchLines(before: KeptBenchmark, now: KeptBenchmark): readonly string[] {
  if (before.isByMeaning === undefined || before.isByMeaning === now.isByMeaning) {
    return []
  }

  return [
    before.isByMeaning
      ? 'That run also searched by meaning, and this one only by words. That alone can move results.'
      : 'That run searched only by words, and this one also by meaning. That alone can move results.',
  ]
}

/** What moved between two runs. Only the questions that are in both count. */
export function toChangeLines(before: KeptBenchmark, now: KeptBenchmark): readonly string[] {
  const { date } = before
  const comparisons = compareResults(before.results, now.results)
  const newCount = now.results.length - comparisons.length
  const otherPlaceCount = comparisons.filter((comparison) => hasOtherPlace(comparison)).length

  const noteLines = [
    ...toOtherSearchLines(before, now),
    ...(otherPlaceCount > 0
      ? [`Questions that expect another place now, still compared: ${otherPlaceCount}`]
      : []),
    ...(newCount > 0 ? [`New questions, not compared: ${newCount}`] : []),
  ]

  if (comparisons.length === 0) {
    return [`Since the run of ${date}: no question is the same.`]
  }

  const resultsBefore = comparisons.map((comparison) => comparison.before)
  const resultsNow = comparisons.map((comparison) => comparison.now)
  const lowerQuestions = comparisons.filter((comparison) => isLower(comparison))
  const higherQuestions = comparisons.filter((comparison) => isHigher(comparison))
  const tokensBefore = sumTokens(resultsBefore)
  const tokensNow = sumTokens(resultsNow)

  if (lowerQuestions.length === 0 && higherQuestions.length === 0 && tokensNow === tokensBefore) {
    return [`Since the run of ${date}: nothing moved.`, ...noteLines]
  }

  const tokensPercent = ((tokensNow - tokensBefore) / tokensBefore) * 100
  const isCostlier = tokensPercent > NOTABLE_TOKENS_PERCENT

  const isWorse =
    isCostlier ||
    countFirst(resultsNow) < countFirst(resultsBefore) ||
    countFound(resultsNow) < countFound(resultsBefore)

  const signText = tokensPercent > 0 ? '+' : ''

  return [
    `Since the run of ${date}${isWorse ? ', it got worse' : ''}:`,
    `Found first: ${countFirst(resultsBefore)} to ${countFirst(resultsNow)}. Found: ${countFound(resultsBefore)} to ${countFound(resultsNow)}. Tokens: ${tokensBefore} to ${tokensNow} (${signText}${tokensPercent.toFixed(1)}%)`,
    ...toGroupLines('Down', lowerQuestions),
    ...toGroupLines('Up', higherQuestions),
    ...(isCostlier ? toCostLines(comparisons) : []),
    ...noteLines,
  ]
}
