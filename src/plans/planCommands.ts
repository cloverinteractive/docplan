// docplan plan new, list, show, archive and to-docs.

import { parseArgs } from 'node:util'
import { updateIndex } from '../search/sectionIndex.js'
import { toDateText } from '../shared/dateText.js'
import { openProject } from '../shared/project.js'
import type { Project } from '../shared/project.js'
import { recordDocumentRead } from '../usage/usageRecord.js'
import { archivePlans } from './archivePlans.js'
import { createPlan, toAuthor } from './createPlan.js'
import { DEFAULT_PLAN_COUNT, toDocumentingText } from './finishedPlans.js'
import { toPlanListText } from './plans.js'
import { showPlan } from './showPlan.js'
import type { ShownPlan } from './showPlan.js'

const WHOLE_NUMBER_PATTERN = /^[1-9]\d*$/

type PlanCommandInput = {
  readonly commandArguments: readonly string[]
  readonly folder: string
}

function runPlanNew({ commandArguments, folder }: PlanCommandInput): string {
  const { values, positionals } = parseArgs({
    args: [...commandArguments],
    allowPositionals: true,
    options: { branch: { type: 'string', default: '' } },
  })

  const path = createPlan(openProject(folder), {
    title: positionals.join(' '),
    branch: values.branch,
    author: toAuthor(process.env.AI_AGENT),
    date: toDateText(new Date()),
  })

  // Said here as well as in the template, because a project can have its own.
  return `Created ${path}. Complete its header, then the plan. In each phase, write the questions that people will ask about its result.\n`
}

function runPlanList({ commandArguments, folder }: PlanCommandInput): string {
  parseArgs({ args: [...commandArguments], options: {} })

  return toPlanListText(openProject(folder))
}

function runPlanArchive({ commandArguments, folder }: PlanCommandInput): string {
  const { values } = parseArgs({
    args: [...commandArguments],
    options: { 'dry-run': { type: 'boolean', default: false } },
  })

  return archivePlans(openProject(folder), values['dry-run'])
}

/** A whole number above 0, or undefined when the option isn't there. */
function toNumber(name: string, value: string | undefined): number | undefined {
  if (value !== undefined && !WHOLE_NUMBER_PATTERN.test(value)) {
    throw new Error(`--${name} must be a whole number above 0, not "${value}".`)
  }

  return value === undefined ? undefined : Number(value)
}

/** The phase counts as read, like the lines that an agent opens. */
function recordShownPhase(project: Project, { path, phaseLines }: ShownPlan): void {
  if (phaseLines === undefined) {
    return
  }

  try {
    recordDocumentRead(project, {
      session: process.env.CLAUDE_CODE_SESSION_ID ?? '',
      path,
      firstLine: phaseLines.startLine,
      lineCount: phaseLines.endLine - phaseLines.startLine + 1,
    })
  } catch {
    // Such as a folder that can't be written to. The plan is still shown.
  }
}

function runPlanShow({ commandArguments, folder }: PlanCommandInput): string {
  const { values, positionals } = parseArgs({
    args: [...commandArguments],
    allowPositionals: true,
    options: { phase: { type: 'string' } },
  })

  const project = openProject(folder)
  const shownPlan = showPlan(project, positionals.join(' '), toNumber('phase', values.phase))

  recordShownPhase(project, shownPlan)

  return shownPlan.text
}

function runPlanToDocs({ commandArguments, folder }: PlanCommandInput): string {
  const { values, positionals } = parseArgs({
    args: [...commandArguments],
    allowPositionals: true,
    options: { limit: { type: 'string' } },
  })

  const project = openProject(folder)
  const limit = toNumber('limit', values.limit) ?? DEFAULT_PLAN_COUNT

  // It searches for the documents that may cover each plan.
  updateIndex(project)

  return toDocumentingText(project, positionals.join(' '), limit)
}

const PLAN_COMMANDS = new Map([
  ['new', runPlanNew],
  ['list', runPlanList],
  ['show', runPlanShow],
  ['archive', runPlanArchive],
  ['to-docs', runPlanToDocs],
])

export function runPlanCommand({ commandArguments, folder }: PlanCommandInput): string {
  const [commandName = '', ...planArguments] = commandArguments
  const command = PLAN_COMMANDS.get(commandName)

  if (command === undefined) {
    throw new Error(
      'Say what to do: docplan plan new "<title>", plan list, plan show, plan archive or plan to-docs.',
    )
  }

  return command({ commandArguments: planArguments, folder })
}
