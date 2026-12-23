import { parseArgs } from 'node:util'
import { runBenchmark } from './benchmark.js'
import { DEFAULT_LIMIT, findDocuments, findSections } from './findSections.js'
import { toMatchQuery } from './matchQuery.js'
import { readPackageVersion } from './packageVersion.js'
import { openProject } from './project.js'
import { toDocumentText, toHitText } from './resultText.js'
import { updateIndex } from './sectionIndex.js'

export type CommandResult = {
  readonly exitCode: 0 | 1
  readonly output: string
  readonly errorOutput: string
}

type CommandInput = {
  readonly commandArguments: readonly string[]
  /** Where the command runs: the project is looked up from here. */
  readonly folder: string
}

export const HELP_TEXT = `Usage: docplan <command> [options]

Keeps a project's markdown useful to coding agents.

Commands:
  search "<words>"  Print the sections that match best, as path:start-end
      --limit <n>     How many (default ${DEFAULT_LIMIT})
      --path <start>  Only documents whose path starts with this
      --full          Print each section whole
      --rebuild       Build the index again first
  list              List the documents with their status and summary
      --path <start>  Only documents whose path starts with this
  benchmark         Measure the search against the project's own questions

Options:
  -h, --help     Show this help
  -v, --version  Show the version
`

const WHOLE_NUMBER_PATTERN = /^[1-9]\d*$/

function toPathPrefix(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.\//, '')
}

function runSearch({ commandArguments, folder }: CommandInput): string {
  const { values, positionals } = parseArgs({
    args: [...commandArguments],
    allowPositionals: true,
    options: {
      limit: { type: 'string', default: String(DEFAULT_LIMIT) },
      path: { type: 'string', default: '' },
      full: { type: 'boolean', default: false },
      rebuild: { type: 'boolean', default: false },
    },
  })

  if (!WHOLE_NUMBER_PATTERN.test(values.limit)) {
    throw new Error(`--limit must be a whole number above 0, not "${values.limit}".`)
  }

  const project = openProject(folder)
  const question = positionals.join(' ')
  const matchQuery = toMatchQuery(question, project.settings.synonyms)

  if (matchQuery.length === 0) {
    throw new Error('Say what to search for, with names and nouns: docplan search "contact form".')
  }

  updateIndex(project, values.rebuild)

  const hits = findSections(project, {
    matchQuery,
    limit: Number(values.limit),
    pathPrefix: toPathPrefix(values.path),
  })

  return hits.length === 0
    ? `No section matches "${question}". Try fewer or other words.\n`
    : hits.map((hit) => toHitText(hit, values.full)).join('\n')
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

function runBenchmarkCommand({ commandArguments, folder }: CommandInput): string {
  parseArgs({ args: [...commandArguments], options: {} })

  const project = openProject(folder)

  updateIndex(project)

  return runBenchmark(project)
}

const COMMANDS = new Map([
  ['search', runSearch],
  ['list', runList],
  ['benchmark', runBenchmarkCommand],
])

function hasOption(commandArguments: readonly string[], names: readonly string[]): boolean {
  return commandArguments.some((argument) => names.includes(argument))
}

function readOutput(allArguments: readonly string[], folder: string): string {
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

  return command({ commandArguments, folder })
}

/** Runs one docplan command. Prints nothing: the caller writes the result. */
export function runCommand(allArguments: readonly string[], folder: string): CommandResult {
  try {
    return { exitCode: 0, output: readOutput(allArguments, folder), errorOutput: '' }
  } catch (error) {
    // A person or an agent reads this: say what to do, without a stack trace.
    const message = error instanceof Error ? error.message : String(error)

    return { exitCode: 1, output: '', errorOutput: `${message}\n` }
  }
}
