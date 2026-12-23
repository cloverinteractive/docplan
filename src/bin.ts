#!/usr/bin/env node
import { runCommand } from './runCommand.js'

const { exitCode, output, errorOutput } = runCommand(process.argv.slice(2), process.cwd())

process.stdout.write(output)
process.stderr.write(errorOutput)
process.exitCode = exitCode
