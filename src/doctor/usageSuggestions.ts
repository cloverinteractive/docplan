// What the records of real use say. Only the last weeks count, so what was fixed stops being suggested.

import { toCommandPrefix } from '../shared/commandPrefix.js'
import { toDateText } from '../shared/dateText.js'
import type { Project } from '../shared/project.js'
import { findSources, isPlanFile, isRuleFile } from '../shared/sources.js'
import {
  countRepeatReads,
  findMissedSearches,
  followSearches,
  groupBy,
} from '../usage/measureUsage.js'
import { readUsage } from '../usage/readUsage.js'
import type { RecordedRead, RecordedSearch, RecordedUsage } from '../usage/readUsage.js'
import { LONG_DOCUMENT_TOKENS } from './documentSuggestions.js'
import { toItemsText } from './suggestion.js'
import type { Suggestion } from './suggestion.js'

const RECENT_DAYS = 30
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000

// With less, one odd session decides what is suggested.
const FEWEST_SEARCHES = 10
const FEWEST_TIMES = 3

type PathCount = { readonly path: string; readonly count: number }

/** "docs/a.md (5 times)", the most common first. The ones that happened a few times only are left out. */
function toOftenTexts(pathCounts: readonly PathCount[]): readonly string[] {
  return pathCounts
    .filter(({ count }) => count >= FEWEST_TIMES)
    .toSorted((first, second) => second.count - first.count)
    .map(({ path, count }) => `${path} (${count} times)`)
}

function suggestOtherWords(project: Project, usage: RecordedUsage): readonly Suggestion[] {
  const { length } = findMissedSearches(followSearches(usage), project.settings.synonyms)

  return length < FEWEST_TIMES
    ? []
    : [
        {
          found: `Recent searches that worked only with other words: ${length}.`,
          reason: 'Each one costs a second search, and the next agent will try the same words.',
          action: `Run "${toCommandPrefix(project.root)} usage --missed", and add the first words to the document's "keywords".`,
        },
      ]
}

function suggestFewerFullSearches(searches: readonly RecordedSearch[]): readonly Suggestion[] {
  const toTokens = (someSearches: readonly RecordedSearch[]) =>
    someSearches.reduce((total, { outputTokens }) => total + outputTokens, 0)

  const fullSearches = searches.filter(({ isFull }) => isFull)
  const percent = Math.round((toTokens(fullSearches) / toTokens(searches)) * 100)

  return fullSearches.length < FEWEST_TIMES || percent <= 50
    ? []
    : [
        {
          found: `Searches with --full took ${percent}% of what searches cost recently.`,
          reason: 'They print sections whole, needed or not.',
          action: 'Tell agents to search without --full, and to read only the lines they need.',
        },
      ]
}

function suggestFewerWholeReads(docReads: readonly RecordedRead[]): readonly Suggestion[] {
  const wholeReads = docReads.filter(
    ({ isWhole, wholeTokens }) => isWhole && wholeTokens > LONG_DOCUMENT_TOKENS,
  )

  const paths = toOftenTexts(
    [...groupBy(wholeReads, ({ path }) => path)].map(([path, { length }]) => ({
      path,
      count: length,
    })),
  )

  return paths.length === 0
    ? []
    : [
        {
          found: `Long documents that agents often open whole: ${toItemsText(paths)}.`,
          reason: 'That is what the search is there to avoid.',
          action:
            'See whether your rules send agents to the whole document, and whether its headings say what each section answers.',
        },
      ]
}

function suggestFewerRuleReads(ruleReads: readonly RecordedRead[]): readonly Suggestion[] {
  const paths = toOftenTexts(
    [...groupBy(ruleReads, ({ path }) => path)].map(([path, reads]) => ({
      path,
      count: countRepeatReads(reads),
    })),
  )

  return paths.length === 0
    ? []
    : [
        {
          found: `Rule files read again in the same session: ${toItemsText(paths)}.`,
          reason: 'They are read whole each time, often because a long session was compacted.',
          action:
            'Start a new session for each phase of a plan, and split a rule file when most tasks need only a part of it.',
        },
      ]
}

/** Nothing until there are enough records. */
export function suggestFromUsage(project: Project): readonly Suggestion[] {
  const since = toDateText(new Date(Date.now() - RECENT_DAYS * DAY_MILLISECONDS))
  const { searches, reads } = readUsage(project, since)

  if (searches.length < FEWEST_SEARCHES) {
    return []
  }

  const sources = findSources(project)
  // Nothing can be done about a document that is gone.
  const currentReads = reads.filter(({ path }) => sources.includes(path))

  const docReads = currentReads.filter(
    ({ path }) => !isRuleFile(project, path) && !isPlanFile(project, path),
  )

  return [
    ...suggestOtherWords(project, { searches, reads }),
    ...suggestFewerFullSearches(searches),
    ...suggestFewerWholeReads(docReads),
    ...suggestFewerRuleReads(currentReads.filter(({ path }) => isRuleFile(project, path))),
  ]
}
