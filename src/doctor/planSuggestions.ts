import { findPlansWithoutDocuments } from '../plans/finishedPlans.js'
import { toCommandPrefix } from '../shared/commandPrefix.js'
import type { Project } from '../shared/project.js'
import type { Suggestion } from './suggestion.js'

/** What finished plans know, and no document does. The ones that are probably covered aren't worth the tokens. */
export function suggestPlansToDocuments(project: Project): readonly Suggestion[] {
  const { length } = findPlansWithoutDocuments(project).filter(
    ({ coverage }) => !coverage.isProbablyCovered,
  )

  return length === 0
    ? []
    : [
        {
          found: `Finished plans that may know what no document says: ${length}.`,
          reason:
            "Archived plans aren't searched, and plans that stay out of git are only on your computer.",
          action: `Ask your agent to run "${toCommandPrefix(project.root)} plan to-docs" and follow it.`,
        },
      ]
}
