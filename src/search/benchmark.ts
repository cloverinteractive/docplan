// Measures the search against the project's own questions: does the right section come back, and how many
// tokens does finding it cost compared with reading the file whole?
//
// Tokens are estimated as characters / 4. The model per question:
// - with search: the command's output, plus the bodies of the hits an agent reads in rank order until it
//   reaches the expected section. On a miss, the output and the whole expected file.
// - without search: the expected file read whole. This assumes the agent opens the right file first, so
//   the baseline is never inflated.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { estimateTokens } from '../shared/estimateTokens.js'
import { readJsonFile } from '../shared/project.js'
import type { Project } from '../shared/project.js'
import { splitMarkdown } from '../shared/sections.js'
import { DEFAULT_LIMIT, findSections } from './findSections.js'
import { toMatchQuery } from './matchQuery.js'
import { toHitText } from './resultText.js'

const MISS_RANK = 0
const RANK_WIDTH = 5
const TOKENS_WIDTH = 14

type Question = {
  readonly question: string
  /** The document with the answer. */
  readonly path: string
  /** Text in the headings that lead to the answer. */
  readonly heading: string
}

type Measurement = {
  readonly question: string
  readonly rank: number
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
    [value.question, value.path, value.heading].every((field) => typeof field === 'string')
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

/** Why a question can't be answered any more. Undefined when it can. */
function findQuestionProblem(root: string, { path, heading }: Question): string | undefined {
  if (!existsSync(join(root, path))) {
    return `${path} doesn't exist`
  }

  const sections = splitMarkdown(readFileSync(join(root, path), 'utf8'), path)

  return sections.some(({ trail }) => trail.includes(heading))
    ? undefined
    : `${path} has no section under "${heading}"`
}

/** Without this, a document that changed would look like a search that misses. */
function checkQuestions({ root, settings }: Project, questions: readonly Question[]): void {
  const problems = questions
    .map((question) => ({ question, problem: findQuestionProblem(root, question) }))
    .filter(({ problem }) => problem !== undefined)
    .map(({ question, problem }) => `- "${question.question}": ${problem ?? ''}`)

  if (problems.length > 0) {
    throw new Error(`${settings.questionsFile} is out of date:\n${problems.join('\n')}`)
  }
}

function measureQuestion(project: Project, { question, path, heading }: Question): Measurement {
  const matchQuery = toMatchQuery(question, project.settings.synonyms)
  const hits = findSections(project, { matchQuery, limit: DEFAULT_LIMIT, pathPrefix: '' })
  const rank = hits.findIndex((hit) => hit.path === path && hit.trail.includes(heading)) + 1
  const wholeFile = readFileSync(join(project.root, path), 'utf8')
  const searchOutput = hits.map((hit) => toHitText(hit, false)).join('\n')

  const readBodies = hits
    .slice(0, rank)
    .map((hit) => hit.body)
    .join('\n')

  const readText = rank === MISS_RANK ? wholeFile : readBodies

  return {
    question,
    rank,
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
  const { question, rank, firstHit, searchTokens, wholeTokens } = measurement
  const isMiss = rank === MISS_RANK
  const rankText = isMiss ? 'miss' : `#${rank}`
  const tokensText = `${searchTokens} vs ${wholeTokens}`
  const line = `${rankText.padEnd(RANK_WIDTH)} ${tokensText.padEnd(TOKENS_WIDTH)} ${question}`

  return isMiss ? `${line}\n${' '.repeat(RANK_WIDTH)} came first: ${firstHit}` : line
}

/** Runs every question against an index that is already up to date. */
export function runBenchmark(project: Project): string {
  const questions = readQuestions(project)

  checkQuestions(project, questions)

  const results = questions.map((question) => measureQuestion(project, question))
  const searchTokens = results.reduce((total, result) => total + result.searchTokens, 0)
  const wholeTokens = results.reduce((total, result) => total + result.wholeTokens, 0)
  const savedPercent = toSavedPercent(searchTokens, wholeTokens)

  const medianPercent = toMedian(
    results.map((result) => toSavedPercent(result.searchTokens, result.wholeTokens)),
  )

  const firstCount = results.filter((result) => result.rank === 1).length
  const foundCount = results.filter((result) => result.rank !== MISS_RANK).length

  return [
    'rank  search vs whole question',
    ...results.map((result) => toMeasurementText(result)),
    '',
    `Found first: ${firstCount}/${results.length}`,
    `Found in the top ${DEFAULT_LIMIT}: ${foundCount}/${results.length}`,
    `Tokens with search: ${searchTokens}, reading the files whole: ${wholeTokens} (saved ${savedPercent}%)`,
    `Saved on the question in the middle: ${medianPercent}%. A large document weighs more in the total.`,
    '',
  ].join('\n')
}
