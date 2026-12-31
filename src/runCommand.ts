// The commands: each run... function reads its options, does the work and returns what to print. COMMANDS, near
// the end, says which one is called.

import { parseArgs } from 'node:util'
import { findProjectProblems } from './checks/checkProject.js'
import { findLinkWarnings } from './checks/documentLinks.js'
import { findQuestionWarnings } from './checks/sectionQuestions.js'
import { toDoctorReport } from './doctor/doctorReport.js'
import { HELP_TEXT } from './helpText.js'
import { runHook } from './hooks.js'
import { indexMeaning, toDefaultWorkers } from './meaning/indexMeaning.js'
import { openMeaningRanking } from './meaning/meaningRanking.js'
import type { StartCommand } from './meaning/meaningRanking.js'
import { readPackageVersion } from './packageVersion.js'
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
import { toCommandPrefix } from './shared/commandPrefix.js'
import { toErrorText } from './shared/errorText.js'
import { openProject, SETTINGS_FILE } from './shared/project.js'
import type { Project } from './shared/project.js'
import { readWholeNumber } from './shared/wholeNumber.js'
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

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

const LINK_WARNING_TEXT =
  'These links lead nowhere. A document or a heading may have moved, or have another name now.'

const QUESTION_WARNING_TEXT = `These questions find another section first. When that one answers it too, keep the answer in one place. When it
doesn't, use the question's words in the heading of its own section. Taking the question out doesn't help.`

/** The start of a path as the index has it. "." is the whole project. */
function toPathPrefix(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.(?:\/|$)/, '')
}

/** For an agent that got a folder wrong: other words won't help it. */
function toNoDocumentsText({ root }: Project, pathPrefix: string): string {
  return pathPrefix === ''
    ? `There are no documents yet. "files" and "folders" in ${SETTINGS_FILE} say where they are.\n`
    : `No document's path starts with "${pathPrefix}". Paths start at ${root}: ${toCommandPrefix(root)} list shows them all.\n`
}

function toNothingFoundText(project: Project, question: string, pathPrefix: string): string {
  return findDocuments(project, pathPrefix).length === 0
    ? toNoDocumentsText(project, pathPrefix)
    : `No section matches "${question}". Try fewer or other words.\n`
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

  const limit = readWholeNumber('limit', values.limit)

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
  const hits = searchSections(project, { question, limit, pathPrefix, ranking })

  if (problem !== undefined) {
    writeProgress(`Searched only by words. ${problem}\n`)
  }

  const shortText = values.brief ? toBriefText(hits) : toBestText(hits)
  const hitsText = values.full ? toFullText(hits) : shortText
  const output = hits.length === 0 ? toNothingFoundText(project, question, pathPrefix) : hitsText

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

  const workers = readWholeNumber('workers', values.workers)

  return indexMeaning(openProject(folder), { workers, writeProgress })
}

function runList({ commandArguments, folder }: CommandInput): string {
  const { values } = parseArgs({
    args: [...commandArguments],
    options: { path: { type: 'string', default: '' } },
  })

  const project = openProject(folder)

  updateIndex(project)

  const pathPrefix = toPathPrefix(values.path)
  const documents = findDocuments(project, pathPrefix)

  return documents.length === 0
    ? toNoDocumentsText(project, pathPrefix)
    : documents.map((document) => toDocumentText(document)).join('')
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

function toWarningsText(explanation: string, warnings: readonly string[]): string {
  return warnings.length === 0 ? '' : `\n${explanation}\n${toListText(warnings)}\n`
}

/** Only the problems fail it. A broken link, or a question that finds another section, is a warning. */
function runCheck({ commandArguments, folder }: CommandInput): string {
  parseArgs({ args: [...commandArguments], options: {} })

  const project = openProject(folder)
  const problems = findProjectProblems(project)

  if (problems.length > 0) {
    throw new Error(`Rule files and docs need attention:\n${toListText(problems)}`)
  }

  return [
    'Rule files and docs are in order.\n',
    toWarningsText(LINK_WARNING_TEXT, findLinkWarnings(project)),
    toWarningsText(QUESTION_WARNING_TEXT, findQuestionWarnings(project)),
  ].join('')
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
    return { exitCode: 1, output: '', errorOutput: `${toErrorText(error)}\n` }
  }
}
