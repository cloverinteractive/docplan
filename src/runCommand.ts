import { parseArgs } from 'node:util'
import { readPackageVersion } from './packageVersion.js'

export type CommandResult = {
  readonly exitCode: 0 | 1
  readonly output: string
  readonly errorOutput: string
}

export const HELP_TEXT = `Usage: docplan [options]

Keeps a project's markdown useful to coding agents.

Options:
  -h, --help     Show this help
  -v, --version  Show the version
`

function toSuccess(output: string): CommandResult {
  return { exitCode: 0, output, errorOutput: '' }
}

function toFailure(message: string): CommandResult {
  return {
    exitCode: 1,
    output: '',
    errorOutput: `${message}\nRun docplan --help to see the usage.\n`,
  }
}

function readArguments(commandArguments: readonly string[]) {
  return parseArgs({
    args: [...commandArguments],
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  })
}

/** Runs one docplan command. Prints nothing: the caller writes the result. */
export function runCommand(commandArguments: readonly string[]): CommandResult {
  try {
    const { values, positionals } = readArguments(commandArguments)
    const [commandName] = positionals

    if (values.version) {
      return toSuccess(`${readPackageVersion()}\n`)
    }

    if (commandName !== undefined && !values.help) {
      return toFailure(`Unknown command: ${commandName}`)
    }

    return toSuccess(HELP_TEXT)
  } catch (error) {
    return toFailure(error instanceof Error ? error.message : String(error))
  }
}
