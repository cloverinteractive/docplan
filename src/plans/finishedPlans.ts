// Finished plans whose knowledge isn't in a document yet. Archived plans aren't searched, and often stay on
// one computer, so what they settled is lost for everyone else until it is written down.
//
// docplan can't tell what is still true: that takes reading the plan and the code. It finds the plans, and
// gives an agent the steps.

import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'
import { findSections } from '../search/findSections.js'
import { toMatchQuery } from '../search/matchQuery.js'
import { toCommandPrefix } from '../shared/commandPrefix.js'
import { toDateText } from '../shared/dateText.js'
import { isPlanDocument, PR_SUFFIX } from '../shared/documentHeader.js'
import { estimateTokens } from '../shared/estimateTokens.js'
import type { Project } from '../shared/project.js'
import { readTextFile } from '../shared/readTextFile.js'
import { findBodyStart, readHeader } from '../shared/sections.js'
import { isPlanFile, isRuleFile, MARKDOWN_EXTENSION, toDoneFolder } from '../shared/sources.js'
import { toPlacesText } from './documentPlaces.js'
import { measureCoverage, readDocuments, type PlanCoverage } from './planCoverage.js'
import { BUILT_STATUS, isSamePlan, toList } from './plans.js'

/** Few at a time: each one is compared with the documents and the code. */
export const DEFAULT_PLAN_COUNT = 3

// For a plan with nothing worth keeping.
const NO_DOCUMENTS = 'none'

const SUGGESTED_DOCUMENTS = 2
const SHOWN_NAMES = 6
const TITLE_PATTERN = /^#\s+(.+?)\s*$/m

type FinishedPlan = {
  readonly path: string
  readonly name: string
  readonly title: string
  readonly tokens: number
  /** The day it was last updated, as 2026-01-05. */
  readonly date: string
  readonly coverage: PlanCoverage
}

/**
 * Whether a plan names a document that exists, or says that there is nothing to keep.
 *
 * @param docs the "docs" field of the plan's header
 */
export function hasDocuments(root: string, docs: string | undefined): boolean {
  const names = toList(docs)

  return names.includes(NO_DOCUMENTS) || names.some((name) => existsSync(join(root, name)))
}

function readPlanPaths({ root }: Project, folder: string): readonly string[] {
  return existsSync(join(root, folder))
    ? readdirSync(join(root, folder))
        .filter((name) => name.endsWith(MARKDOWN_EXTENSION) && !name.endsWith(PR_SUFFIX))
        .map((name) => `${folder}/${name}`)
    : []
}

/** The archived plans and the built ones that name no document. The ones with the most to add first. */
export function findPlansWithoutDocuments(project: Project): readonly FinishedPlan[] {
  const documents = readDocuments(project)
  const { root, settings } = project
  const { plansFolder } = settings
  const doneFolder = toDoneFolder(plansFolder)

  return [...readPlanPaths(project, doneFolder), ...readPlanPaths(project, plansFolder)]
    .filter((path) => isPlanDocument(plansFolder, path))
    .map((path) => {
      const text = readTextFile(root, path)

      return { path, text, header: readHeader(text) }
    })
    .filter(
      ({ path, header }) => path.startsWith(`${doneFolder}/`) || header.status === BUILT_STATUS,
    )
    .filter(({ header }) => !hasDocuments(root, header.docs))
    .map(({ path, text, header }) => {
      const name = posix.basename(path, MARKDOWN_EXTENSION)
      const lines = text.split('\n')
      const body = lines.slice(findBodyStart(lines)).join('\n')

      return {
        path,
        name,
        title: header.title ?? TITLE_PATTERN.exec(body)?.[1] ?? name,
        tokens: estimateTokens(text),
        date: header.updated ?? toDateText(statSync(join(root, path)).mtime),
        coverage: measureCoverage(project, { path, text }, documents),
      }
    })
    .toSorted(
      (first, second) =>
        Number(first.coverage.isProbablyCovered) - Number(second.coverage.isProbablyCovered) ||
        second.coverage.missingShare - first.coverage.missingShare ||
        first.date.localeCompare(second.date) ||
        first.name.localeCompare(second.name, 'en', { numeric: true }),
    )
}

/** The documents that already say the most about a plan's subject: by its code names, or else by its title. */
function findRelatedDocuments(
  project: Project,
  { title, coverage }: FinishedPlan,
): readonly string[] {
  if (coverage.relatedPaths.length > 0) {
    return coverage.relatedPaths.slice(0, SUGGESTED_DOCUMENTS)
  }

  const matchQuery = toMatchQuery(title, project.settings.synonyms)

  if (matchQuery === '') {
    return []
  }

  const paths = findSections(project, { matchQuery, limit: 20, pathPrefix: '' })
    .map(({ path }) => path)
    .filter((path) => !isPlanFile(project, path) && !isRuleFile(project, path))
    // A template, such as _template.md.
    .filter((path) => !posix.basename(path).startsWith('_'))

  return [...new Set(paths)].slice(0, SUGGESTED_DOCUMENTS)
}

/** What the documents lack from a plan, and the lines that have it. */
function toCoverageLines({ coverage }: FinishedPlan): readonly string[] {
  const { nameCount, missingNames, isProbablyCovered, sections } = coverage

  if (missingNames.length === 0) {
    return isProbablyCovered
      ? [`  Probably covered: documents have all of its ${nameCount} code names.`]
      : []
  }

  const shownNames = missingNames.slice(0, SHOWN_NAMES).map((name) => `\`${name}\``)
  const restText = missingNames.length > SHOWN_NAMES ? ' and more' : ''
  const introText = isProbablyCovered ? 'Probably covered. ' : ''

  const linesText = sections
    .map(({ startLine, endLine, tokens }) => `${startLine}-${endLine} (${tokens} tokens)`)
    .join(', ')

  return [
    `  ${introText}In no document: ${missingNames.length} of its ${nameCount} code names, such as ${shownNames.join(', ')}${restText}.`,
    `  Most of them are in lines ${linesText}.`,
  ]
}

function toPlanText(project: Project, plan: FinishedPlan): string {
  const relatedPaths = findRelatedDocuments(project, plan)
  const tokensText = plan.tokens.toLocaleString('en-US')

  return [
    `- ${plan.path}  (${plan.date}, ${tokensText} tokens)`,
    `  ${plan.title}`,
    ...toCoverageLines(plan),
    ...(relatedPaths.length > 0 ? [`  May belong in: ${relatedPaths.join(', ')}`] : []),
  ].join('\n')
}

/** How to see whether the new text helps the search, with the project's questions when it has them. */
function toBenchmarkText({ root, settings }: Project): string {
  const prefix = toCommandPrefix(root)

  return existsSync(join(root, settings.questionsFile))
    ? `- Run ${prefix} benchmark before you write anything, and ${prefix} benchmark --keep after each change. It lists the
  questions that moved, and what comes first now. When it says that it got worse, shorten or undo what you wrote.
- Search for each new fact with other words than the text has. It has to come first.
`
    : `- Search for each new fact with other words than the text has. It has to come first.
- Repeat a few searches about other subjects from before. When a new document is in the way, shorten it.
`
}

function toSteps(project: Project): string {
  const prefix = toCommandPrefix(project.root)
  const { documentFields } = project.settings

  const headerText =
    documentFields.length === 0
      ? 'Give it a "summary" and "keywords" in its header.'
      : `Its header needs ${documentFields.join(', ')}, and "keywords".`

  return `For each plan, in this order:

1. Read its introduction and the lines above, and the rest only when they aren't enough. A plan without lines above
   is read whole. Of one that is probably covered, read only those lines.
2. Pick the facts that someone will need and can't see quickly in the code or its comments: rules, limits, how parts
   work together, and why it is this way. Leave out names on their own, phases, tasks, tests, and ideas that weren't
   built. Often few facts are left, or none.
3. Run ${prefix} search "<a question it answers>" for each fact. Drop the ones that a document already says.
4. Compare what is left with the code. The code wins: plans change while they are built, and later plans change them
   again. Leave out what you can't confirm, and tell the user about it.
5. Add each fact to the document that already covers its subject. Rule files are read whole in every session, so they
   only get rules, never how something works. When no document covers it, write a new one, for a feature and not for
   a plan:
${toPlacesText(project)}
   One topic per heading, short. End it with a question that it answers, as people would ask it: one from the plan,
   when the plan has it and the text really answers it. ${headerText}
   Only use "keywords" that no other subject has: a common one, such as "list", hides other documents.
6. Add "docs" to the plan's own header, with the paths of the documents that cover it and commas between them, or
   "none" when nothing was worth keeping. A plan without a header needs one: "---", that line, and "---" at the top.

Every document competes with the others in a search, so check that it helps:
${toBenchmarkText(project)}
Then run ${prefix} check, and show the user what you wrote. Don't delete or move the plans, and ask before you go on
with more of them.
`
}

/**
 * What an agent has to do with the finished plans, a few at a time. The index has to be up to date.
 *
 * @param planName a plan's number or name, or empty for the oldest ones
 */
export function toDocumentingText(project: Project, planName: string, limit: number): string {
  const plans = findPlansWithoutDocuments(project)

  const askedPlans =
    planName === '' ? plans : plans.filter(({ name }) => isSamePlan(planName, name))

  if (askedPlans.length === 0) {
    return planName === ''
      ? 'No finished plan is waiting: each one names its documents, or there are none.\n'
      : `No finished plan "${planName}" is waiting. It may name its documents already, or not be built.\n`
  }

  const shownPlans = askedPlans.slice(0, limit)

  const coveredCount = plans.filter(({ coverage }) => coverage.isProbablyCovered).length

  const shownText =
    planName === ''
      ? ` Here ${shownPlans.length === 1 ? 'is the one' : `are the ${shownPlans.length}`} with the most to add:`
      : ' The one you asked for:'

  return [
    `Finished plans that name no document: ${plans.length}, of which ${coveredCount} are probably covered.${shownPlans.length < plans.length ? shownText : ''}`,
    '',
    ...shownPlans.map((plan) => toPlanText(project, plan)),
    '',
    toSteps(project),
  ].join('\n')
}
