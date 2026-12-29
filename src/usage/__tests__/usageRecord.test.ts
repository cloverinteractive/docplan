import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject } from '../../shared/__tests__/temporaryProject.js'
import { readRows } from '../../shared/sqlite.js'
import { toUsagePath } from '../usageRecord.js'

const PROJECT_FILES = {
  'docplan.config.json': '{}',
  'docs/forms.md': '# Forms\nIntro.\n## Sending\nA form goes to the server.\n',
  'docs/plans/01-forms.md':
    '---\nstatus: in-progress\nbranch: features/forms\n---\n# Plan\nText.\n',
  'src/notes.md': '# Not indexed\n',
}

type ReadInput = {
  readonly root: string
  readonly path: string
  readonly offset?: number
  readonly limit?: number
}

function readDocument({ root, path, offset, limit }: ReadInput) {
  const hookInput = {
    session_id: 'session-1',
    tool_name: 'Read',
    tool_input: { file_path: join(root, path), offset, limit },
  }

  return runCommand(['hook', 'document-read'], root, () => JSON.stringify(hookInput))
}

function readSearches(root: string): readonly unknown[] {
  return readRows(
    toUsagePath(root),
    'SELECT plan, question, path_prefix, is_full, hits, output_tokens > 0 AS hasOutput FROM searches',
  )
}

function readDocumentReads(root: string): readonly unknown[] {
  return readRows(
    toUsagePath(root),
    'SELECT session, path, start_line, end_line, is_whole, read_tokens, whole_tokens FROM document_reads',
  )
}

describe('the record of searches', () => {
  it('keeps what was searched and found, also when that was nothing', (test) => {
    const root = createProject(test, PROJECT_FILES)

    runCommand(['search', 'sending', "it's", '--full', '--path', 'docs/f'], root)
    runCommand(['search', 'zebra'], root)

    assert.deepEqual(readSearches(root), [
      {
        plan: '',
        question: "sending it's",
        path_prefix: 'docs/f',
        is_full: 1,
        hits: '[{"path":"docs/forms.md","startLine":3,"endLine":4,"wholeTokens":14}]',
        hasOutput: 1,
      },
      { plan: '', question: 'zebra', path_prefix: '', is_full: 0, hits: '[]', hasOutput: 1 },
    ])
  })

  it('names the plan of the current branch, and its status', (test) => {
    const root = createProject(test, PROJECT_FILES)

    execFileSync('git', ['init', '--quiet', '--initial-branch', 'features/forms'], { cwd: root })
    runCommand(['search', 'sending'], root)

    assert.deepEqual(readRows(toUsagePath(root), 'SELECT plan, plan_status FROM searches'), [
      { plan: '01-forms', plan_status: 'in-progress' },
    ])
  })

  it("finds the plan by its task, when the branch's name has it", (test) => {
    const root = createProject(test, {
      ...PROJECT_FILES,
      'docs/plans/02-task.md': '---\nstatus: ready\ntask: ABC-12\n---\n# Plan\nText.\n',
    })

    execFileSync('git', ['init', '--quiet', '--initial-branch', 'abc-12-sending'], { cwd: root })
    runCommand(['search', 'sending'], root)

    assert.deepEqual(readRows(toUsagePath(root), 'SELECT plan FROM searches'), [
      { plan: '02-task' },
    ])
  })

  it('writes nothing when the project turns it off', (test) => {
    const root = createProject(test, {
      ...PROJECT_FILES,
      'docplan.config.json': '{ "recordUsage": false }',
    })

    runCommand(['search', 'sending'], root)
    readDocument({ root, path: 'docs/forms.md' })

    assert.equal(existsSync(toUsagePath(root)), false)
  })

  it('never gets in the way of the search', (test) => {
    const root = createProject(test, PROJECT_FILES)

    // A folder where the file should be: SQLite can't open it.
    mkdirSync(toUsagePath(root), { recursive: true })

    const result = runCommand(['search', 'sending'], root)

    assert.equal(result.exitCode, 0)
    assert.match(result.output, /^docs\/forms\.md:3-4/)
  })
})

describe('docplan hook document-read', () => {
  it('tells a whole read from a partial one, and measures both', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const wholeTokens = Math.ceil(PROJECT_FILES['docs/forms.md'].length / 4)
    const read = { session: 'session-1', path: 'docs/forms.md', whole_tokens: wholeTokens }

    readDocument({ root, path: 'docs/forms.md' })
    readDocument({ root, path: 'docs/forms.md', offset: 1, limit: 2000 })
    readDocument({ root, path: 'docs/forms.md', offset: 3, limit: 1 })

    assert.deepEqual(readDocumentReads(root), [
      { ...read, start_line: 1, end_line: 4, is_whole: 1, read_tokens: wholeTokens },
      { ...read, start_line: 1, end_line: 4, is_whole: 1, read_tokens: wholeTokens },
      // "## Sending"
      { ...read, start_line: 3, end_line: 3, is_whole: 0, read_tokens: 3 },
    ])
  })

  it('keeps the documents a terminal command reads, and never the command', (test) => {
    const root = createProject(test, PROJECT_FILES)

    const hookInput = {
      session_id: 'session-1',
      cwd: join(root, 'docs'),
      tool_input: { command: 'SECRET=1; cat forms.md' },
    }

    runCommand(['hook', 'terminal-read'], root, () => JSON.stringify(hookInput))

    assert.deepEqual(readRows(toUsagePath(root), 'SELECT session, path FROM terminal_reads'), [
      { session: 'session-1', path: 'docs/forms.md' },
    ])

    assert.doesNotMatch(readFileSync(toUsagePath(root), 'latin1'), /SECRET/)
  })

  it('hides the record from git, even before the first search', (test) => {
    const root = createProject(test, PROJECT_FILES)

    readDocument({ root, path: 'docs/forms.md' })
    assert.equal(readFileSync(join(root, '.docplan/.gitignore'), 'utf8'), '*\n')
  })

  it('ignores other files, projects without docplan, and input it does not understand', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const otherRoot = createProject(test, { '.git/HEAD': '', 'README.md': '# Other' })
    const nothing = { exitCode: 0, output: '', errorOutput: '' }

    assert.deepEqual(readDocument({ root, path: 'src/notes.md' }), nothing)
    assert.deepEqual(readDocument({ root, path: 'docs/gone.md' }), nothing)
    assert.deepEqual(readDocument({ root: otherRoot, path: 'README.md' }), nothing)

    assert.deepEqual(
      runCommand(['hook', 'document-read'], root, () => '[3]'),
      nothing,
    )

    assert.equal(existsSync(join(root, '.docplan')), false)
    assert.equal(existsSync(join(otherRoot, '.docplan')), false)
  })
})
