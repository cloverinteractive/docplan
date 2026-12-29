// docplan plan new, list and archive.

import { parseArgs } from 'node:util'
import { toDateText } from '../shared/dateText.js'
import { openProject } from '../shared/project.js'
import { archivePlans } from './archivePlans.js'
import { createPlan, toAuthor } from './createPlan.js'
import { toPlanListText } from './plans.js'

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

  return `Created ${path}. Complete its header, then the plan.\n`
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

const PLAN_COMMANDS = new Map([
  ['new', runPlanNew],
  ['list', runPlanList],
  ['archive', runPlanArchive],
])

export function runPlanCommand({ commandArguments, folder }: PlanCommandInput): string {
  const [commandName = '', ...planArguments] = commandArguments
  const command = PLAN_COMMANDS.get(commandName)

  if (command === undefined) {
    throw new Error('Say what to do: docplan plan new "<title>", plan list or plan archive.')
  }

  return command({ commandArguments: planArguments, folder })
}
