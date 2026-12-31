import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject } from './temporaryProject.js'

const BYTE_ORDER_MARK = '\uFEFF'

describe('readTextFile', () => {
  it('reads files that a Windows editor started with a byte order mark', (test) => {
    const root = createProject(test, {
      'docplan.config.json': `${BYTE_ORDER_MARK}{}`,
      'docs/photos.md': `${BYTE_ORDER_MARK}---\ntitle: Photos\nsummary: Up to four pictures\n---\n# Photos\nText.`,
    })

    const { output, errorOutput } = runCommand(['list'], root)

    assert.equal(errorOutput, '')
    assert.match(output, /^docs\/photos\.md {2}Up to four pictures/)
  })
})
