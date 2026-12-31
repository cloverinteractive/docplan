#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runCommand } from './runCommand.js'

const STANDARD_INPUT = 0

function readStandardInput(): string {
  // Typed by hand in a terminal, there is nothing to wait for.
  return process.stdin.isTTY ? '' : readFileSync(STANDARD_INPUT, 'utf8')
}

/** Runs docplan again in the background: this process ends without waiting for it. */
function startCommand(commandArguments: readonly string[]): void {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...commandArguments], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })

  // Such as a system with no room for another process. The next search tries again.
  child.on('error', () => undefined)
  child.unref()
}

const { exitCode, output, errorOutput } = runCommand(
  process.argv.slice(2),
  process.cwd(),
  readStandardInput,
  {
    // Not in the output, which an agent reads as the answer.
    writeProgress: (text) => process.stderr.write(text),
    startCommand,
  },
)

// Whoever reads the output can stop halfway, such as "docplan list | head". Nothing is wrong then.
// Windows can call it EOF.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE' && error.code !== 'EOF') {
    throw error
  }
})

process.stdout.write(output)
process.stderr.write(errorOutput)
process.exitCode = exitCode
