// The text of `docplan plan show`: the phase to work on and where the rest is, so that an agent doesn't
// read a whole plan again to know what comes next.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Project } from '../shared/project.js'
import { splitMarkdown } from '../shared/sections.js'
import type { Section } from '../shared/sections.js'
import { MARKDOWN_EXTENSION } from '../shared/sources.js'
import { findCurrentPlan } from './currentPlan.js'
import { isSamePlan, readOpenPlans } from './plans.js'
import type { Plan } from './plans.js'

// "2. The request" or "Phase 2: the request".
const PHASE_PATTERN = /^(?:phase\s+)?(\d+)\s*[.:)]/i

// The ways to say that a phase is done: every box ticked, "(done)" in its heading, or a line that starts with
// "**Built" or "**Done". Not "**Done when", which says what is left to prove.
const OPEN_BOX_PATTERN = /^\s*[-*] \[ \]/m
const TICKED_BOX_PATTERN = /^\s*[-*] \[x\]/im
const DONE_HEADING_PATTERN = /\((?:done|built)\)\s*$/i
const DONE_LINE_PATTERN = /^\*\*(?:built|done)\b(?! when)/im

const NOT_STARTED_STATUSES = ['draft', 'ready']

type PlanSection = {
  readonly heading: string
  readonly body: string
  readonly startLine: number
  readonly endLine: number
  /** Undefined when it isn't a phase. */
  readonly phaseNumber: number | undefined
  readonly isDone: boolean
}

export type ShownPlan = {
  readonly text: string
  readonly path: string
  /** The lines of the plan that are in the text. Undefined when no phase is. */
  readonly phaseLines: { readonly startLine: number; readonly endLine: number } | undefined
}

function isPhaseDone(heading: string, body: string): boolean {
  if (OPEN_BOX_PATTERN.test(body)) {
    return false
  }

  return (
    TICKED_BOX_PATTERN.test(body) ||
    DONE_HEADING_PATTERN.test(heading) ||
    DONE_LINE_PATTERN.test(body)
  )
}

/** The plan's sections. The ones inside a phase are part of it. */
function toPlanSections(sections: readonly Section[]): readonly PlanSection[] {
  const groups: Section[][] = []

  for (const section of sections) {
    const phase = groups.at(-1)?.[0]
    const isInPhase = phase !== undefined && PHASE_PATTERN.test(phase.heading)

    if (isInPhase && section.trail.startsWith(`${phase.trail} > `)) {
      groups.at(-1)?.push(section)
    } else {
      groups.push([section])
    }
  }

  return groups.map((group) => {
    const heading = group[0]?.heading ?? ''
    const body = group.map((section) => section.body).join('\n\n')
    const phaseNumber = PHASE_PATTERN.exec(heading)?.[1]

    return {
      heading,
      body,
      startLine: group[0]?.startLine ?? 1,
      endLine: group.at(-1)?.endLine ?? 1,
      phaseNumber: phaseNumber === undefined ? undefined : Number(phaseNumber),
      isDone: phaseNumber !== undefined && isPhaseDone(heading, body),
    }
  })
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

/**
 * The phase to work on: the first open one after the last that is done. An earlier one can wait for something
 * that comes later, such as a release, and it only counts when nothing else is left.
 */
function findNextPhase(phases: readonly PlanSection[]): PlanSection | undefined {
  const lastDoneIndex = phases.findLastIndex(({ isDone }) => isDone)

  return phases[lastDoneIndex + 1] ?? phases.find(({ isDone }) => !isDone)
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
  const [firstSection, ...otherSections] = toPlanSections(splitMarkdown(text, path))
  const phases = otherSections.filter((section) => section.phaseNumber !== undefined)

  // Without a mark in any phase, only a plan that hasn't started says which one comes next: the first.
  const isNextKnown =
    NOT_STARTED_STATUSES.includes(plan.status) ||
    phases.some(({ isDone, body }) => isDone || OPEN_BOX_PATTERN.test(body))

  const nextPhase = isNextKnown ? findNextPhase(phases) : undefined

  const shownPhase =
    phaseNumber === undefined
      ? nextPhase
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
      ...(firstSection === undefined ? [] : [firstSection.body, '']),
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
