// Which plan is being worked on: the one for the branch that is checked out.

import { spawnSync } from 'node:child_process'
import type { Project } from '../shared/project.js'
import { readOpenPlans } from './plans.js'
import type { Plan } from './plans.js'
import { hasTaskId } from './taskIds.js'

/** Empty outside a git repository, and when no branch is checked out. */
function readCurrentBranch(root: string): string {
  const result = spawnSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' })

  return result.error || result.status !== 0 ? '' : result.stdout.trim()
}

/** The open plan that names the current branch, or else one whose task is in the branch's name. */
export function findCurrentPlan(project: Project): Plan | undefined {
  const openPlans = readOpenPlans(project)
  const currentBranch = openPlans.length === 0 ? '' : readCurrentBranch(project.root)

  if (currentBranch === '') {
    return undefined
  }

  return (
    openPlans.find(({ branch }) => branch === currentBranch) ??
    openPlans.find(({ tasks }) => tasks.some((task) => hasTaskId(currentBranch, task)))
  )
}
