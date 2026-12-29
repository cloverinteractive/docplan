// Turns the recorded searches and reads into the numbers of `docplan usage`.

import { hasCommonWord } from '../search/matchQuery.js'
import type { RecordedRead, RecordedSearch, RecordedUsage } from './readUsage.js'

const DAY_LENGTH = '2026-01-05'.length

export type UsageTotals = {
  readonly searchCount: number
  readonly readCount: number
  readonly partialReadCount: number
  /** What the searches printed: what docplan itself costs. */
  readonly searchTokens: number
  readonly readTokens: number
  /** How many different documents were read, counted once in each session. */
  readonly documentCount: number
  /** Those documents read whole. 0 when no read is known. */
  readonly wholeTokens: number
}

/** What an agent did with the sections that a search found. */
export type SearchOutcome =
  | 'printed-in-full'
  | 'read-at-lines'
  | 'read-whole'
  | 'read-elsewhere'
  | 'nothing-read'
  | 'not-known'

export type FollowedSearch = {
  readonly search: RecordedSearch
  readonly outcome: SearchOutcome
  /** The document that was read, or the best one found. Empty when nothing was found. */
  readonly path: string
}

export type MissedSearch = {
  readonly question: string
  /** The words that did find it. */
  readonly nextQuestion: string
  readonly nextPath: string
}

export function groupBy<Item>(
  items: readonly Item[],
  toKey: (item: Item) => string,
): ReadonlyMap<string, readonly Item[]> {
  const groups = new Map<string, Item[]>()

  for (const item of items) {
    const key = toKey(item)
    const group = groups.get(key)

    if (group === undefined) {
      groups.set(key, [item])
    } else {
      group.push(item)
    }
  }

  return groups
}

/** An agent that doesn't name its session gets one for each day. */
export function toSessionKey({ session, time }: RecordedSearch | RecordedRead): string {
  return session === '' ? time.slice(0, DAY_LENGTH) : session
}

function toSum(numbers: Iterable<number>): number {
  return [...numbers].reduce((total, number) => total + number, 0)
}

/** @param usage without the reads of rule files and plans, which say nothing about the search */
export function toTotals({ searches, reads }: RecordedUsage): UsageTotals {
  // Printing sections in full is a way to read them. Only the best one counts as a document that would
  // have been opened: counting all of them would make the search look better than it is.
  const fullHits = searches
    .filter(({ isFull }) => isFull)
    .flatMap((search) =>
      search.hits.slice(0, 1).map(({ path, wholeTokens }) => ({
        document: `${toSessionKey(search)} ${path}`,
        wholeTokens,
      })),
    )

  const openedDocuments = reads.map((read) => ({
    document: `${toSessionKey(read)} ${read.path}`,
    wholeTokens: read.wholeTokens,
  }))

  // Each document once: whoever reads it whole has it for the rest of the session.
  const wholeTokensByDocument = new Map(
    [...fullHits, ...openedDocuments].map(({ document, wholeTokens }) => [document, wholeTokens]),
  )

  return {
    searchCount: searches.length,
    readCount: reads.length,
    partialReadCount: reads.filter(({ isWhole }) => !isWhole).length,
    searchTokens: toSum(searches.map(({ outputTokens }) => outputTokens)),
    readTokens: toSum(reads.map(({ readTokens }) => readTokens)),
    documentCount: wholeTokensByDocument.size,
    wholeTokens: toSum(wholeTokensByDocument.values()),
  }
}

/** How many reads opened a document that the same session had opened already. */
export function countRepeatReads(reads: readonly RecordedRead[]): number {
  const documents = new Set(reads.map((read) => `${toSessionKey(read)} ${read.path}`))

  return reads.length - documents.size
}

function hasFoundPath(search: RecordedSearch, read: RecordedRead): boolean {
  return search.hits.some(({ path }) => path === read.path)
}

function hasFoundLines(search: RecordedSearch, read: RecordedRead): boolean {
  return search.hits.some(
    ({ path, startLine, endLine }) =>
      path === read.path && startLine <= read.endLine && endLine >= read.startLine,
  )
}

/**
 * The search that led to a read: the last one before it that found the document, since agents often send
 * several searches at once. When none did, the last one.
 */
function findSearchBefore(
  read: RecordedRead,
  searches: readonly RecordedSearch[],
): RecordedSearch | undefined {
  const earlierSearches = searches.filter(({ time }) => time <= read.time)

  return earlierSearches.findLast((search) => hasFoundPath(search, read)) ?? earlierSearches.at(-1)
}

function toOutcome(
  search: RecordedSearch,
  itsReads: readonly RecordedRead[],
  isRecordingReads: boolean,
): SearchOutcome {
  if (search.isFull && search.hits.length > 0) {
    return 'printed-in-full'
  }

  if (itsReads.some((read) => !read.isWhole && hasFoundLines(search, read))) {
    return 'read-at-lines'
  }

  if (itsReads.some((read) => read.isWhole && hasFoundPath(search, read))) {
    return 'read-whole'
  }

  if (itsReads.length > 0) {
    return 'read-elsewhere'
  }

  // A session without a single read may belong to an agent that can't record them.
  return isRecordingReads ? 'nothing-read' : 'not-known'
}

/** Each search with what followed it, in the order they happened, session by session. */
export function followSearches({ searches, reads }: RecordedUsage): readonly FollowedSearch[] {
  const readsBySession = groupBy(reads, toSessionKey)

  return [...groupBy(searches, toSessionKey)].flatMap(([sessionKey, sessionSearches]) => {
    const sessionReads = readsBySession.get(sessionKey) ?? []

    const readsWithSearch = sessionReads.map((read) => ({
      read,
      search: findSearchBefore(read, sessionSearches),
    }))

    return sessionSearches.map((search) => {
      const itsReads = readsWithSearch
        .filter((readWithSearch) => readWithSearch.search === search)
        .map(({ read }) => read)

      const foundRead = itsReads.find((read) => hasFoundPath(search, read))

      return {
        search,
        outcome: toOutcome(search, itsReads, sessionReads.length > 0),
        path: foundRead?.path ?? search.hits[0]?.path ?? '',
      }
    })
  })
}

/**
 * Searches that led nowhere, when the next one in the session had other words and did find it. They share
 * a word or a synonym: agents ask about several things in a row, and those say nothing about each other.
 */
export function findMissedSearches(
  followedSearches: readonly FollowedSearch[],
  synonymGroups: readonly (readonly string[])[],
): readonly MissedSearch[] {
  return followedSearches.flatMap(({ search, outcome }, searchIndex) => {
    const next = followedSearches[searchIndex + 1]
    const isMiss = outcome === 'nothing-read' || search.hits.length === 0

    const isNextFound =
      next !== undefined &&
      toSessionKey(next.search) === toSessionKey(search) &&
      next.search.question !== search.question &&
      hasCommonWord(next.search.question, search.question, synonymGroups) &&
      ['printed-in-full', 'read-at-lines', 'read-whole'].includes(next.outcome)

    return isMiss && isNextFound
      ? [
          {
            question: search.question,
            nextQuestion: next.search.question,
            nextPath: next.path,
          },
        ]
      : []
  })
}
