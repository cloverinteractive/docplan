// Reads the plans of a project from their headers.

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { isOpenPlan } from '../shared/documentHeader.js'
import type { Project } from '../shared/project.js'
import { readTextFile } from '../shared/readTextFile.js'
import { readHeader } from '../shared/sections.js'
import { MARKDOWN_EXTENSION, toDoneFolder } from '../shared/sources.js'

/** The status of a plan whose work is done. */
export const BUILT_STATUS = 'built'

const NUMBER_PATTERN = /^(\d+)-/
const WHOLE_NUMBER_PATTERN = /^\d+$/
const LIST_BRACKETS_PATTERN = /^\[(.*)\]$/
const ITEM_QUOTES_PATTERN = /^(['"])(.*)\1$/

export type Plan = {
  /** The file's name without its extension: 03-contact-form. */
  readonly name: string
  readonly status: string
  readonly branch: string
  /** The number of its pull request, without "#". */
  readonly pullRequest: string
  /** Ids in another tool, such as ABC-123. */
  readonly tasks: readonly string[]
  /** The plans that come first, by number or by name. */
  readonly dependencies: readonly string[]
  /** The documents that say what the plan settled, or "none". */
  readonly docs: string
}

/** The items of a header field: "03, 05", or as YAML writes a list, "[03, '05']". */
export function toList(value: string | undefined): readonly string[] {
  return (value ?? '')
    .replace(LIST_BRACKETS_PATTERN, '$1')
    .split(',')
    .map((item) => item.trim().replace(ITEM_QUOTES_PATTERN, '$2'))
    .filter((item) => item.length > 0)
}

function toPlanName(fileName: string): string {
  return fileName.slice(0, -MARKDOWN_EXTENSION.length)
}

function readFileNames(folder: string): readonly string[] {
  if (!existsSync(folder)) {
    return []
  }

  return readdirSync(folder)
    .filter((fileName) => fileName.endsWith(MARKDOWN_EXTENSION))
    .toSorted((first, second) => first.localeCompare(second, 'en', { numeric: true }))
}

/** The plans that aren't archived, in the order of their numbers. */
export function readOpenPlans({ root, settings }: Project): readonly Plan[] {
  const { plansFolder } = settings

  return readFileNames(join(root, plansFolder))
    .filter((fileName) => isOpenPlan(plansFolder, `${plansFolder}/${fileName}`))
    .map((fileName) => {
      const header = readHeader(readTextFile(root, `${plansFolder}/${fileName}`))

      return {
        name: toPlanName(fileName),
        status: header.status ?? '',
        branch: header.branch ?? '',
        pullRequest: (header.pr ?? '').replace('#', ''),
        tasks: toList(header.task),
        dependencies: toList(header.depends_on),
        docs: header.docs ?? '',
      }
    })
}

export function readDonePlanNames({ root, settings }: Project): readonly string[] {
  return readFileNames(join(root, toDoneFolder(settings.plansFolder))).map((fileName) =>
    toPlanName(fileName),
  )
}

export function readPlanNumber(planName: string): number | undefined {
  const planNumber = NUMBER_PATTERN.exec(planName)?.[1]

  return planNumber === undefined ? undefined : Number(planNumber)
}

/** Whether a dependency means this plan: "3", "03", "03-contact-form" or "03-contact-form.md". */
export function isSamePlan(dependency: string, planName: string): boolean {
  return WHOLE_NUMBER_PATTERN.test(dependency)
    ? Number(dependency) === readPlanNumber(planName)
    : dependency === planName || dependency === `${planName}${MARKDOWN_EXTENSION}`
}

/** What a plan waits for: the dependencies that aren't archived yet, and the ones nobody wrote. */
export function findBlockers(
  { dependencies }: Plan,
  openPlanNames: readonly string[],
  donePlanNames: readonly string[],
): readonly string[] {
  return dependencies
    .filter((dependency) => !donePlanNames.some((name) => isSamePlan(dependency, name)))
    .map(
      (dependency) =>
        openPlanNames.find((name) => isSamePlan(dependency, name)) ?? `${dependency} (not found)`,
    )
}

/** One line per open plan: its status, its branch and what it waits for. */
export function toPlanListText(project: Project): string {
  const openPlans = readOpenPlans(project)
  const openPlanNames = openPlans.map((plan) => plan.name)
  const donePlanNames = readDonePlanNames(project)

  if (openPlans.length === 0) {
    return 'No open plans.\n'
  }

  return openPlans
    .map((plan) => {
      const blockers = findBlockers(plan, openPlanNames, donePlanNames)
      const branchText = plan.branch ? `  ${plan.branch}` : ''
      const blockerText = blockers.length > 0 ? `  waits for ${blockers.join(', ')}` : ''

      return `${plan.name}  [${plan.status || 'no status'}]${branchText}${blockerText}\n`
    })
    .join('')
}
