import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject, writeProjectFile } from '../../shared/__tests__/temporaryProject.js'

const PLAN = `---
status: in-progress
branch: features/forms
---
# Forms

A form that sends.

## Scope

Only one form.

## Phases

### 1. The page

- [x] Draw it.

### 2. The request

- [x] Send it.
- [ ] Say when it fails.

#### Errors

One line each.

### 3. The tests

- [ ] Write them.

## Risks

It could rain.
`

const PROJECT_FILES = { 'docplan.config.json': '{}', 'docs/plans/01-forms.md': PLAN }

describe('docplan plan show', () => {
  it('knows a phase by its word, whatever comes after the number', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/plans/01-forms.md':
        '---\nstatus: ready\n---\n# Forms\n## 3 ideas for later\n- [ ] Colors.\n## Phase 1 - The page\n- [x] Draw it.\n## Phase 2\n- [ ] Send it.',
    })

    const { output } = runCommand(['plan', 'show', '1'], root)

    assert.match(output, /^docs\/plans\/01-forms\.md:9-10\n## Phase 2\n- \[ \] Send it\./m)
  })

  it('prints the first phase that is not done, and only the lines of the rest', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const { output } = runCommand(['plan', 'show', '1'], root)

    assert.match(output, /^docs\/plans\/01-forms\.md {2}\[in-progress\]\n\n# Forms\n\nA form that/)
    assert.match(output, /next phase that isn't done:\n\ndocs\/plans\/01-forms\.md:19-26\n### 2\./)
    assert.match(output, /One line each\./)
    assert.match(output, /^ {2}15-17 {2}1\. The page {2}\[done\]$/m)
    assert.match(output, /^ {2}28-30 {2}3\. The tests$/m)
    assert.doesNotMatch(output, /Only one form|Write them|It could rain/)
  })

  it('knows the plan by the branch, or by being the only one in progress', (test) => {
    const root = createProject(test, {
      ...PROJECT_FILES,
      'docs/plans/02-other.md': PLAN.replace('features/forms', 'features/other'),
    })

    assert.match(
      runCommand(['plan', 'show'], root).errorOutput,
      /^No open plan is for this branch\. Say which one, .*\n- 01-forms\n- 02-other\n$/,
    )

    execFileSync('git', ['init', '--quiet', '--initial-branch', 'features/other'], { cwd: root })
    assert.match(runCommand(['plan', 'show'], root).output, /^docs\/plans\/02-other\.md/)

    assert.match(
      runCommand(['plan', 'show'], createProject(test, PROJECT_FILES)).output,
      /^docs\/plans\/01-forms\.md/,
    )
  })

  it('shows another phase when asked, and says when there is none', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.match(
      runCommand(['plan', 'show', '01-forms', '--phase', '3'], root).output,
      /The phase you asked for:\n\n.*\n### 3\. The tests\n\n- \[ \] Write them/,
    )

    assert.match(runCommand(['plan', 'show', '--phase', '9'], root).errorOutput, /has no phase 9/)
    assert.match(runCommand(['plan', 'show', '--phase', 'x'], root).errorOutput, /--phase must be/)
    assert.match(runCommand(['plan', 'show', '7'], root).errorOutput, /^No open plan is "7"\./)
  })

  it('goes past a phase that waits for a later one, until only that is left', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const doneRequest = PLAN.replace('- [ ] Say', '- [x] Say')

    writeProjectFile(root, 'docs/plans/01-forms.md', doneRequest.replace('[x] Draw', '[ ] Draw'))

    const { output } = runCommand(['plan', 'show', '1'], root)

    assert.match(output, /isn't done:\n\n.*\n### 3\. The tests/)
    assert.match(output, /1\. The page {2}\[not finished\]$/m)

    writeProjectFile(
      root,
      'docs/plans/01-forms.md',
      doneRequest.replace('[x] Draw', '[ ] Draw').replace('[ ] Write', '[x] Write'),
    )

    assert.match(runCommand(['plan', 'show', '1'], root).output, /isn't done:\n\n.*\n### 1\. The/)
  })

  it('understands the other ways to mark a phase', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/plans/01-forms.md':
        '---\nstatus: in-progress\n---\n# Forms\nText.\n## Phase 1: the page (done)\nDrawn.\n### A detail\nSmall.\n## Phase 2: the request\nSent.\n\n**Built, 2026-01-05.**\n## Phase 3: the tests\nWritten.\n\n**Done when:** they pass.\n',
    })

    assert.match(
      runCommand(['plan', 'show'], root).output,
      /isn't done:\n\n.*\n## Phase 3: the tests/,
    )
  })

  it("doesn't guess when nothing is marked, unless the plan hasn't started", (test) => {
    const root = createProject(test, PROJECT_FILES)

    const toUnmarked = (status: string) =>
      `---\nstatus: ${status}\n---\n# Forms\nText.\n### 1. One\nA.\n### 2. Two\nB.\n`

    writeProjectFile(root, 'docs/plans/01-forms.md', toUnmarked('in-progress'))
    assert.match(runCommand(['plan', 'show', '1'], root).output, /No phase says that it is done/)

    writeProjectFile(root, 'docs/plans/01-forms.md', toUnmarked('ready'))
    assert.match(runCommand(['plan', 'show', '1'], root).output, /isn't done:\n\n.*\n### 1\. One/)

    writeProjectFile(root, 'docs/plans/01-forms.md', PLAN.replaceAll('[ ]', '[x]'))
    assert.match(runCommand(['plan', 'show', '1'], root).output, /Every phase is done\./)

    writeProjectFile(root, 'docs/plans/01-forms.md', '# Forms\nText.\n## Notes\nB.\n')
    assert.match(runCommand(['plan', 'show', '1'], root).output, /has no numbered phases/)
  })

  it('finds the first phase right under a title without text', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/plans/01-forms.md':
        '---\nstatus: in-progress\n---\n# Forms\n\n### 1. One\n- [x] A.\n\n### 2. Two\n- [ ] B.\n',
    })

    const { output } = runCommand(['plan', 'show'], root)

    assert.match(output, /isn't done:\n\n.*\n### 2\. Two/)
    assert.match(output, /1\. One {2}\[done\]$/m)
  })

  it('counts the phase as read', (test) => {
    const root = createProject(test, PROJECT_FILES)

    runCommand(['plan', 'show'], root)
    assert.match(runCommand(['usage'], root).output, /^Reads of plans: 1, /m)
  })
})
