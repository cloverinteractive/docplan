// The text of `docplan doctor`: whether docplan works in a project, and what would help there. It changes
// nothing but the index.

import { findDocuments, findSections } from '../search/findSections.js'
import { updateIndex } from '../search/sectionIndex.js'
import { toCommandPrefix } from '../shared/commandPrefix.js'
import type { Project } from '../shared/project.js'
import {
  suggestKeywords,
  suggestQuestionFixes,
  suggestQuestions,
  suggestShorterSections,
  suggestSummaries,
} from './documentSuggestions.js'
import { suggestPlansToDocuments } from './planSuggestions.js'
import {
  suggestCheck,
  suggestHooks,
  suggestIndexing,
  suggestInstall,
  suggestInstructions,
  suggestNewInstructions,
  suggestSearchInRules,
} from './setupSuggestions.js'
import { toCountText } from './suggestion.js'
import type { Suggestion } from './suggestion.js'
import { suggestFromUsage } from './usageSuggestions.js'

// More than this, and none gets done.
const SHOWN_SUGGESTIONS = 5

/** The most useful first. */
function findSuggestions(project: Project): readonly Suggestion[] {
  return [
    ...suggestInstall(project),
    ...suggestInstructions(project),
    ...suggestNewInstructions(project),
    ...suggestSearchInRules(project),
    ...suggestPlansToDocuments(project),
    ...suggestKeywords(project),
    ...suggestHooks(project),
    ...suggestFromUsage(project),
    ...suggestIndexing(project),
    ...suggestCheck(project),
    ...suggestQuestionFixes(project),
    ...suggestSummaries(project),
    ...suggestQuestions(project),
    // Last: splitting sections by hand didn't make the search better in our tests.
    ...suggestShorterSections(project),
  ]
}

function toSuggestionText(suggestion: Suggestion, suggestionIndex: number): string {
  const { found, reason, action } = suggestion

  return `${suggestionIndex + 1}. ${found}\n   Why: ${reason}\n   Do: ${action}\n`
}

/** Fails, with the reason, only when docplan can't work in the project. */
export function toDoctorReport(project: Project, isShowingAll: boolean): string {
  updateIndex(project)
  // Fails when this Node has no full-text search, even with an index from another one.
  findSections(project, { matchQuery: '"docplan"', limit: 1, pathPrefix: '' })

  const documentCount = findDocuments(project, '').length
  const worksText = `docplan works here, with ${toCountText(documentCount, 'document')} in the index.\n`
  const suggestions = findSuggestions(project)

  if (suggestions.length === 0) {
    return `${worksText}Nothing to suggest.\n`
  }

  const shownSuggestions = isShowingAll ? suggestions : suggestions.slice(0, SHOWN_SUGGESTIONS)
  const otherCount = suggestions.length - shownSuggestions.length

  return [
    worksText,
    ...shownSuggestions.map((suggestion, index) => toSuggestionText(suggestion, index)),
    ...(otherCount > 0
      ? [
          `And ${toCountText(otherCount, 'more suggestion')}. To see all: ${toCommandPrefix(project.root)} doctor --all\n`,
        ]
      : []),
  ].join('\n')
}
