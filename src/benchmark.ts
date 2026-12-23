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
import { DEFAULT_LIMIT, findSections } from './findSections.js'
import { toMatchQuery } from './matchQuery.js'
import { readJsonFile } from './project.js'
import type { Project } from './project.js'
import { toHitText } from './resultText.js'

const CHARACTERS_PER_TOKEN = 4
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

function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARACTERS_PER_TOKEN)
}

function measureQuestion(project: Project, { question, path, heading }: Question): Measurement {
  if (!existsSync(join(project.root, path))) {
    throw new Error(`${project.settings.questionsFile}: ${path} doesn't exist.`)
  }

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
    searchTokens: estimateTokens(searchOutput) + estimateTokens(readText),
    wholeTokens: estimateTokens(wholeFile),
  }
}

function toMeasurementText({ question, rank, searchTokens, wholeTokens }: Measurement): string {
  const rankText = rank === MISS_RANK ? 'miss' : `#${rank}`
  const tokensText = `${searchTokens} vs ${wholeTokens}`

  return `${rankText.padEnd(RANK_WIDTH)} ${tokensText.padEnd(TOKENS_WIDTH)} ${question}`
}

/** Runs every question against an index that is already up to date. */
export function runBenchmark(project: Project): string {
  const results = readQuestions(project).map((question) => measureQuestion(project, question))
  const searchTokens = results.reduce((total, result) => total + result.searchTokens, 0)
  const wholeTokens = results.reduce((total, result) => total + result.wholeTokens, 0)
  const savedPercent = Math.round((1 - searchTokens / wholeTokens) * 100)
  const firstCount = results.filter((result) => result.rank === 1).length
  const foundCount = results.filter((result) => result.rank !== MISS_RANK).length

  return [
    'rank  search vs whole question',
    ...results.map((result) => toMeasurementText(result)),
    '',
    `Found first: ${firstCount}/${results.length}`,
    `Found in the top ${DEFAULT_LIMIT}: ${foundCount}/${results.length}`,
    `Tokens with search: ${searchTokens}, reading the files whole: ${wholeTokens} (saved ${savedPercent}%)`,
    '',
  ].join('\n')
}
