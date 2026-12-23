import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { HELP_TEXT, runCommand } from '../runCommand.js'

describe('runCommand', () => {
  it('shows the help when asked, and when called with nothing', () => {
    const expectedResult = { exitCode: 0, output: HELP_TEXT, errorOutput: '' }

    assert.deepEqual(runCommand(['--help']), expectedResult)
    assert.deepEqual(runCommand(['-h']), expectedResult)
    assert.deepEqual(runCommand([]), expectedResult)
  })

  it('shows the version of the package', () => {
    const result = runCommand(['--version'])

    assert.equal(result.exitCode, 0)
    assert.match(result.output, /^\d+\.\d+\.\d+\n$/)
  })

  it('fails on an unknown command and names it', () => {
    const result = runCommand(['serch'])

    assert.equal(result.exitCode, 1)
    assert.equal(result.output, '')
    assert.match(result.errorOutput, /Unknown command: serch/)
  })

  it('fails on an unknown option without a stack trace', () => {
    const result = runCommand(['--colour'])

    assert.equal(result.exitCode, 1)
    assert.match(result.errorOutput, /--colour/)
    assert.doesNotMatch(result.errorOutput, /\n\s+at /)
  })
})
