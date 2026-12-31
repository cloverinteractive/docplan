import assert from 'node:assert/strict'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject, writeProjectFile } from '../../shared/__tests__/temporaryProject.js'
import { writeRows } from '../../shared/sqlite.js'
import { toUsagePath } from '../../usage/usageRecord.js'

const HEADER =
  '---\ntitle: Forms\nsummary: How they are sent\nkeywords: letter\nagent: a\nagent_version: 1\nmodel: m\nupdated: 2026-01-05\n---\n'

const LONG_TEXT = 'A form goes to the server.\n\n'.repeat(400)

const GOOD_PROJECT = {
  'AGENTS.md': '# Rules\nRun `docplan search "<words>"` before you open docs/.\n',
  'README.md': '# Shop\nHow to install it.\n',
  'docplan.config.json': '{}',
  'docplan.questions.json':
    '[{ "question": "how forms are sent", "path": "docs/forms.md", "heading": "Sending" }]',
  'docs/forms.md': `${HEADER}# Forms\n## Sending\nA form goes to the server.\n`,
}

function runDoctor(root: string): string {
  const { exitCode, output, errorOutput } = runCommand(['doctor', '--all'], root)

  assert.equal(errorOutput, '')
  assert.equal(exitCode, 0)

  return output
}

/** Records searches, or whole reads of a document, as real use does. */
function recordUse(
  root: string,
  uses: readonly { question?: string; isFull?: boolean; hits?: string; readPath?: string }[],
): void {
  // Creates the tables.
  runCommand(['search', 'zebra'], root)

  const time = Date.now() - uses.length * 1000

  writeRows(
    toUsagePath(root),
    '',
    uses.map(({ question = '', isFull = false, hits = '[]', readPath }, useIndex) => {
      const happenedAt = new Date(time + useIndex * 1000).toISOString()

      return readPath === undefined
        ? {
            sql: "INSERT INTO searches (happened_at, session, plan, plan_status, question, path_prefix, is_full, hits, output_tokens) VALUES (?, 's', '', '', ?, '', ?, ?, 100)",
            values: [happenedAt, question, isFull ? 1 : 0, hits],
          }
        : {
            sql: "INSERT INTO document_reads (happened_at, session, plan, plan_status, path, start_line, end_line, is_whole, read_tokens, whole_tokens) VALUES (?, 's', '', '', ?, 1, 900, 1, 3000, 3000)",
            values: [happenedAt, readPath],
          }
    }),
  )
}

describe('docplan doctor', () => {
  it('has nothing to suggest in a project that is set up well', (test) => {
    const root = createProject(test, GOOD_PROJECT)

    assert.equal(
      runDoctor(root),
      'docplan works here, with 2 documents in the index.\nNothing to suggest.\n',
    )
  })

  it('changes no file, besides the index', (test) => {
    const root = createProject(test, { ...GOOD_PROJECT, 'CLAUDE.md': '@AGENTS.md\n' })
    const namesBefore = readdirSync(root, { recursive: true })

    runDoctor(root)

    const namesAfter = readdirSync(root, { recursive: true })

    assert.deepEqual(
      namesAfter.filter((name) => !String(name).startsWith('.docplan')),
      namesBefore,
    )

    assert.equal(readFileSync(join(root, 'AGENTS.md'), 'utf8'), GOOD_PROJECT['AGENTS.md'])
  })

  it('shows the most useful suggestions, and counts the rest', (test) => {
    const root = createProject(test, {
      'package.json': '{}',
      'CLAUDE.md': '# Rules\n',
      'notes.md': '# Notes\nText.\n',
      'docplan.config.json': '{ "documentFields": [] }',
      'docs/forms.md': `# Forms\n${LONG_TEXT}`,
    })

    const { output } = runCommand(['doctor'], root)

    assert.match(output, /^1\. docplan isn't installed in this project\.$/m)
    assert.match(output, /^5\. /m)
    assert.doesNotMatch(output, /^6\. /m)
    assert.match(output, /^And 3 more suggestions\. To see all: npx --no -- docplan doctor --all$/m)
    assert.match(runDoctor(root), /^7\. There is no docplan\.questions\.json\.$/m)
  })

  it('fails only when docplan cannot work', (test) => {
    const root = createProject(test, { 'docplan.config.json': '{ "folder": [] }' })
    const { exitCode, errorOutput } = runCommand(['doctor'], root)

    assert.equal(exitCode, 1)
    assert.match(errorOutput, /unknown setting folder/)
  })

  it('says when no rules name the search, and points to init', (test) => {
    const root = createProject(test, { ...GOOD_PROJECT, 'AGENTS.md': '# Rules\nSee docs/.\n' })
    const output = runDoctor(root)

    assert.match(output, /No AGENTS\.md or CLAUDE\.md tells agents to run "docplan search"/)
    assert.match(output, /Run "docplan init"/)
    // One suggestion is enough for the same gap.
    assert.doesNotMatch(output, /Rules that name documents/)
  })

  it('notices the instructions of an earlier version, and not a formatter at work', (test) => {
    const root = createProject(test, { ...GOOD_PROJECT, 'AGENTS.md': '# Rules\n' })
    const agentsPath = join(root, 'AGENTS.md')

    runCommand(['init', '--write'], root)

    const instructions = readFileSync(agentsPath, 'utf8')

    writeProjectFile(root, 'AGENTS.md', instructions.replaceAll('\n  ', ' '))
    assert.doesNotMatch(runDoctor(root), /isn't the one of this version/)

    writeProjectFile(root, 'AGENTS.md', instructions.replace('without adding guesses', ''))
    assert.match(runDoctor(root), /^1\. docplan's section in AGENTS\.md isn't the one of this/m)
  })

  it('names the rules that send agents to documents without the search', (test) => {
    const rules = [
      { core: 'api/AGENTS.md', folder: 'api/agents', maxLines: 200 },
      { core: 'web/AGENTS.md', folder: 'web/agents', maxLines: 200 },
    ]

    const root = createProject(test, {
      ...GOOD_PROJECT,
      'docplan.config.json': JSON.stringify({ rules }),
      'api/AGENTS.md': '# Rules\nHow it works: `../docs/`.\n',
      'web/AGENTS.md': '# Rules\nKeep and/or simplify.\n',
    })

    assert.match(
      runDoctor(root),
      /^1\. Rules that name documents, but not the search: api\/AGENTS\.md\.$/m,
    )
  })

  it('names the hooks that are missing, only with Claude Code', (test) => {
    const root = createProject(test, { ...GOOD_PROJECT, 'CLAUDE.md': '@AGENTS.md\n' })

    assert.match(
      runDoctor(root),
      /lacks 5 hooks: document-saved, document-read, terminal-read, after-compact, new-session\./,
    )

    writeProjectFile(root, '.claude/settings.json', '{ broken')
    assert.match(runDoctor(root), /\.claude\/settings\.json can't be read/)

    rmSync(join(root, '.claude'), { recursive: true })
    rmSync(join(root, 'CLAUDE.md'))
    assert.match(runDoctor(root), /Nothing to suggest/)
  })

  it('lists the markdown that no setting covers', (test) => {
    const root = createProject(test, {
      ...GOOD_PROJECT,
      'guides/start.md': '# Start\nHere.\n',
      'guides/AGENTS.md': '# Rules\n',
      'node_modules/a/README.md': '# A\n',
      '.hidden/b.md': '# B\n',
      'docs/plans/_template.md': '# {{title}}\n',
      'docs/plans/done/01-old.md': '# Old\nText.\n',
    })

    assert.match(
      runDoctor(root),
      /^2\. Not in the index: 1 markdown file \(guides\/start\.md\)\.$/m,
    )

    // The archived plan isn't in the index on purpose, but what it knows should be.
    assert.match(runDoctor(root), /^1\. Finished plans that may know what no document says: 1\.$/m)
  })

  it('counts what check finds, and says when the questions are out of date', (test) => {
    const root = createProject(test, { ...GOOD_PROJECT, 'docs/forms.md': '# Forms\nText.\n' })
    const output = runDoctor(root)

    assert.match(output, /"check" finds 6 problems/)
    assert.match(output, /docplan\.questions\.json is out of date\./)
    // Already in what check finds.
    assert.doesNotMatch(output, /Without a "summary"/)
  })

  it('names long sections, and documents without keywords or a summary', (test) => {
    const root = createProject(test, {
      ...GOOD_PROJECT,
      'docplan.config.json': '{ "documentFields": [] }',
      'docs/long.md': `# Long\n${LONG_TEXT}`,
      'docs/README.md': '# Docs\nWhat is here.\n',
    })

    const output = runDoctor(root)

    assert.match(output, /^1\. Without "keywords": 1 long document \(docs\/long\.md\)\.$/m)
    assert.match(output, /^2\. Without a "summary": 1 document \(docs\/long\.md\)\.$/m)
    assert.match(output, /^3\. Long sections: docs\/long\.md:1-\d+ \(2,\d+ tokens\)\.$/m)
  })

  it('learns from real use, once there is enough of it', (test) => {
    const root = createProject(test, { ...GOOD_PROJECT, 'agents/testing.md': HEADER })

    writeProjectFile(root, 'AGENTS.md', `${GOOD_PROJECT['AGENTS.md']}[Tests](agents/testing.md)\n`)

    const reads = [
      ...Array.from({ length: 3 }, () => ({ readPath: 'docs/forms.md' })),
      ...Array.from({ length: 4 }, () => ({ readPath: 'agents/testing.md' })),
      ...Array.from({ length: 5 }, () => ({ readPath: 'docs/gone.md' })),
    ]

    recordUse(root, reads)
    assert.match(runDoctor(root), /Nothing to suggest/)

    const hits = '[{ "path": "docs/forms.md", "startLine": 1, "endLine": 9, "wholeTokens": 3000 }]'

    recordUse(
      root,
      Array.from({ length: 5 }, (_, pairIndex) => [
        { question: `form box${pairIndex}` },
        { question: `form ${pairIndex}`, isFull: true, hits },
        { question: `form again ${pairIndex}`, isFull: true, hits },
      ]).flat(),
    )

    const output = runDoctor(root)

    assert.match(output, /Recent searches that worked only with other words: 5\./)
    assert.match(output, /Searches with --full took \d\d% of what searches cost recently/)
    assert.match(output, /often open whole: docs\/forms\.md \(3 times\)\./)
    assert.match(output, /read again in the same session: agents\/testing\.md \(3 times\)\./)
  })
})
