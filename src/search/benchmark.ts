// Measures the search against the project's own questions: does the right section come back, and how many
// tokens does finding it cost compared with reading the file whole?
//
// Tokens are estimated as characters / 4. The model per question:
// - with search: the command's output, which has the best hit's text, plus the bodies of the next hits that
//   an agent reads in rank order until it reaches the expected section. On a miss, the output and the whole expected file.
// - without search: the expected file read whole. This assumes the agent opens the right file first, so
//   the baseline is never inflated.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { openMeaningRanking } from '../meaning/meaningRanking.js'
import type { MeaningRanking, StartCommand } from '../meaning/meaningRanking.js'
import { toDateText } from '../shared/dateText.js'
import { estimateTokens } from '../shared/estimateTokens.js'
import { readJsonFile } from '../shared/project.js'
import type { Project } from '../shared/project.js'
import { readTextFile } from '../shared/readTextFile.js'
import { splitMarkdown } from '../shared/sections.js'
import type { Section } from '../shared/sections.js'
import { keepBenchmark, readKeptBenchmark, toChangeLines } from './benchmarkChanges.js'
import type { KeptBenchmark, QuestionResult } from './benchmarkChanges.js'
import { DEFAULT_LIMIT } from './findSections.js'
import type { SectionHit } from './findSections.js'
import { findMeaningfulWords } from './matchQuery.js'
import { isBestPrinted, toBestText } from './resultText.js'
import { NO_LIMIT, searchSections } from './searchSections.js'

const NO_MATCH_RANK = 0
const RANK_WIDTH = 5
const TOKENS_WIDTH = 14

type Question = {
  readonly question: string
  /** The document with the answer. */
  readonly path: string
  /** Text in the headings that lead to the answer. */
  readonly heading: string
  /** Words from the line with the answer, for a long section: a search shows only a part of it. */
  readonly text?: string
}

type Measurement = {
  readonly question: string
  /** Where the answer is expected. */
  readonly path: string
  readonly heading: string
  /** Whether a search shows the lines with the answer. */
  readonly isFound: boolean
  /** The place among everything that matches, from 1. 0 when the expected section doesn't match at all. */
  readonly rank: number
  /** On a miss, the words of the question that the expected section doesn't have, nor their synonyms. */
  readonly missingWords: readonly string[]
  readonly firstHit: string
  readonly searchTokens: number
  readonly wholeTokens: number
}

function isQuestion(value: unknown): value is Question {
  return (
    typeof value === 'object' &&
    value !== null &&
    'question' in value &&
    'path' in value &&
    'heading' in value &&
    [value.question, value.path, value.heading].every((field) => typeof field === 'string') &&
    (!('text' in value) || typeof value.text === 'string')
  )
}

function readQuestions({ root, settings }: Project): readonly Question[] {
  const { questionsFile } = settings

  if (!existsSync(join(root, questionsFile))) {
    throw new Error(
      `${questionsFile} doesn't exist. Create it with a list of { "question", "path", "heading" }.`,
    )
  }

  const questions = readJsonFile(root, questionsFile)

  if (!Array.isArray(questions) || questions.length === 0 || !questions.every(isQuestion)) {
    throw new Error(`${questionsFile} must be a list of { "question", "path", "heading" }.`)
  }

  return questions
}

/** The sections of the document that can have the answer. */
function findExpectedSections(root: string, { path, heading }: Question): readonly Section[] {
  return splitMarkdown(readTextFile(root, path), path).filter(({ trail }) =>
    trail.includes(heading),
  )
}

/** The line with the question's text. Undefined when no line under its heading has it. */
function findAnswerLine(root: string, question: Question, text: string): number | undefined {
  return findExpectedSections(root, question)
    .flatMap(({ body, startLine }) =>
      body.split('\n').map((line, lineIndex) => ({ line, lineNumber: startLine + lineIndex })),
    )
    .find(({ line }) => line.includes(text))?.lineNumber
}

/** Why a question can't be answered any more. Undefined when it can. */
function findQuestionProblem(root: string, question: Question): string | undefined {
  const { path, heading, text } = question

  if (!existsSync(join(root, path))) {
    return `${path} doesn't exist`
  }

  if (findExpectedSections(root, question).length === 0) {
    return `${path} has no section under "${heading}"`
  }

  return text === undefined || findAnswerLine(root, question, text) !== undefined
    ? undefined
    : `${path} has no line with "${text}" under "${heading}"`
}

/**
 * The project's questions. Fails when one can't be answered any more: a document that changed would look
 * like a search that misses.
 */
function readCheckedQuestions(project: Project): readonly Question[] {
  const { root, settings } = project
  const questions = readQuestions(project)

  const problems = questions
    .map((question) => ({ question, problem: findQuestionProblem(root, question) }))
    .filter(({ problem }) => problem !== undefined)
    .map(({ question, problem }) => `- "${question.question}": ${problem ?? ''}`)

  if (problems.length > 0) {
    throw new Error(`${settings.questionsFile} is out of date:\n${problems.join('\n')}`)
  }

  return questions
}

/** Fails, with the reason, when the questions can't be used. */
export function checkQuestionsFile(project: Project): void {
  readCheckedQuestions(project)
}

/** Whether a search shows the section, with as many results as it gives by default. */
function isShown(rank: number): boolean {
  return rank !== NO_MATCH_RANK && rank <= DEFAULT_LIMIT
}

function findAllSections(
  project: Project,
  question: string,
  ranking?: MeaningRanking,
): readonly SectionHit[] {
  return searchSections(project, { question, limit: NO_LIMIT, pathPrefix: '', ranking })
}

function measureQuestion(
  project: Project,
  expected: Question,
  ranking: MeaningRanking | undefined,
): Measurement {
  const { question, path, heading, text } = expected

  const answerLine = text === undefined ? undefined : findAnswerLine(project.root, expected, text)

  const isAnswerWithin = (startLine: number, endLine: number) =>
    answerLine === undefined || (startLine <= answerLine && endLine >= answerLine)

  const isExpected = (hit: SectionHit) =>
    hit.path === path &&
    hit.trail.includes(heading) &&
    isAnswerWithin(hit.sectionStartLine, hit.sectionEndLine)

  const allHits = findAllSections(project, question, ranking)
  const rank = allHits.findIndex((hit) => isExpected(hit)) + 1
  const expectedHit = allHits[rank - 1]

  const isFound =
    isShown(rank) &&
    expectedHit !== undefined &&
    isAnswerWithin(expectedHit.startLine, expectedHit.endLine)

  // Searched one by one, so that endings and synonyms count as they do in the search.
  const missingWords = isFound
    ? []
    : findMeaningfulWords(question).filter(
        (word) => !findAllSections(project, word).some((hit) => isExpected(hit)),
      )

  // An agent only sees these. The rest say why a question misses.
  const hits = allHits.slice(0, DEFAULT_LIMIT)
  const wholeFile = readTextFile(project.root, path)
  const searchOutput = toBestText(hits)

  // The search has already printed the best one.
  const readBodies = hits
    .slice(isBestPrinted(hits) ? 1 : 0, rank)
    .map((hit) => hit.body)
    .join('\n')

  const readText = isFound ? readBodies : wholeFile

  return {
    question,
    path,
    heading,
    isFound,
    rank,
    missingWords,
    firstHit: hits[0] === undefined ? 'nothing' : `${hits[0].path}  ${hits[0].trail}`.trimEnd(),
    searchTokens: estimateTokens(searchOutput) + estimateTokens(readText),
    wholeTokens: estimateTokens(wholeFile),
  }
}

function toSavedPercent(searchTokens: number, wholeTokens: number): number {
  return Math.round((1 - searchTokens / wholeTokens) * 100)
}

/** The value in the middle, which one very large document can't move. */
function toMedian(values: readonly number[]): number {
  const sortedValues = values.toSorted((first, second) => first - second)
  const middle = (sortedValues.length - 1) / 2
  const lowerValue = sortedValues[Math.floor(middle)] ?? 0
  const upperValue = sortedValues[Math.ceil(middle)] ?? 0

  return Math.round((lowerValue + upperValue) / 2)
}

/** On a miss, also what came first: it can be a better answer than the one the question expects. */
function toMeasurementText(measurement: Measurement): string {
  const { question, isFound, rank, missingWords, firstHit, searchTokens, wholeTokens } = measurement
  const rankText = isFound ? `#${rank}` : 'miss'
  const tokensText = `${searchTokens} vs ${wholeTokens}`
  const line = `${rankText.padEnd(RANK_WIDTH)} ${tokensText.padEnd(TOKENS_WIDTH)} ${question}`

  if (isFound) {
    return line
  }

  const lowRankText = isShown(rank)
    ? `other lines of the right section: #${rank}`
    : `ranked too low: #${rank}`

  return [
    line,
    rank === NO_MATCH_RANK ? 'no match' : lowRankText,
    ...(missingWords.length > 0 ? [`not in the section: ${missingWords.join(', ')}`] : []),
    `came first: ${firstHit}`,
  ].join(`\n${' '.repeat(RANK_WIDTH)} `)
}

/** How many misses have each cause. Nothing when every question was found. */
function toMissesLine(results: readonly Measurement[]): readonly string[] {
  const missedRanks = results.filter(({ isFound }) => !isFound).map(({ rank }) => rank)
  const noMatchCount = missedRanks.filter((rank) => rank === NO_MATCH_RANK).length
  const otherLinesCount = missedRanks.filter((rank) => isShown(rank)).length
  const lowCount = missedRanks.length - noMatchCount - otherLinesCount
  const otherLinesText = otherLinesCount > 0 ? `, ${otherLinesCount} at other lines` : ''

  return missedRanks.length === 0
    ? []
    : [`Missed: ${lowCount} ranked too low, ${noMatchCount} without a match${otherLinesText}`]
}

function toQuestionResult(measurement: Measurement): QuestionResult {
  const { question, path, heading, isFound, rank, firstHit, searchTokens } = measurement

  return { question, path, heading, place: isFound ? rank : NO_MATCH_RANK, firstHit, searchTokens }
}

/**
 * What moved since the kept run. This one takes its place, unless the earlier one has to stay for more
 * comparisons.
 */
function compareWithKept(
  root: string,
  benchmark: KeptBenchmark,
  isKeepingEarlier: boolean,
): readonly string[] {
  const keptBenchmark = readKeptBenchmark(root)

  if (keptBenchmark === undefined || !isKeepingEarlier) {
    try {
      keepBenchmark(root, benchmark)
    } catch {
      // Such as a folder that can't be written to. The result is still shown.
    }
  }

  return keptBenchmark === undefined ? [] : ['', ...toChangeLines(keptBenchmark, benchmark)]
}

/** Two computers give other results when only one has the add-on. Nothing without it. */
function toSearchKindLines(
  ranking: MeaningRanking | undefined,
  problem: string | undefined,
): readonly string[] {
  if (ranking !== undefined) {
    return ['Searched by words and by meaning.', '']
  }

  return problem === undefined ? [] : [`Searched only by words. ${problem}`, '']
}

/**
 * Runs every question against an index that is already up to date.
 *
 * @param isKeepingEarlier compares with the earlier run without replacing it
 */
export function runBenchmark(
  project: Project,
  isKeepingEarlier: boolean,
  startCommand: StartCommand,
): string {
  const questions = readCheckedQuestions(project)

  const { ranking, problem } = openMeaningRanking(
    project,
    questions.map(({ question }) => question),
    startCommand,
  )

  const results = questions.map((question) => measureQuestion(project, question, ranking))

  const changeLines = compareWithKept(
    project.root,
    {
      date: toDateText(new Date()),
      isByMeaning: ranking !== undefined,
      results: results.map((result) => toQuestionResult(result)),
    },
    isKeepingEarlier,
  )

  const searchTokens = results.reduce((total, result) => total + result.searchTokens, 0)
  const wholeTokens = results.reduce((total, result) => total + result.wholeTokens, 0)
  const savedPercent = toSavedPercent(searchTokens, wholeTokens)

  const medianPercent = toMedian(
    results.map((result) => toSavedPercent(result.searchTokens, result.wholeTokens)),
  )

  const foundResults = results.filter(({ isFound }) => isFound)
  const firstCount = foundResults.filter(({ rank }) => rank === 1).length
  const foundCount = foundResults.length

  return [
    ...toSearchKindLines(ranking, problem),
    'rank  search vs whole question',
    ...results.map((result) => toMeasurementText(result)),
    '',
    `Found first: ${firstCount}/${results.length}`,
    `Found in the top ${DEFAULT_LIMIT}: ${foundCount}/${results.length}`,
    ...toMissesLine(results),
    `Tokens with search: ${searchTokens}, reading the files whole: ${wholeTokens} (saved ${savedPercent}%)`,
    `Saved on the question in the middle: ${medianPercent}%. A large document weighs more in the total.`,
    ...changeLines,
    '',
  ].join('\n')
}
