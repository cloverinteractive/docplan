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
      ? { date: kept.date, results: kept.results }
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

/** The results by their question, without the questions that are there more than once. */
function toUniqueQuestions(
  results: readonly QuestionResult[],
): ReadonlyMap<string, QuestionResult> {
  const counts = new Map<string, number>()

  for (const { question } of results) {
    counts.set(question, (counts.get(question) ?? 0) + 1)
  }

  return new Map(
    results
      .filter(({ question }) => counts.get(question) === 1)
      .map((result) => [result.question, result]),
  )
}

/**
 * The questions that are in both runs. When a document moves or a heading changes, its questions expect another
 * place: then the words of the question are enough, if no other question has the same ones.
 */
function compareResults(
  before: readonly QuestionResult[],
  now: readonly QuestionResult[],
): readonly Comparison[] {
  const resultsBefore = new Map(before.map((result) => [toKey(result), result]))
  const uniqueBefore = toUniqueQuestions(before)
  const uniqueNow = toUniqueQuestions(now)

  return now.flatMap((result) => {
    const movedResult = uniqueNow.has(result.question)
      ? uniqueBefore.get(result.question)
      : undefined

    const resultBefore = resultsBefore.get(toKey(result)) ?? movedResult

    return resultBefore === undefined ? [] : [{ before: resultBefore, now: result }]
  })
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

/** What moved between two runs. Only the questions that are in both count. */
export function toChangeLines(
  { date, results }: KeptBenchmark,
  now: readonly QuestionResult[],
): readonly string[] {
  const comparisons = compareResults(results, now)
  const newCount = now.length - comparisons.length
  const newText = newCount > 0 ? [`New questions, not compared: ${newCount}`] : []

  if (comparisons.length === 0) {
    return [`Since the run of ${date}: no question is the same.`]
  }

  const resultsBefore = comparisons.map(({ before }) => before)
  const resultsNow = comparisons.map((comparison) => comparison.now)
  const lowerQuestions = comparisons.filter((comparison) => isLower(comparison))
  const higherQuestions = comparisons.filter((comparison) => isHigher(comparison))
  const tokensBefore = sumTokens(resultsBefore)
  const tokensNow = sumTokens(resultsNow)

  if (lowerQuestions.length === 0 && higherQuestions.length === 0 && tokensNow === tokensBefore) {
    return [`Since the run of ${date}: nothing moved.`, ...newText]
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
    ...newText,
  ]
}
