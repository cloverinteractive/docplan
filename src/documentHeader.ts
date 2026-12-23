// What a document's header must say. Every document records the agent and model that wrote it; a plan
// also names its status, its branch and the model suggested for running it.

import type { Settings } from './project.js'
import { readHeader } from './sections.js'
import { toDoneFolder } from './sources.js'

export const PLAN_STATUSES = ['draft', 'ready', 'in-progress', 'built']

const PR_SUFFIX = '.pr.md'
const ROADMAP_FILE = 'README.md'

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

/** Whether a document is an open plan. The roadmap (the folder's README) isn't one. */
export function isOpenPlan(plansFolder: string, path: string): boolean {
  return (
    path.startsWith(`${plansFolder}/`) &&
    !path.startsWith(`${toDoneFolder(plansFolder)}/`) &&
    !isPrDescription(plansFolder, path) &&
    path !== `${plansFolder}/${ROADMAP_FILE}`
  )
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
  const missingFields = requiredFields.filter((field) => !header[field])
  const { status } = header
  const hasUnknownStatus = isPlan && Boolean(status) && !PLAN_STATUSES.includes(status ?? '')

  return [
    ...missingFields.map((field) => `missing "${field}"`),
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
