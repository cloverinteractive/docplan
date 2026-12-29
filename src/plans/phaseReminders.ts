// What Claude Code is told about a plan's phases: to stop for a new session when one is done, and which one
// comes next when a session starts. A hook can't start a session or clear one, so the person has to.

import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { toCommandPrefix } from '../shared/commandPrefix.js'
import type { Project } from '../shared/project.js'
import { readHeader } from '../shared/sections.js'
import { MARKDOWN_EXTENSION } from '../shared/sources.js'
import { findCurrentPlan } from './currentPlan.js'
import { findNextPhase, readPlanSections, toPhases } from './planPhases.js'
import type { PlanSection } from './planPhases.js'

export type TextEdit = {
  readonly oldText: string
  readonly newText: string
}

function readPhases(text: string, path: string): readonly PlanSection[] {
  return toPhases(readPlanSections(text, path))
}

/**
 * The file before an edit. Undefined when the new text is there more than once, since nothing says which one
 * is the edit.
 */
function undoEdit(text: string, { oldText, newText }: TextEdit): string | undefined {
  const parts = newText === '' ? [] : text.split(newText)

  return parts.length === 2 ? parts.join(oldText) : undefined
}

/** What to do when this edit finished a phase and another one is left. Undefined otherwise. */
export function toPhaseDoneReason(path: string, text: string, edit: TextEdit): string | undefined {
  const previousText = undoEdit(text, edit)

  if (previousText === undefined) {
    return undefined
  }

  const doneBefore = new Set(
    readPhases(previousText, path)
      .filter(({ isDone }) => isDone)
      .map(({ phaseNumber }) => phaseNumber),
  )

  const phases = readPhases(text, path)

  const finishedPhase = phases.find(
    ({ isDone, phaseNumber }) => isDone && !doneBefore.has(phaseNumber),
  )

  const nextPhase = findNextPhase(phases, readHeader(text).status ?? '')

  if (finishedPhase === undefined || nextPhase === undefined) {
    return undefined
  }

  return [
    `Phase "${finishedPhase.heading}" of ${basename(path, MARKDOWN_EXTENSION)} is done.`,
    "Finish its checks and its commit, the way this project does them. Then, unless the user asked for more phases in a row, don't start the next one:",
    `end by telling them to type /clear, and then "go on", to start "${nextPhase.heading}" in a new session. A long session costs more with every step.`,
  ].join(' ')
}

/** Which phase comes next in the plan of the current branch. Undefined when there is none. */
export function toNextPhaseText(project: Project): string | undefined {
  const plan = findCurrentPlan(project)

  if (plan === undefined) {
    return undefined
  }

  const path = `${project.settings.plansFolder}/${plan.name}${MARKDOWN_EXTENSION}`
  const text = readFileSync(join(project.root, path), 'utf8')
  const nextPhase = findNextPhase(readPhases(text, path), plan.status)

  return nextPhase === undefined
    ? undefined
    : `This branch's plan is ${plan.name}, and its next phase is "${nextPhase.heading}". If the user asks to go on, run \`${toCommandPrefix(project.root)} plan show\` and start there. If they ask for something else, do that.`
}
