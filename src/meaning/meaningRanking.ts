// Ranks the sections by how close their meaning is to a question's.

import { statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hasCodeName } from '../search/codeNames.js'
import type { SectionHit } from '../search/findSections.js'
import { toCommandPrefix } from '../shared/commandPrefix.js'
import { toErrorText } from '../shared/errorText.js'
import { LOCAL_FOLDER } from '../shared/localFolder.js'
import type { Project } from '../shared/project.js'
import { isPlanFile } from '../shared/sources.js'
import { embedTexts, findAddOn } from './addOn.js'
import type { AddOn } from './addOn.js'
import { toDefaultWorkers } from './indexMeaning.js'
import { readPieces } from './pieces.js'
import type { Piece } from './pieces.js'
import { readVectors, toNumbers, toVectorKey } from './vectorStore.js'

// A few changed sections are done in the background, in about half a minute at most. With more, or before the
// first index, too much is missing to rank by meaning.
const MAX_BACKGROUND_TEXTS = 50

const UPDATE_FILE = 'meaning.update'
const UPDATE_MILLISECONDS = 60_000

// With fewer questions, loading the model in several threads takes longer than it saves.
const MIN_QUESTIONS_FOR_WORKERS = 10

// About as long as the snippets of the search by words.
const SNIPPET_LENGTH = 170

const INDEX_ARGUMENTS = ['index', '--workers', '1']

type ReadyPiece = Piece & { readonly vector: Float32Array }

export type MeaningRanking = {
  /** The sections, closest first. Undefined for a question that is only searched by words. */
  readonly findClosest: (question: string) => readonly SectionHit[] | undefined
  /** Whether a section changed so lately that its meaning isn't known yet. */
  readonly isUnknown: (hit: SectionHit) => boolean
}

export type MeaningResult = {
  /** Undefined when the search uses only words. */
  readonly ranking?: MeaningRanking
  /** Why it does, when the add-on is installed. */
  readonly problem?: string
}

/** Runs docplan with these arguments, without waiting for it. */
export type StartCommand = (commandArguments: readonly string[]) => void

export function toSectionKey(path: string, startLine: number): string {
  return `${path}:${startLine}`
}

/** Both vectors have length 1, so this is the cosine of their angle. */
function toSimilarity(vector: Float32Array, otherVector: Float32Array): number {
  return vector.reduce((sum, value, position) => sum + value * (otherVector[position] ?? 0), 0)
}

function toHit({ section, part }: Piece): SectionHit {
  return {
    path: section.path,
    trail: section.trail,
    startLine: part.startLine,
    endLine: part.endLine,
    sectionStartLine: section.startLine,
    sectionEndLine: section.endLine,
    snippet: part.body.replaceAll(/\s+/g, ' ').slice(0, SNIPPET_LENGTH),
    body: part.body,
  }
}

/** Each section once, by its closest piece. */
function rankPieces(pieces: readonly ReadyPiece[], question: Float32Array): readonly SectionHit[] {
  const rankedHits = pieces
    .map((piece) => ({ piece, similarity: toSimilarity(question, piece.vector) }))
    .toSorted((first, second) => second.similarity - first.similarity)
    .map(({ piece }) => toHit(piece))

  const seenKeys = new Set<string>()

  return rankedHits.filter(({ path, sectionStartLine }) => {
    const key = toSectionKey(path, sectionStartLine)
    const isFirst = !seenKeys.has(key)

    seenKeys.add(key)

    return isFirst
  })
}

/** The vector of each question, by its text. */
function embedQuestions(
  addOn: AddOn,
  questions: readonly string[],
): ReadonlyMap<string, Float32Array> {
  const vectors = embedTexts(addOn, {
    kind: 'question',
    texts: questions,
    workers: questions.length < MIN_QUESTIONS_FOR_WORKERS ? 1 : toDefaultWorkers(),
  })

  return new Map(
    questions.flatMap((question, position) => {
      const vector = vectors[position]

      return vector === undefined ? [] : [[question, toNumbers(vector)] as const]
    }),
  )
}

/** Whether nobody started an update in the last minute. Several searches in a row need only one. */
function claimUpdate(root: string): boolean {
  const updatePath = join(root, LOCAL_FOLDER, UPDATE_FILE)
  const updateTime = statSync(updatePath, { throwIfNoEntry: false })?.mtimeMs ?? 0

  if (Date.now() - updateTime < UPDATE_MILLISECONDS) {
    return false
  }

  writeFileSync(updatePath, '')

  return true
}

function readRanking(
  project: Project,
  allQuestions: readonly string[],
  startCommand: StartCommand,
): MeaningResult {
  const questions = [...new Set(allQuestions.filter((question) => !hasCodeName(question)))]
  const addOn = questions.length === 0 ? undefined : findAddOn(project.root)

  if (addOn === undefined) {
    return {}
  }

  const vectors = readVectors(project.root)

  const pieces = readPieces(project).map((piece) => ({
    ...piece,
    vector: vectors.get(toVectorKey(addOn.model, piece.text)),
  }))

  const readyPieces = pieces.filter((piece): piece is ReadyPiece => piece.vector !== undefined)
  const missingCount = pieces.length - readyPieces.length

  if (readyPieces.length === 0 || missingCount > MAX_BACKGROUND_TEXTS) {
    return {
      problem: `Texts that aren't ready for the search by meaning: ${missingCount}. Run "${toCommandPrefix(project.root)} index".`,
    }
  }

  if (missingCount > 0 && claimUpdate(project.root)) {
    startCommand(INDEX_ARGUMENTS)
  }

  const questionVectors = embedQuestions(addOn, questions)

  const readyKeys = new Set(
    readyPieces.map(({ section }) => toSectionKey(section.path, section.startLine)),
  )

  return {
    ranking: {
      findClosest: (question) => {
        const vector = questionVectors.get(question)

        return vector === undefined ? undefined : rankPieces(readyPieces, vector)
      },
      isUnknown: ({ path, sectionStartLine }) =>
        !readyKeys.has(toSectionKey(path, sectionStartLine)),
    },
  }
}

/**
 * Gets the ranking ready for these questions, all at once: loading the model takes most of the time. It never
 * fails, since a search by words still answers.
 */
export function openMeaningRanking(
  project: Project,
  questions: readonly string[],
  startCommand: StartCommand,
): MeaningResult {
  try {
    return readRanking(project, questions, startCommand)
  } catch (error) {
    return { problem: toErrorText(error) }
  }
}

/**
 * Only the closest section of all the open plans. What is planned sounds like what is built, and the documents
 * come first. The others can still be found by their words.
 */
export function withoutRepeatedPlans(
  project: Project,
  hits: readonly SectionHit[],
): readonly SectionHit[] {
  const firstPlanHit = hits.find(({ path }) => isPlanFile(project, path))

  return hits.filter((hit) => hit === firstPlanHit || !isPlanFile(project, hit.path))
}
