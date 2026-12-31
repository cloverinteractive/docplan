import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const BIN_PATH = fileURLToPath(new URL('../bin.js', import.meta.url))

describe('the docplan program', () => {
  it('ends without an error when nobody reads its output any more', async () => {
    const program = spawn(process.execPath, [BIN_PATH, '--help'])
    let errorOutput = ''

    program.stderr.on('data', (text: Buffer) => {
      errorOutput += text.toString()
    })

    // As "docplan list | head" does.
    program.stdout.destroy()

    const [exitCode] = (await once(program, 'close')) as readonly unknown[]

    assert.equal(errorOutput, '')
    assert.equal(exitCode, 0)
  })
})
