#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { runCommand } from './runCommand.js'

const STANDARD_INPUT = 0

function readStandardInput(): string {
  // Typed by hand in a terminal, there is nothing to wait for.
  return process.stdin.isTTY ? '' : readFileSync(STANDARD_INPUT, 'utf8')
}

const { exitCode, output, errorOutput } = runCommand(
  process.argv.slice(2),
  process.cwd(),
  readStandardInput,
)

process.stdout.write(output)
process.stderr.write(errorOutput)
process.exitCode = exitCode
