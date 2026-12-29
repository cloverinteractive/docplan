import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../runCommand.js'
import { createProject } from '../shared/__tests__/temporaryProject.js'

const COMPLETE_DOCUMENT = `---
title: Forms
summary: How forms are sent
agent: Claude Code
agent_version: 2.1.356
model: claude-opus-5-6
updated: 2026-12-22
---
# Forms
Text.`

const PROJECT_FILES = {
  'docplan.config.json': '{}',
  'AGENTS.md': '# Rules',
  'README.md': '# Shop',
  'docs/forms.md': COMPLETE_DOCUMENT,
  'docs/plans/01-forms.md': COMPLETE_DOCUMENT,
  'src/notes.md': '# Not indexed',
}

type SavedDocument = {
  readonly root: string
  readonly path: string
  readonly model?: string
  readonly toolName?: 'Write' | 'Edit'
  readonly newText?: string
}

function saveDocument({ root, path, model, toolName = 'Write', newText }: SavedDocument): string {
  const hookInput = {
    model,
    tool_name: toolName,
    tool_input: { file_path: join(root, path), new_string: newText },
  }

  const result = runCommand(['hook', 'document-saved'], root, () => JSON.stringify(hookInput))

  assert.equal(result.exitCode, 0)

  return result.output
}

describe('docplan hook document-saved', () => {
  it('says nothing about a complete document written by the model it names', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.equal(saveDocument({ root, path: 'docs/forms.md', model: 'claude-opus-5-6' }), '')
  })

  it('asks for the fields that a plan is missing', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const output = saveDocument({ root, path: 'docs/plans/01-forms.md' })

    assert.match(output, /"decision":"block"/)
    assert.match(output, /missing \\"status\\"; missing \\"branch\\"/)
  })

  it('reports the wrong model after writing the file or its model line, not after a small edit', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const document = { root, path: 'docs/forms.md', model: 'claude-sonnet-5-6' }

    assert.match(saveDocument(document), /this session runs \\"claude-sonnet-5-6\\"/)

    assert.match(
      saveDocument({ ...document, toolName: 'Edit', newText: 'model: claude-opus-5-6' }),
      /this session runs/,
    )

    assert.equal(saveDocument({ ...document, toolName: 'Edit', newText: 'A typo fixed.' }), '')
  })

  it('checks only that the model is there when Claude Code does not send it', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.equal(saveDocument({ root, path: 'docs/forms.md' }), '')
  })

  it('ignores files that are not indexed or need no header, and files that are gone', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.equal(saveDocument({ root, path: 'src/notes.md' }), '')
    assert.equal(saveDocument({ root, path: 'README.md' }), '')
    assert.equal(saveDocument({ root, path: 'docs/gone.md' }), '')
  })

  it('never fails on input it does not understand', (test) => {
    const root = createProject(test, PROJECT_FILES)

    for (const inputText of ['', 'not json', '[]', 'null', '{"tool_input":3}']) {
      assert.deepEqual(
        runCommand(['hook', 'document-saved'], root, () => inputText),
        { exitCode: 0, output: '', errorOutput: '' },
      )
    }
  })
})

describe('docplan hook after-compact', () => {
  it('names the rule files to read again, when the project has them', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const rootWithoutRules = createProject(test, { 'docplan.config.json': '{}' })

    assert.match(runCommand(['hook', 'after-compact'], root).output, /agents\/.*AGENTS\.md says/)

    assert.doesNotMatch(
      runCommand(['hook', 'after-compact'], rootWithoutRules).output,
      /AGENTS\.md/,
    )
  })
})

describe('docplan check', () => {
  it('fails with one line per problem', (test) => {
    const result = runCommand(['check'], createProject(test, PROJECT_FILES))

    assert.equal(result.exitCode, 1)
    assert.match(result.errorOutput, /^- docs\/plans\/01-forms\.md: missing "status"\.$/m)
  })

  it('passes when everything is in order', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/forms.md': COMPLETE_DOCUMENT,
    })

    assert.equal(runCommand(['check'], root).exitCode, 0)
  })
})
