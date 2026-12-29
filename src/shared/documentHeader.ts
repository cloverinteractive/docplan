// What a document's header must say. Every document records the agent and model that wrote it; a plan
// also names its status, its branch and the model suggested for running it.

import type { Settings } from './project.js'
import { readHeader } from './sections.js'
import { PLAN_TEMPLATE_FILE, toDoneFolder } from './sources.js'

export const PLAN_STATUSES = ['draft', 'ready', 'in-progress', 'built']

export const PR_SUFFIX = '.pr.md'

// Any of them tells when a plan's work is merged, so a plan that must have a branch can have another.
const MERGE_FIELDS = ['branch', 'task', 'pr']

// The roadmap and the template sit next to the plans, but aren't plans.
const OTHER_FILES = ['README.md', PLAN_TEMPLATE_FILE]

// Claude Code adds the size of the context window to some model ids: claude-opus-4-6[1m].
const MODEL_VARIANT_PATTERN = /\[[^\]]*\]$/

type HeaderSettings = Pick<
  Settings,
  'plansFolder' | 'documentFields' | 'planFields' | 'withoutHeader'
>

/** A pull request's description, which sits next to its plan and is pasted on GitHub as it is. */
function isPrDescription(plansFolder: string, path: string): boolean {
  return path.startsWith(`${plansFolder}/`) && path.endsWith(PR_SUFFIX)
}

/** Whether a document is a plan, archived or not. */
export function isPlanDocument(plansFolder: string, path: string): boolean {
  return (
    path.startsWith(`${plansFolder}/`) &&
    !isPrDescription(plansFolder, path) &&
    !OTHER_FILES.some((fileName) => path === `${plansFolder}/${fileName}`)
  )
}

/** Whether a document is a plan that isn't archived. */
export function isOpenPlan(plansFolder: string, path: string): boolean {
  return isPlanDocument(plansFolder, path) && !path.startsWith(`${toDoneFolder(plansFolder)}/`)
}

/** What is wrong with a document's header, one message per problem. */
export function findHeaderProblems(
  settings: HeaderSettings,
  path: string,
  text: string,
): readonly string[] {
  const { plansFolder, documentFields, planFields, withoutHeader } = settings

  if (withoutHeader.includes(path) || isPrDescription(plansFolder, path)) {
    return []
  }

  const isPlan = isOpenPlan(plansFolder, path)
  const header = readHeader(text)
  const requiredFields = isPlan ? [...documentFields, ...planFields] : documentFields
  const hasMergeField = MERGE_FIELDS.some((field) => header[field])

  const missingFields = requiredFields.filter((field) =>
    field === 'branch' ? !hasMergeField : !header[field],
  )

  const { status } = header
  const hasUnknownStatus = isPlan && Boolean(status) && !PLAN_STATUSES.includes(status ?? '')

  return [
    ...missingFields.map((field) =>
      field === 'branch' ? 'missing "branch" (or "task", or "pr")' : `missing "${field}"`,
    ),
    ...(hasUnknownStatus
      ? [`status "${status ?? ''}" is not one of ${PLAN_STATUSES.join(', ')}`]
      : []),
  ]
}

/** What is wrong with the model a header names, given the one that just wrote the document. */
export function findModelProblems(text: string, writingModel: string): readonly string[] {
  const { model } = readHeader(text)
  const expectedModel = writingModel.replace(MODEL_VARIANT_PATTERN, '')

  // A missing model is already reported with the other fields.
  if (!model || model.replace(MODEL_VARIANT_PATTERN, '') === expectedModel) {
    return []
  }

  return [`model is "${model}", but this session runs "${expectedModel}"`]
}
