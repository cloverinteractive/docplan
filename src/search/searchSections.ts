// The search that people and agents use: by words, and also by meaning when the add-on is installed.

import { toSectionKey, withoutRepeatedPlans } from '../meaning/meaningRanking.js'
import type { MeaningRanking } from '../meaning/meaningRanking.js'
import type { Project } from '../shared/project.js'
import { findSections } from './findSections.js'
import type { SectionHit } from './findSections.js'
import { toMatchQuery } from './matchQuery.js'

// SQLite reads a negative limit as no limit.
export const NO_LIMIT = -1

// Both measured with 288 questions about a web app and a website. With more weight, meaning lost sections that
// the words had found. A small offset makes the first places count much more than the next ones.
const MEANING_WEIGHT = 0.5
const RANK_OFFSET = 20

export type SearchRequest = {
  readonly question: string
  readonly limit: number
  /** Only documents whose path starts with this. Empty for all. */
  readonly pathPrefix: string
  /** Undefined to search only by words. */
  readonly ranking: MeaningRanking | undefined
}

/** What a place among the results is worth, counted from 0. */
function toPlaceScore(place: number): number {
  return 1 / (RANK_OFFSET + place + 1)
}

/**
 * Adds both rankings. Their scores can't be compared, so only the places count. The words choose the lines of
 * a long section when they match, and meaning when they don't.
 */
function mixHits(
  wordHits: readonly SectionHit[],
  meaningHits: readonly SectionHit[],
  isUnknown: (hit: SectionHit) => boolean,
): readonly SectionHit[] {
  const scoredHits = new Map<string, { readonly hit: SectionHit; readonly score: number }>()

  const addScore = (hit: SectionHit, score: number) => {
    const key = toSectionKey(hit.path, hit.sectionStartLine)
    const earlier = scoredHits.get(key)

    scoredHits.set(key, { hit: earlier?.hit ?? hit, score: (earlier?.score ?? 0) + score })
  }

  for (const [place, hit] of wordHits.entries()) {
    // A section that has just changed isn't ranked lower for it: its meaning counts as much as its words.
    const weight = isUnknown(hit) ? 1 + MEANING_WEIGHT : 1

    addScore(hit, weight * toPlaceScore(place))
  }

  for (const [place, hit] of meaningHits.entries()) {
    addScore(hit, MEANING_WEIGHT * toPlaceScore(place))
  }

  return [...scoredHits.values()]
    .toSorted((first, second) => second.score - first.score)
    .map(({ hit }) => hit)
}

/** Searches an index that is already up to date. */
export function searchSections(project: Project, request: SearchRequest): readonly SectionHit[] {
  const { question, limit, pathPrefix, ranking } = request
  const matchQuery = toMatchQuery(question, project.settings.synonyms)
  const closestHits = ranking?.findClosest(question)

  if (ranking === undefined || closestHits === undefined) {
    return findSections(project, { matchQuery, limit, pathPrefix })
  }

  const hitsInPath = closestHits.filter(({ path }) => path.startsWith(pathPrefix))
  const isSearchingPlans = pathPrefix.startsWith(project.settings.plansFolder)

  const hits = mixHits(
    findSections(project, { matchQuery, limit: NO_LIMIT, pathPrefix }),
    isSearchingPlans ? hitsInPath : withoutRepeatedPlans(project, hitsInPath),
    ranking.isUnknown,
  )

  return limit === NO_LIMIT ? hits : hits.slice(0, limit)
}
