// The phases of a plan: which ones are done, and which one comes next.

import { splitMarkdown } from '../shared/sections.js'
import type { Section } from '../shared/sections.js'

// "2. The request" or "Phase 2: the request".
const PHASE_PATTERN = /^(?:phase\s+)?(\d+)\s*[.:)]/i

// The ways to say that a phase is done: every box ticked, "(done)" in its heading, or a line that starts with
// "**Built" or "**Done". Not "**Done when", which says what is left to prove.
const OPEN_BOX_PATTERN = /^\s*[-*] \[ \]/m
const TICKED_BOX_PATTERN = /^\s*[-*] \[x\]/im
const DONE_HEADING_PATTERN = /\((?:done|built)\)\s*$/i
const DONE_LINE_PATTERN = /^\*\*(?:built|done)\b(?! when)/im

const NOT_STARTED_STATUSES = ['draft', 'ready']

export type PlanSection = {
  readonly heading: string
  readonly body: string
  readonly startLine: number
  readonly endLine: number
  /** Undefined when it isn't a phase. */
  readonly phaseNumber: number | undefined
  readonly isDone: boolean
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
export function readPlanSections(text: string, path: string): readonly PlanSection[] {
  const groups: Section[][] = []

  for (const section of splitMarkdown(text, path)) {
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

/** The sections that are phases. */
export function toPhases(sections: readonly PlanSection[]): readonly PlanSection[] {
  return sections.filter(({ phaseNumber }) => phaseNumber !== undefined)
}

/**
 * The phase to work on: the first open one after the last that is done. An earlier one can wait for something
 * that comes later, such as a release, and it only counts when nothing else is left. Undefined when every phase
 * is done, or when nothing says which one comes next.
 */
export function findNextPhase(
  phases: readonly PlanSection[],
  planStatus: string,
): PlanSection | undefined {
  // Without a mark in any phase, only a plan that hasn't started says which one comes next: the first.
  const isNextKnown =
    NOT_STARTED_STATUSES.includes(planStatus) ||
    phases.some(({ isDone, body }) => isDone || OPEN_BOX_PATTERN.test(body))

  if (!isNextKnown) {
    return undefined
  }

  const lastDoneIndex = phases.findLastIndex(({ isDone }) => isDone)

  return phases[lastDoneIndex + 1] ?? phases.find(({ isDone }) => !isDone)
}
