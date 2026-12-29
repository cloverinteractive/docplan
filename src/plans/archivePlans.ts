// Moves merged plans to the done folder. Git's history says what was merged: a squash merge ends its
// subject with the pull request's number, "(#23)"; a merge commit names the branch; and a team that
// writes task ids in its commits can name one in the plan.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { toCommandPrefix } from '../shared/commandPrefix.js'
import { PR_SUFFIX } from '../shared/documentHeader.js'
import type { Project } from '../shared/project.js'
import { MARKDOWN_EXTENSION, toDoneFolder } from '../shared/sources.js'
import { hasDocuments } from './finishedPlans.js'
import { BUILT_STATUS, readOpenPlans } from './plans.js'
import type { Plan } from './plans.js'
import { hasTaskId } from './taskIds.js'

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024

export type MergeState = 'open' | 'merged' | 'merged-but-not-built'

function hasMergedPullRequest(pullRequest: string, subjects: readonly string[]): boolean {
  return (
    pullRequest.length > 0 &&
    subjects.some(
      (subject) =>
        subject.trimEnd().endsWith(`(#${pullRequest})`) ||
        subject.startsWith(`Merge pull request #${pullRequest} `),
    )
  )
}

/** "Merge pull request #33 from owner/branch", "Merge branch 'branch'" or its remote form. */
function hasMergedBranch(branch: string, subjects: readonly string[]): boolean {
  return (
    branch.length > 0 &&
    subjects.some((subject) => {
      const isPullRequest =
        subject.startsWith('Merge pull request ') && subject.endsWith(`/${branch}`)

      const isLocalMerge =
        subject.startsWith(`Merge branch '${branch}'`) ||
        subject.startsWith(`Merge remote-tracking branch 'origin/${branch}'`)

      return isPullRequest || isLocalMerge
    })
  )
}

function hasMergedTasks(tasks: readonly string[], subjects: readonly string[]): boolean {
  return (
    tasks.length > 0 && tasks.every((task) => subjects.some((subject) => hasTaskId(subject, task)))
  )
}

/**
 * Whether a plan's work reached a main branch. A pull request belongs to one plan, so its number is
 * enough. A branch or a task can be shared with other plans, or merged before the work is complete, so
 * those also need the plan to say it is built (or to have no status at all).
 */
export function readMergeState(plan: Plan, subjects: readonly string[]): MergeState {
  if (hasMergedPullRequest(plan.pullRequest, subjects)) {
    return 'merged'
  }

  const hasMergedWork =
    hasMergedBranch(plan.branch, subjects) || hasMergedTasks(plan.tasks, subjects)

  if (!hasMergedWork) {
    return 'open'
  }

  return plan.status === BUILT_STATUS || plan.status === '' ? 'merged' : 'merged-but-not-built'
}

/** The commit subjects of a ref, or undefined when git can't read it. */
function readSubjects(root: string, ref: string): readonly string[] | undefined {
  const result = spawnSync('git', ['log', '--format=%s', ref, '--'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: MAX_OUTPUT_BYTES,
  })

  return result.error || result.status !== 0 ? undefined : result.stdout.split(/\r?\n/)
}

/** The history of the main branches, here and on origin: a fetch only moves the ones on origin. */
function readMainHistory({ root, settings }: Project): readonly string[] {
  // Full names, so a branch name from the settings can never be read as an option.
  const refs = settings.mainBranches.flatMap((branch) => [
    `refs/heads/${branch}`,
    `refs/remotes/origin/${branch}`,
  ])

  const histories = refs
    .map((ref) => readSubjects(root, ref))
    .filter((history) => history !== undefined)

  if (histories.length === 0) {
    throw new Error(
      `Can't read the history of ${settings.mainBranches.join(' or ')}, so no plan was moved. Set "mainBranches" if the project uses another name.`,
    )
  }

  return histories.flat()
}

/** The plan and, when it has one, the description of its pull request. */
function toPlanFiles(plansFolder: string, planName: string): readonly string[] {
  return [`${planName}${MARKDOWN_EXTENSION}`, `${planName}${PR_SUFFIX}`].filter((fileName) =>
    existsSync(join(plansFolder, fileName)),
  )
}

function archivePlan({ root, settings }: Project, plan: Plan, isDryRun: boolean): string {
  const plansFolder = join(root, settings.plansFolder)
  const doneFolder = join(root, toDoneFolder(settings.plansFolder))
  const planFiles = toPlanFiles(plansFolder, plan.name)
  const takenFiles = planFiles.filter((fileName) => existsSync(join(doneFolder, fileName)))

  // A rename would silently replace the archived plan of the same name.
  if (takenFiles.length > 0) {
    return `${plan.name} is merged, but the done folder already has ${takenFiles.join(' and ')}. Rename the plan to archive it.\n`
  }

  if (!isDryRun) {
    mkdirSync(doneFolder, { recursive: true })

    for (const fileName of planFiles) {
      renameSync(join(plansFolder, fileName), join(doneFolder, fileName))
    }
  }

  const movedText = `${isDryRun ? 'Would move' : 'Moved'} ${planFiles.join(' and ')} to ${toDoneFolder(settings.plansFolder)}/.\n`

  return hasDocuments(root, plan.docs)
    ? movedText
    : `${movedText}  No document has what it settled yet, and archived plans aren't searched: ${toCommandPrefix(root)} plan to-docs ${plan.name}\n`
}

/** Moves the merged plans and returns one line for each. Says nothing when there are none. */
export function archivePlans(project: Project, isDryRun: boolean): string {
  const openPlans = readOpenPlans(project)

  if (openPlans.length === 0) {
    return ''
  }

  const subjects = readMainHistory(project)

  return openPlans
    .map((plan) => {
      const mergeState = readMergeState(plan, subjects)

      switch (mergeState) {
        case 'merged':
          return archivePlan(project, plan, isDryRun)

        case 'merged-but-not-built':
          return `${plan.name} has merged work, but its status is "${plan.status}". Set it to "${BUILT_STATUS}" to archive it.\n`

        case 'open':
          return ''
      }
    })
    .join('')
}
