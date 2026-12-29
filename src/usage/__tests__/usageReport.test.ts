import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject } from '../../shared/__tests__/temporaryProject.js'
import { toUsagePath } from '../usageRecord.js'

const PROJECT_FILES = {
  'docplan.config.json': '{}',
  'AGENTS.md': '# Rules\n',
  'agents/testing.md': '# Testing\nTest it.\n',
  'docs/forms.md': `# Forms\n${'Intro.\n'.repeat(200)}## Sending\nA form goes to the server.\n`,
}

const SESSION = 'session-1'

function readDocument(root: string, path: string, limit?: number): void {
  const hookInput = {
    session_id: SESSION,
    tool_input: { file_path: join(root, path), offset: limit && 202, limit },
  }

  runCommand(['hook', 'document-read'], root, () => JSON.stringify(hookInput))
}

describe('docplan usage', () => {
  // Each test file runs in its own process.
  beforeEach(() => {
    process.env.CLAUDE_CODE_SESSION_ID = SESSION
  })

  it('reports the searches, the reads and what they saved', (test) => {
    const root = createProject(test, {
      ...PROJECT_FILES,
      'docplan.config.json': '{ "folders": ["docs", "agents"] }',
    })

    runCommand(['search', 'questionnaire'], root)
    runCommand(['search', 'sending'], root)
    readDocument(root, 'docs/forms.md', 2)
    readDocument(root, 'agents/testing.md')

    const { output, exitCode } = runCommand(['usage'], root)

    assert.equal(exitCode, 0)

    assert.match(
      output,
      /^Plan {5}Searches {2}Doc reads \(partial\) {2}Tokens {2}Whole docs {2}Saved$/m,
    )

    assert.match(output, /^No plan +2 +1 \(1\) +\d+ +\d+ +\d+%$/m)
    assert.match(output, /^After a search: 1 nothing read, 1 read at the lines found\.$/m)
    assert.match(output, /^Reads of rule files: 1, again in the same session: 0, /m)
    assert.match(output, /is an estimate/)
    // What was searched is only shown when asked.
    assert.doesNotMatch(output, /questionnaire/)

    assert.match(
      runCommand(['usage', '--missed'], root).output,
      /"questionnaire", then "sending" found docs\/forms\.md/,
    )

    assert.match(
      runCommand(['usage', '--sessions'], root).output,
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} session- +2 /m,
    )
  })

  it('reports the searches of an agent that says nothing else', (test) => {
    const root = createProject(test, PROJECT_FILES)

    process.env.CLAUDE_CODE_SESSION_ID = ''
    runCommand(['search', 'sending'], root)

    const { output } = runCommand(['usage', '--sessions'], root)

    assert.match(output, /^\d{4}-\d{2}-\d{2} +1 +0 \(0\) +\d+ +- +-$/m)
    assert.match(output, /After a search: 1 not known\./)
  })

  it('says how to start when nothing was recorded, and creates nothing', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.match(runCommand(['usage'], root).output, /Nothing recorded yet.*init --write/)
    assert.equal(existsSync(toUsagePath(root)), false)
  })

  it('leaves out what happened before a day, and rejects what is not one', (test) => {
    const root = createProject(test, PROJECT_FILES)

    runCommand(['search', 'sending'], root)

    assert.match(runCommand(['usage', '--since', '2020-01-01'], root).output, /No plan/)

    assert.match(
      runCommand(['usage', '--since', '9999-01-01'], root).output,
      /Nothing recorded since/,
    )

    for (const wrongDay of ['yesterday', '2026-02-30', '2026-1-5', '']) {
      assert.match(
        runCommand(['usage', '--since', wrongDay], root).errorOutput,
        /--since must be a day/,
      )
    }
  })
})
