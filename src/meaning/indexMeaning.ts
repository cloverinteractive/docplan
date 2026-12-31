import { availableParallelism } from 'node:os'
import type { Project } from '../shared/project.js'
import { ADD_ON_PACKAGE, embedTexts, findAddOn } from './addOn.js'
import { readPieces } from './pieces.js'
import {
  addVectors,
  createVectorStore,
  readVectorKeys,
  removeVectors,
  toVectorKey,
} from './vectorStore.js'

// Measured on a computer with six cores: with six threads it was a fifth faster than with three, and took
// almost twice the memory.
const MAX_DEFAULT_WORKERS = 3

// What is lost when it stops halfway, for each thread: about 20 seconds of work.
const TEXTS_PER_WORKER = 32

const MILLISECONDS_PER_SECOND = 1000

const MISSING_ADD_ON_TEXT = `Search by meaning needs an add-on with a small model, which takes 44 MB. It runs on this computer.
Install it with "npm install --save-dev ${ADD_ON_PACKAGE}", and run this again.
Without it, docplan searches by words.`

export type MeaningOptions = {
  readonly workers: number
  readonly writeProgress: (text: string) => void
}

/** One core stays free for the person who is waiting. */
export function toDefaultWorkers(): number {
  return Math.max(1, Math.min(MAX_DEFAULT_WORKERS, availableParallelism() - 1))
}

function toProgressText(doneCount: number, totalCount: number, startTime: number): string {
  const secondsForEach = (Date.now() - startTime) / MILLISECONDS_PER_SECOND / doneCount
  const secondsLeft = Math.ceil(secondsForEach * (totalCount - doneCount))

  return `${doneCount} of ${totalCount} texts, about ${secondsLeft} seconds left\n`
}

/**
 * Makes the vectors that are missing, and removes the ones of texts that are gone. Each batch is saved when
 * it is done, so after a stop it goes on from there.
 */
export function indexMeaning(project: Project, options: MeaningOptions): string {
  const { root } = project
  const addOn = findAddOn(root)

  if (addOn === undefined) {
    throw new Error(MISSING_ADD_ON_TEXT)
  }

  createVectorStore(root)

  const knownKeys = readVectorKeys(root)

  const texts = new Set(readPieces(project).map(({ text }) => text))
  const items = [...texts].map((text) => ({ text, key: toVectorKey(addOn.model, text) }))

  const missingItems = items.filter(({ key }) => !knownKeys.has(key))
  const batchSize = options.workers * TEXTS_PER_WORKER
  const startTime = Date.now()

  for (let start = 0; start < missingItems.length; start += batchSize) {
    const batch = missingItems.slice(start, start + batchSize)

    const vectors = embedTexts(addOn, {
      kind: 'document',
      texts: batch.map(({ text }) => text),
      workers: options.workers,
    })

    addVectors(
      root,
      batch.flatMap(({ key }, itemIndex) => {
        const vector = vectors[itemIndex]

        return vector === undefined ? [] : [{ key, vector }]
      }),
    )

    const doneCount = start + batch.length

    if (doneCount < missingItems.length) {
      options.writeProgress(toProgressText(doneCount, missingItems.length, startTime))
    }
  }

  const currentKeys = new Set(items.map(({ key }) => key))
  const oldKeys = [...knownKeys].filter((key) => !currentKeys.has(key))

  removeVectors(root, oldKeys)

  return `Ready to search by meaning: ${items.length} texts, ${missingItems.length} of them new, ${oldKeys.length} old ones removed.\n`
}
