import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject, writeProjectFile } from '../../shared/__tests__/temporaryProject.js'
import { writeRows } from '../../shared/sqlite.js'
import { toUsagePath } from '../usageRecord.js'

const PROJECT_FILES = {
  'docplan.config.json': '{}',
  'AGENTS.md': '# Rules\n',
  'agents/testing.md': '# Testing\nTest it.\n',
  'docs/about.md': '# About\nWho we are.\n',
  'docs/home.md': '# Home\nThe first page.\n',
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

    runCommand(['search', 'server questionnaire'], root)
    runCommand(['search', 'server sending'], root)
    readDocument(root, 'docs/forms.md', 2)
    readDocument(root, 'docs/home.md')
    readDocument(root, 'docs/about.md')
    readDocument(root, 'agents/testing.md')

    const { output, exitCode } = runCommand(['usage'], root)

    assert.equal(exitCode, 0)

    assert.match(
      output,
      /^Plan {5}Searches {2}Search tokens {2}Doc reads \(partial\) {2}Read tokens {2}Whole docs {2}Saved$/m,
    )

    assert.match(output, /^No plan +2 +\d+ +3 \(1\) +\d+ +\d+ +\d+%$/m)
    assert.match(output, /^After a search: 1 only what it printed, 1 read at the lines found\.$/m)
    assert.match(output, /^Reads of rule files: 1, again in the same session: 0, /m)
    assert.match(output, /is an estimate/)
    // What was searched is only shown when asked.
    assert.doesNotMatch(output, /questionnaire/)

    assert.match(
      runCommand(['usage', '--missed'], root).output,
      /"server questionnaire", then "server sending" found docs\/forms\.md/,
    )

    assert.match(
      runCommand(['usage', '--sessions'], root).output,
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} session- +2 /m,
    )
  })

  it('keeps plans and terminal commands out of the table, and still shows them', (test) => {
    const root = createProject(test, {
      ...PROJECT_FILES,
      'docs/plans/01-forms.md': '# Plan\nThe zebra form.\n',
    })

    const hookInput = {
      session_id: SESSION,
      cwd: root,
      tool_input: { command: 'cat docs/forms.md docs/plans/01-forms.md' },
    }

    runCommand(['search', 'zebra', '--full'], root)
    readDocument(root, 'docs/plans/01-forms.md')
    readDocument(root, 'docs/plans/01-forms.md')

    assert.equal(
      runCommand(['hook', 'terminal-read'], root, () => JSON.stringify(hookInput)).output,
      '',
    )

    const { output } = runCommand(['usage'], root)

    assert.match(output, /^No plan +1 +\d+ +0 \(0\) +0 +- +-$/m)
    assert.match(output, /^Searches with --full: 1, tokens: \d+\.$/m)
    assert.match(output, /^Reads of plans: 2, again in the same session: 1, tokens: \d+\. Not in/m)
    assert.match(output, /^Docs read or searched from the terminal: 1\. Not in/m)
  })

  it('leaves out the table when nothing belongs in it', (test) => {
    const root = createProject(test, { ...PROJECT_FILES, 'docs/plans/01-forms.md': '# Plan\n' })

    readDocument(root, 'docs/plans/01-forms.md')

    assert.match(runCommand(['usage'], root).output, /^Reads of plans: 1, /)
  })

  it('gives no percentage for a couple of documents, whatever it would be', (test) => {
    const root = createProject(test, PROJECT_FILES)

    readDocument(root, 'docs/forms.md', 2)
    readDocument(root, 'docs/home.md')

    assert.match(runCommand(['usage'], root).output, /^No plan +0 +0 +2 \(1\) +\d+ +\d+ +-$/m)
  })

  it('gives a range when a search printed text of documents that nobody opened', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const readSaved = () => /^No plan .* {2}(\S.*)$/m.exec(runCommand(['usage'], root).output)?.[1]

    runCommand(['search', 'sending'], root)
    runCommand(['search', 'home'], root)
    runCommand(['search', 'about'], root)
    assert.match(readSaved() ?? '', /^up to \d+%$/)

    readDocument(root, 'docs/home.md')
    readDocument(root, 'docs/about.md')
    readDocument(root, 'agents/testing.md')
    writeProjectFile(root, 'docs/team.md', '# Team\nThree people.\n')
    readDocument(root, 'docs/team.md')
    assert.match(readSaved() ?? '', /^-?\d+ to \d+%$/)
  })

  it('names the file when the record is damaged, and still searches', (test) => {
    const root = createProject(test, PROJECT_FILES)

    runCommand(['search', 'sending'], root)
    writeFileSync(toUsagePath(root), 'This is not a database.')

    assert.equal(runCommand(['search', 'sending'], root).exitCode, 0)
    assert.match(runCommand(['usage'], root).errorOutput, /usage\.db is damaged\. Delete it/)

    writeFileSync(toUsagePath(root), '')
    assert.match(runCommand(['usage'], root).output, /^Nothing recorded yet/)
  })

  it('reads a record from before terminal commands were in it', (test) => {
    const root = createProject(test, PROJECT_FILES)

    runCommand(['search', 'sending'], root)
    writeRows(toUsagePath(root), 'DROP TABLE terminal_reads;', [])

    assert.match(runCommand(['usage'], root).output, /^No plan +1 /m)
  })

  it('reports the searches of an agent that says nothing else', (test) => {
    const root = createProject(test, PROJECT_FILES)

    process.env.CLAUDE_CODE_SESSION_ID = ''
    runCommand(['search', 'sending'], root)

    const { output } = runCommand(['usage', '--sessions'], root)

    assert.match(output, /^\d{4}-\d{2}-\d{2} +1 +\d+ +0 \(0\) +0 +- +-$/m)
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
