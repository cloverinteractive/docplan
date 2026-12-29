import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../runCommand.js'
import { createProject, writeProjectFile } from '../shared/__tests__/temporaryProject.js'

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

  it('asks for the documents of a plan when it becomes built, and only then', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const path = 'docs/plans/01-forms.md'

    const builtPlan = COMPLETE_DOCUMENT.replace(
      '---\n#',
      'status: built\nbranch: features/forms\nsuggested_model: claude-opus-5-6\n---\n#',
    )

    writeProjectFile(root, path, builtPlan)

    const edit = { root, path, toolName: 'Edit' } as const

    assert.match(
      saveDocument({ ...edit, newText: 'status: built' }),
      /This plan is built\..*docplan plan to-docs 01-forms says how/,
    )

    assert.equal(saveDocument({ ...edit, newText: 'A typo fixed.' }), '')

    writeProjectFile(root, path, builtPlan.replace('---\n#', 'docs: docs/forms.md\n---\n#'))
    assert.equal(saveDocument({ ...edit, newText: 'status: built' }), '')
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

describe('docplan hook after-compact with a CLAUDE.md', () => {
  it('leaves out the rule files that Claude Code loads by itself', (test) => {
    const root = createProject(test, { ...PROJECT_FILES, 'CLAUDE.md': '# Rules\n\n@AGENTS.md\n' })
    const answer = () => runCommand(['hook', 'after-compact'], root).output

    assert.match(answer(), /Don't read AGENTS\.md yourself/)

    // Only names it, so nothing loads it.
    writeProjectFile(root, 'CLAUDE.md', 'Follow AGENTS.md.\n')
    assert.doesNotMatch(answer(), /yourself/)
  })
})

describe('docplan hook after-compact with a plan', () => {
  it("points to the phase of the branch's plan", (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/plans/01-forms.md': '---\nbranch: features/forms\n---\n# Plan\nText.\n',
    })

    const answer = () => runCommand(['hook', 'after-compact'], root).output

    assert.doesNotMatch(answer(), /plan show/)

    execFileSync('git', ['init', '--quiet', '--initial-branch', 'features/forms'], { cwd: root })
    assert.match(answer(), /plan is 01-forms: `docplan plan show` prints/)
  })
})

const PLAN_PATH = 'docs/plans/01-forms.md'

const PLAN_HEADER = COMPLETE_DOCUMENT.replace(
  '---\n# Forms\nText.',
  'status: in-progress\nbranch: features/forms\nsuggested_model: claude-opus-5-6\n---\n',
)

type PlanBoxes = {
  readonly layout: string
  readonly request: string
}

/** A plan with two phases. The first has one box ticked already. */
function toPlanText({ layout, request }: PlanBoxes): string {
  return `${PLAN_HEADER}# Plan

### 1. The form

- [x] Fields.
- [${layout}] Layout.

### 2. The request

- [${request}] Send it.
`
}

function editPlan(root: string, planText: string, oldText: string, newText: string): string {
  writeProjectFile(root, PLAN_PATH, planText)

  const hookInput = {
    tool_name: 'Edit',
    tool_input: { file_path: join(root, PLAN_PATH), old_string: oldText, new_string: newText },
  }

  return runCommand(['hook', 'document-saved'], root, () => JSON.stringify(hookInput)).output
}

describe('docplan hook document-saved with the phases of a plan', () => {
  it('asks for a new session when an edit ticks the last box of a phase', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const planText = toPlanText({ layout: 'x', request: ' ' })
    const output = editPlan(root, planText, '- [ ] Layout.', '- [x] Layout.')

    assert.match(output, /Phase \\"1\. The form\\" of 01-forms is done\./)
    assert.match(output, /type \/clear.*start \\"2\. The request\\" in a new session/)
  })

  it('says it once, not at each later edit of the plan', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const planText = toPlanText({ layout: 'x', request: ' ' })

    assert.equal(editPlan(root, planText, 'Send.', 'Send it.'), '')
  })

  it('says nothing while a box is open, or when no phase is left', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const openPhase = toPlanText({ layout: ' ', request: ' ' })
    const finishedPlan = toPlanText({ layout: 'x', request: 'x' })

    assert.equal(editPlan(root, openPhase, '- [ ] Fields.', '- [x] Fields.'), '')
    assert.equal(editPlan(root, finishedPlan, '- [ ] Send it.', '- [x] Send it.'), '')
  })

  it("doesn't guess which phase was edited when the new text is there twice", (test) => {
    const root = createProject(test, PROJECT_FILES)
    const planText = toPlanText({ layout: 'x', request: ' ' })

    assert.equal(editPlan(root, planText, '- [ ]', '- [x]'), '')
  })
})

describe('docplan hook new-session', () => {
  it("names the next phase of the branch's plan, and says nothing without one", (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      [PLAN_PATH]: toPlanText({ layout: 'x', request: ' ' }),
    })

    const answer = () => runCommand(['hook', 'new-session'], root).output

    assert.equal(answer(), '')

    execFileSync('git', ['init', '--quiet', '--initial-branch', 'features/forms'], { cwd: root })
    assert.match(answer(), /"hookEventName":"SessionStart"/)
    assert.match(answer(), /next phase is \\"2\. The request\\"\..*`docplan plan show`/)

    writeProjectFile(root, PLAN_PATH, toPlanText({ layout: 'x', request: 'x' }))
    assert.equal(answer(), '')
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
