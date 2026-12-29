// The text of `docplan plan show`: the phase to work on and where the rest is, so that an agent doesn't
// read a whole plan again to know what comes next.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Project } from '../shared/project.js'
import { MARKDOWN_EXTENSION } from '../shared/sources.js'
import { findCurrentPlan } from './currentPlan.js'
import { findNextPhase, readPlanSections, toPhases } from './planPhases.js'
import type { PlanSection } from './planPhases.js'
import { isSamePlan, readOpenPlans } from './plans.js'
import type { Plan } from './plans.js'

export type ShownPlan = {
  readonly text: string
  readonly path: string
  /** The lines of the plan that are in the text. Undefined when no phase is. */
  readonly phaseLines: { readonly startLine: number; readonly endLine: number } | undefined
}

/** The plan with this number or name, or the one of the current branch, or the only one in progress. */
function findPlan(project: Project, planName: string): Plan {
  const openPlans = readOpenPlans(project)
  const startedPlans = openPlans.filter(({ status }) => status === 'in-progress')

  const plan =
    planName === ''
      ? (findCurrentPlan(project) ?? (startedPlans.length === 1 ? startedPlans[0] : undefined))
      : openPlans.find(({ name }) => isSamePlan(planName, name))

  if (plan === undefined) {
    const reason =
      planName === '' ? 'No open plan is for this branch.' : `No open plan is "${planName}".`

    const names = openPlans.map(({ name }) => `- ${name}`).join('\n')

    throw new Error(
      names === '' ? reason : `${reason} Say which one, by its number or name:\n${names}`,
    )
  }

  return plan
}

function toOutlineLine(
  { heading, startLine, endLine, isDone, phaseNumber }: PlanSection,
  shownPhase: PlanSection | undefined,
): string {
  const isLeftOpen =
    phaseNumber !== undefined && shownPhase !== undefined && startLine < shownPhase.startLine

  const openMark = isLeftOpen ? '  [not finished]' : ''

  return `  ${startLine}-${endLine}  ${heading || '(start)'}${isDone ? '  [done]' : openMark}`
}

/** What to say above the phase, or instead of it. */
function toPhaseIntro(
  phases: readonly PlanSection[],
  shownPhase: PlanSection | undefined,
  isAsked: boolean,
): string {
  if (phases.length === 0) {
    return 'This plan has no numbered phases, such as "### 1. The form".'
  }

  if (shownPhase === undefined) {
    return phases.every(({ isDone }) => isDone)
      ? 'Every phase is done.'
      : 'No phase says that it is done, so the next one isn\'t known. Use --phase <n>, and mark the finished ones: tick their boxes, or add "(done)" to their headings.'
  }

  return isAsked ? 'The phase you asked for:' : "The next phase that isn't done:"
}

/** @param phaseNumber the phase to show, or undefined for the next one that isn't done */
export function showPlan(
  project: Project,
  planName: string,
  phaseNumber: number | undefined,
): ShownPlan {
  const plan = findPlan(project, planName)
  const path = `${project.settings.plansFolder}/${plan.name}${MARKDOWN_EXTENSION}`
  const text = readFileSync(join(project.root, path), 'utf8')
  const sections = readPlanSections(text, path)
  const phases = toPhases(sections)

  // A title without text under it isn't a section, so the first one can be a phase already.
  const introduction = sections[0]?.phaseNumber === undefined ? sections[0] : undefined
  const otherSections = sections.filter((section) => section !== introduction)

  const shownPhase =
    phaseNumber === undefined
      ? findNextPhase(phases, plan.status)
      : phases.find((section) => section.phaseNumber === phaseNumber)

  if (phaseNumber !== undefined && shownPhase === undefined) {
    throw new Error(`${path} has no phase ${phaseNumber}.`)
  }

  const phaseTexts =
    shownPhase === undefined
      ? []
      : [`${path}:${shownPhase.startLine}-${shownPhase.endLine}`, shownPhase.body, '']

  return {
    path,
    phaseLines: shownPhase,
    text: [
      `${path}  [${plan.status || 'no status'}]`,
      '',
      ...(introduction === undefined ? [] : [introduction.body, '']),
      toPhaseIntro(phases, shownPhase, phaseNumber !== undefined),
      '',
      ...phaseTexts,
      'The rest of the plan, by its lines. Read only what the phase needs:',
      ...otherSections
        .filter((section) => section !== shownPhase)
        .map((section) => toOutlineLine(section, shownPhase)),
      '',
    ].join('\n'),
  }
}
