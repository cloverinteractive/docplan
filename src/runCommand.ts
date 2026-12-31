import { parseArgs } from 'node:util'
import { findProjectProblems } from './checks/checkProject.js'
import { findQuestionWarnings } from './checks/sectionQuestions.js'
import { toDoctorReport } from './doctor/doctorReport.js'
import { runHook } from './hooks.js'
import { readPackageVersion } from './packageVersion.js'
import { DEFAULT_PLAN_COUNT } from './plans/finishedPlans.js'
import { indexMeaning, toDefaultWorkers } from './meaning/indexMeaning.js'
import { openMeaningRanking } from './meaning/meaningRanking.js'
import type { StartCommand } from './meaning/meaningRanking.js'
import { runPlanCommand } from './plans/planCommands.js'
import { runBenchmark } from './search/benchmark.js'
import { DEFAULT_LIMIT, findDocuments } from './search/findSections.js'
import { findMeaningfulWords } from './search/matchQuery.js'
import {
  isBestPrinted,
  toBestText,
  toBriefText,
  toDocumentText,
  toFullText,
} from './search/resultText.js'
import { searchSections } from './search/searchSections.js'
import { updateIndex } from './search/sectionIndex.js'
import { initProject } from './setup/initProject.js'
import { openProject } from './shared/project.js'
import { recordSearch } from './usage/usageRecord.js'
import { toUsageReport } from './usage/usageReport.js'

export type CommandResult = {
  readonly exitCode: 0 | 1
  readonly output: string
  readonly errorOutput: string
}

export type CommandSurroundings = {
  /** Where the command runs: the project is looked up from here. */
  readonly folder: string
  /** What was piped in. Read only by the hooks, since reading waits for it to end. */
  readonly readInput: () => string
  /** Says how far a slow command is, or why it searched only by words. Apart from the output. */
  readonly writeProgress: (text: string) => void
  readonly startCommand: StartCommand
}

type CommandInput = CommandSurroundings & {
  readonly commandArguments: readonly string[]
}

export const HELP_TEXT = `Usage: docplan <command> [options]

Keeps a project's markdown useful to coding agents.

Commands:
  init              Show what setting up docplan here would change
      --starter       Also add starter rules, for a project that has none
      --write         Change it
  search "<words>"  Print the section that matches best, and the next ones as path:start-end
      --limit <n>     How many (default ${DEFAULT_LIMIT})
      --path <start>  Only documents whose path starts with this
      --full          Print the best sections whole, as many as fit
      --brief         Print only where they are
      --rebuild       Build the index again first
  index             Get the documents ready to search by meaning. Needs an add-on
      --workers <n>   How many threads share the work, each with about 200 MB of memory
  list              List the documents with their status and summary
      --path <start>  Only documents whose path starts with this
  check             Check the document headers and the rule files
  doctor            Suggest what would help agents find things in this project
      --all           Every suggestion, not only the most useful ones
  plan new <title>  Create the next numbered plan
      --branch <name>   The branch its work happens on
  plan list         List the open plans, and what each one waits for
  plan show [plan]  Print the phase to work on. Without a plan, the current branch's
      --phase <n>     Another phase
  plan archive      Move the merged plans to the done folder
      --dry-run       Only say what would move
  plan to-docs      Tell your agent how to turn finished plans into documents
      --limit <n>     How many plans at a time (default ${DEFAULT_PLAN_COUNT})
  benchmark         Measure the search against the project's own questions, and say what moved
      --keep          Compare with the earlier run without replacing it
  usage             Report the searches and document reads of real work, by plan
      --since <date>  Only from this day on, such as 2026-01-05 (UTC)
      --sessions      One line for each session instead
      --missed        Also list the searches that led nowhere
  hook <name>       What Claude Code's hooks call: document-saved, document-read,
                    terminal-read, after-compact or new-session

Options:
  -h, --help     Show this help
  -v, --version  Show the version
`

const WHOLE_NUMBER_PATTERN = /^[1-9]\d*$/
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

const QUESTION_WARNING_TEXT = `These questions find another section first. When that one answers it too, keep the answer in one place. When it
doesn't, use the question's words in the heading of its own section. Taking the question out doesn't help.`

function toPathPrefix(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.\//, '')
}

function toWordsOnlyText(problem: string): string {
  return `Searched only by words. ${problem}\n`
}

function runSearch(input: CommandInput): string {
  const { commandArguments, folder, writeProgress, startCommand } = input

  const { values, positionals } = parseArgs({
    args: [...commandArguments],
    allowPositionals: true,
    options: {
      limit: { type: 'string', default: String(DEFAULT_LIMIT) },
      path: { type: 'string', default: '' },
      full: { type: 'boolean', default: false },
      brief: { type: 'boolean', default: false },
      rebuild: { type: 'boolean', default: false },
    },
  })

  if (!WHOLE_NUMBER_PATTERN.test(values.limit)) {
    throw new Error(`--limit must be a whole number above 0, not "${values.limit}".`)
  }

  if (values.full && values.brief) {
    throw new Error('--full and --brief ask for opposite things. Use one of them.')
  }

  const project = openProject(folder)
  const question = positionals.join(' ')

  if (findMeaningfulWords(question).length === 0) {
    throw new Error('Say what to search for: docplan search "how is the contact form sent".')
  }

  updateIndex(project, values.rebuild)

  const pathPrefix = toPathPrefix(values.path)
  const { ranking, problem } = openMeaningRanking(project, [question], startCommand)
  const limit = Number(values.limit)
  const hits = searchSections(project, { question, limit, pathPrefix, ranking })

  if (problem !== undefined) {
    writeProgress(toWordsOnlyText(problem))
  }

  const shortText = values.brief ? toBriefText(hits) : toBestText(hits)
  const hitsText = values.full ? toFullText(hits) : shortText

  const output =
    hits.length === 0 ? `No section matches "${question}". Try fewer or other words.\n` : hitsText

  recordSearch(project, {
    // Claude Code sets it, with the same id that its hooks get.
    session: process.env.CLAUDE_CODE_SESSION_ID ?? '',
    question,
    pathPrefix,
    isFull: values.full,
    isBestPrinted: !values.full && !values.brief && isBestPrinted(hits),
    hits,
    output,
  })

  return output
}

function runIndex({ commandArguments, folder, writeProgress }: CommandInput): string {
  const { values } = parseArgs({
    args: [...commandArguments],
    options: { workers: { type: 'string', default: String(toDefaultWorkers()) } },
  })

  if (!WHOLE_NUMBER_PATTERN.test(values.workers)) {
    throw new Error(`--workers must be a whole number above 0, not "${values.workers}".`)
  }

  return indexMeaning(openProject(folder), { workers: Number(values.workers), writeProgress })
}

function runList({ commandArguments, folder }: CommandInput): string {
  const { values } = parseArgs({
    args: [...commandArguments],
    options: { path: { type: 'string', default: '' } },
  })

  const project = openProject(folder)

  updateIndex(project)

  return findDocuments(project, toPathPrefix(values.path))
    .map((document) => toDocumentText(document))
    .join('')
}

function runBenchmarkCommand(input: CommandInput): string {
  const { commandArguments, folder, startCommand } = input

  const { values } = parseArgs({
    args: [...commandArguments],
    options: { keep: { type: 'boolean', default: false } },
  })

  const project = openProject(folder)

  updateIndex(project)

  return runBenchmark(project, values.keep, startCommand)
}

/** Whether a text is a real day, written as 2026-01-05. February 30 would turn into March 2. */
function isDay(text: string): boolean {
  const date = new Date(`${text}T00:00:00.000Z`)

  return (
    DAY_PATTERN.test(text) && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text)
  )
}

function runUsage({ commandArguments, folder }: CommandInput): string {
  const { values } = parseArgs({
    args: [...commandArguments],
    options: {
      since: { type: 'string' },
      sessions: { type: 'boolean', default: false },
      missed: { type: 'boolean', default: false },
    },
  })

  if (values.since !== undefined && !isDay(values.since)) {
    throw new Error(`--since must be a day, such as 2026-01-05, not "${values.since}".`)
  }

  return toUsageReport(openProject(folder), {
    since: values.since ?? '',
    isBySession: values.sessions,
    hasMissed: values.missed,
  })
}

function toListText(items: readonly string[]): string {
  return items.map((item) => `- ${item}`).join('\n')
}

/** Only the problems fail it. A question that finds another section is a warning. */
function runCheck({ commandArguments, folder }: CommandInput): string {
  parseArgs({ args: [...commandArguments], options: {} })

  const project = openProject(folder)
  const problems = findProjectProblems(project)

  if (problems.length > 0) {
    throw new Error(`Rule files and docs need attention:\n${toListText(problems)}`)
  }

  const warnings = findQuestionWarnings(project)

  const warningsText =
    warnings.length > 0 ? `\n${QUESTION_WARNING_TEXT}\n${toListText(warnings)}\n` : ''

  return `Rule files and docs are in order.\n${warningsText}`
}

function runDoctor({ commandArguments, folder }: CommandInput): string {
  const { values } = parseArgs({
    args: [...commandArguments],
    options: { all: { type: 'boolean', default: false } },
  })

  return toDoctorReport(openProject(folder), values.all)
}

function runHookCommand({ commandArguments, folder, readInput }: CommandInput): string {
  const { positionals } = parseArgs({
    args: [...commandArguments],
    allowPositionals: true,
    options: {},
  })

  return runHook(positionals.join(' '), readInput(), folder)
}

function runInit({ commandArguments, folder }: CommandInput): string {
  const { values } = parseArgs({
    args: [...commandArguments],
    options: {
      starter: { type: 'boolean', default: false },
      write: { type: 'boolean', default: false },
    },
  })

  return initProject(folder, { shouldWrite: values.write, hasStarter: values.starter })
}

const COMMANDS = new Map([
  ['init', runInit],
  ['search', runSearch],
  ['index', runIndex],
  ['list', runList],
  ['check', runCheck],
  ['doctor', runDoctor],
  ['plan', runPlanCommand],
  ['benchmark', runBenchmarkCommand],
  ['usage', runUsage],
  ['hook', runHookCommand],
])

function hasOption(commandArguments: readonly string[], names: readonly string[]): boolean {
  return commandArguments.some((argument) => names.includes(argument))
}

function readOutput(allArguments: readonly string[], surroundings: CommandSurroundings): string {
  const [commandName, ...commandArguments] = allArguments

  if (commandName === undefined || hasOption(allArguments, ['--help', '-h'])) {
    return HELP_TEXT
  }

  if (commandName === '--version' || commandName === '-v') {
    return `${readPackageVersion()}\n`
  }

  const command = COMMANDS.get(commandName)

  if (command === undefined) {
    const kind = commandName.startsWith('-') ? 'option' : 'command'

    throw new Error(`Unknown ${kind}: ${commandName}. Run docplan --help to see the usage.`)
  }

  return command({ commandArguments, ...surroundings })
}

/** Runs one docplan command. Prints nothing: the caller writes the result and the progress. */
export function runCommand(
  allArguments: readonly string[],
  folder: string,
  readInput: () => string = () => '',
  {
    writeProgress = () => undefined,
    startCommand = () => undefined,
  }: Partial<Pick<CommandSurroundings, 'writeProgress' | 'startCommand'>> = {},
): CommandResult {
  try {
    const output = readOutput(allArguments, { folder, readInput, writeProgress, startCommand })

    return { exitCode: 0, output, errorOutput: '' }
  } catch (error) {
    // A person or an agent reads this: say what to do, without a stack trace.
    const message = error instanceof Error ? error.message : String(error)

    return { exitCode: 1, output: '', errorOutput: `${message}\n` }
  }
}
