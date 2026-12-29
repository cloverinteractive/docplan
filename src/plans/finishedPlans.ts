// Finished plans whose knowledge isn't in a document yet. Archived plans aren't searched, and often stay on
// one computer, so what they settled is lost for everyone else until it is written down.
//
// docplan can't tell what is still true: that takes reading the plan and the code. It finds the plans, and
// gives an agent the steps.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'
import { findSections } from '../search/findSections.js'
import { toMatchQuery } from '../search/matchQuery.js'
import { toCommandPrefix } from '../shared/commandPrefix.js'
import { toDateText } from '../shared/dateText.js'
import { isPlanDocument, PR_SUFFIX } from '../shared/documentHeader.js'
import { estimateTokens } from '../shared/estimateTokens.js'
import type { Project } from '../shared/project.js'
import { findBodyStart, readHeader } from '../shared/sections.js'
import { isPlanFile, isRuleFile, MARKDOWN_EXTENSION, toDoneFolder } from '../shared/sources.js'
import { BUILT_STATUS, isSamePlan, toList } from './plans.js'

/** Few at a time: each one is read whole and compared with the code. */
export const DEFAULT_PLAN_COUNT = 3

// For a plan with nothing worth keeping.
const NO_DOCUMENTS = 'none'

const SUGGESTED_DOCUMENTS = 2
const TITLE_PATTERN = /^#\s+(.+?)\s*$/m

type FinishedPlan = {
  readonly path: string
  readonly name: string
  readonly title: string
  readonly tokens: number
  /** The day it was last updated, as 2026-01-05. */
  readonly date: string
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

/** The archived plans and the built ones that no document covers. The oldest first: later ones win. */
export function findPlansWithoutDocuments(project: Project): readonly FinishedPlan[] {
  const { root, settings } = project
  const { plansFolder } = settings
  const doneFolder = toDoneFolder(plansFolder)

  return [...readPlanPaths(project, doneFolder), ...readPlanPaths(project, plansFolder)]
    .filter((path) => isPlanDocument(plansFolder, path))
    .map((path) => {
      const text = readFileSync(join(root, path), 'utf8')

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
      }
    })
    .toSorted(
      (first, second) =>
        first.date.localeCompare(second.date) ||
        first.name.localeCompare(second.name, 'en', { numeric: true }),
    )
}

/** The documents that already say the most about a plan's subject. */
function findRelatedDocuments(project: Project, title: string): readonly string[] {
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

function toPlanText(project: Project, plan: FinishedPlan): string {
  const relatedPaths = findRelatedDocuments(project, plan.title)
  const tokensText = plan.tokens.toLocaleString('en-US')

  return [
    `- ${plan.path}  (${plan.date}, ${tokensText} tokens)`,
    `  ${plan.title}`,
    ...(relatedPaths.length > 0 ? [`  May belong in: ${relatedPaths.join(', ')}`] : []),
  ].join('\n')
}

/** Where documents go: the indexed folders, without the ones for rules. */
function toFoldersText({ settings }: Project): string {
  const ruleFolders = settings.rules.map(({ folder }) => folder)
  const folders = settings.folders.filter((folder) => !ruleFolders.includes(folder))

  return folders.length === 0 ? 'docs/' : folders.map((folder) => `${folder}/`).join(' or ')
}

function toSteps(project: Project): string {
  const prefix = toCommandPrefix(project.root)
  const { documentFields } = project.settings

  const headerText =
    documentFields.length === 0
      ? 'Give it a "summary" and "keywords" in its header.'
      : `Its header needs ${documentFields.join(', ')}, and "keywords".`

  return `For each plan, in this order:

1. Read it whole. Keep what someone will need later: how the feature works, its rules and limits, and why it is
   this way. Leave out phases, tasks, checks, dates and ideas that weren't built.
2. Compare each fact with the code. The code wins: plans change while they are built, and later plans change them
   again. Leave out what you can't confirm, and tell the user about it.
3. Run ${prefix} search "<names and nouns>" for each subject. When a document covers it, update that one. A fact
   lives in one place.
4. Otherwise write a document in ${toFoldersText(project)}, one for each feature and not for each plan. One topic per
   heading, with the words that people would search for. ${headerText}
5. Add "docs" to the plan's own header, with the paths of those documents and commas between them, or "none" when
   nothing was worth keeping. A plan without a header needs one: "---", that line, and "---" at the top.

Then run ${prefix} check, show the user the documents you wrote, and run ${prefix} plan to-docs again for
the next plans. Don't delete or move the plans.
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

  const countText =
    shownPlans.length < plans.length
      ? `Finished plans that no document covers yet: ${plans.length}. ${planName === '' ? `The ${shownPlans.length === 1 ? 'oldest one' : `${shownPlans.length} oldest`}` : 'The one you asked for'}:`
      : `Finished plans that no document covers yet: ${plans.length}.`

  return [
    countText,
    '',
    ...shownPlans.map((plan) => toPlanText(project, plan)),
    '',
    toSteps(project),
  ].join('\n')
}
