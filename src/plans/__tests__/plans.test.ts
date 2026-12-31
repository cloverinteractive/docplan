import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject } from '../../shared/__tests__/temporaryProject.js'
import { readMergeState } from '../archivePlans.js'
import { toList } from '../plans.js'

const PLAN = {
  name: '01-forms',
  status: 'built',
  branch: '',
  pullRequest: '',
  tasks: [],
  dependencies: [],
  docs: '',
}

/** Runs git without the settings of whoever runs the tests: no signing, no hooks. */
function runGit(root: string, ...gitArguments: readonly string[]): void {
  execFileSync('git', gitArguments, {
    cwd: root,
    stdio: 'pipe',
    env: {
      ...process.env,
      // A file that doesn't exist: git on Windows can't open Node's `devNull`.
      GIT_CONFIG_GLOBAL: join(root, 'no-git-config'),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  })
}

function commit(root: string, message: string): void {
  runGit(root, 'commit', '--allow-empty', '-m', message)
}

function toPlanText(...fields: readonly string[]): string {
  return ['---', ...fields, '---', '# Plan', 'Text.'].join('\n')
}

describe('toList', () => {
  it('reads a list with commas, and one written as in YAML', () => {
    assert.deepEqual(toList('02, 03'), ['02', '03'])
    assert.deepEqual(toList(`[02, '03', "04"]`), ['02', '03', '04'])
    assert.deepEqual(toList('[]'), [])
    assert.deepEqual(toList(undefined), [])
  })
})

describe('readMergeState', () => {
  it('finds a pull request by its number, whatever the status, and not by a longer number', () => {
    const plan = { ...PLAN, status: 'in-progress', pullRequest: '23' }

    assert.equal(readMergeState(plan, ['Add the forms (#23)']), 'merged')
    assert.equal(readMergeState(plan, ['Merge pull request #23 from shop/forms']), 'merged')
    assert.equal(readMergeState(plan, ['Add the forms (#123)']), 'open')
  })

  it('finds a branch in a merge commit, and not one that only ends the same', () => {
    const plan = { ...PLAN, branch: 'forms' }

    assert.equal(readMergeState(plan, ["Merge branch 'forms' into main"]), 'merged')
    assert.equal(readMergeState(plan, ['Merge pull request #2 from shop/forms']), 'merged')
    assert.equal(readMergeState(plan, ["Merge branch 'old-forms'"]), 'open')
  })

  it('does not take merging main into the branch for merging the branch', () => {
    const plan = { ...PLAN, branch: 'forms' }

    assert.equal(readMergeState(plan, ["Merge branch 'main' into forms"]), 'open')
  })

  it('asks for the built status when only a shared branch or a task was merged', () => {
    const subjects = ["Merge branch 'rework'", 'ABC-12: add the forms']

    assert.equal(
      readMergeState({ ...PLAN, status: 'draft', branch: 'rework' }, subjects),
      'merged-but-not-built',
    )

    assert.equal(
      readMergeState({ ...PLAN, status: 'in-progress', tasks: ['ABC-12'] }, subjects),
      'merged-but-not-built',
    )
  })

  it('needs every task, each as a whole id', () => {
    const subjects = ['ABC-12: add the forms']

    assert.equal(readMergeState({ ...PLAN, tasks: ['abc-12'] }, subjects), 'merged')

    assert.equal(
      readMergeState({ ...PLAN, tasks: ['ABC-12'] }, [
        'Merge pull request #2 from shop/abc-12-contact-form',
      ]),
      'merged',
    )

    assert.equal(readMergeState({ ...PLAN, tasks: ['ABC-1'] }, subjects), 'open')
    assert.equal(readMergeState({ ...PLAN, tasks: ['ABC-12', 'ABC-13'] }, subjects), 'open')
  })
})

describe('docplan plan', () => {
  it('takes plans from open to archived in a real repository', (test) => {
    const root = createProject(test, {
      'docs/plans/01-squashed.md': toPlanText('status: built', 'pr: 7'),
      'docs/plans/01-squashed.pr.md': 'What changed',
      'docs/plans/02-merged.md': toPlanText(
        'status: built',
        'branch: features/merged',
        'docs: none',
      ),
      'docs/plans/03-task.md': toPlanText('status: built', 'task: ABC-12'),
      'docs/plans/04-shared.md': toPlanText('status: draft', 'branch: features/merged'),
      'docs/plans/05-open.md': toPlanText('status: ready', 'depends_on: 01, 04, 99'),
    })

    runGit(root, 'init', '-b', 'main')
    commit(root, 'Start')

    assert.match(
      runCommand(['plan', 'list'], root).output,
      /^05-open {2}\[ready\] {2}waits for 01-squashed, 04-shared, 99 \(not found\)$/m,
    )

    assert.equal(runCommand(['plan', 'archive'], root).output, '')

    runGit(root, 'switch', '-c', 'features/merged')
    commit(root, 'Work')
    runGit(root, 'switch', 'main')
    runGit(root, 'merge', '--no-ff', '--no-edit', 'features/merged')
    commit(root, 'Add the squashed work (#7)')
    commit(root, 'ABC-12 Add the task')

    const dryRun = runCommand(['plan', 'archive', '--dry-run'], root).output

    assert.match(dryRun, /^Would move 01-squashed\.md and 01-squashed\.pr\.md to docs\/plans\/done/)
    assert.ok(existsSync(join(root, 'docs/plans/01-squashed.md')))

    const { output } = runCommand(['plan', 'archive'], root)

    assert.match(output, /^Moved 02-merged\.md/m)
    // Only for the plans that don't say where their knowledge went.
    assert.doesNotMatch(output, /to-docs 02-merged/)
    assert.match(output, /^Moved 03-task\.md.*\n {2}No document has .* plan to-docs 03-task$/m)
    assert.match(output, /^04-shared has merged work, but its status is "draft"/m)
    assert.ok(existsSync(join(root, 'docs/plans/done/01-squashed.pr.md')))

    assert.equal(
      runCommand(['plan', 'list'], root).output,
      '04-shared  [draft]  features/merged\n05-open  [ready]  waits for 04-shared, 99 (not found)\n',
    )
  })

  it('never replaces an archived plan', (test) => {
    const root = createProject(test, {
      'docs/plans/01-forms.md': toPlanText('status: built', 'pr: 7'),
      'docs/plans/done/01-forms.md': '# The first one',
    })

    runGit(root, 'init', '-b', 'main')
    commit(root, 'Add the forms (#7)')

    assert.match(runCommand(['plan', 'archive'], root).output, /already has 01-forms\.md/)
    assert.ok(existsSync(join(root, 'docs/plans/01-forms.md')))
  })

  it('says so when it cannot read the main branch', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{ "mainBranches": ["trunk"] }',
      'docs/plans/01-forms.md': toPlanText('status: built'),
    })

    const result = runCommand(['plan', 'archive'], root)

    assert.equal(result.exitCode, 1)
    assert.match(result.errorOutput, /Can't read the history of trunk/)
  })

  it('creates a plan, and explains itself when the command is incomplete', (test) => {
    const root = createProject(test, { 'docplan.config.json': '{}' })

    assert.match(
      runCommand(['plan', 'new', 'Contact form', '--branch', 'features/contact'], root).output,
      /^Created docs\/plans\/01-contact-form\.md.* write the questions that people will ask/,
    )

    assert.match(
      runCommand(['plan', 'list'], root).output,
      /^01-contact-form {2}\[draft\] {2}features\/contact$/m,
    )

    assert.match(runCommand(['plan'], root).errorOutput, /plan archive or plan to-docs/)
  })
})
