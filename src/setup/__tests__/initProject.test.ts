import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject, writeProjectFile } from '../../shared/__tests__/temporaryProject.js'

const CLAUDE_SETTINGS = '.claude/settings.json'

const EXISTING_SETTINGS = {
  permissions: { allow: ['Bash(npm test)'] },
  hooks: {
    PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: './log.sh' }] }],
    Stop: [{ hooks: [{ type: 'command', command: './bell.sh' }] }],
  },
}

function readProjectFile(root: string, path: string): string {
  return readFileSync(join(root, path), 'utf8')
}

/** Every file of the project with its text, to compare the project before and after a command. */
function readAllFiles(root: string): Readonly<Record<string, string>> {
  const paths = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))

  return Object.fromEntries(paths.map((path) => [path, readFileSync(path, 'utf8')]))
}

describe('docplan init', () => {
  it('only shows the changes until it is asked to write them', (test) => {
    const root = createProject(test, { 'package.json': '{}', 'README.md': '# Shop' })
    const filesBefore = readAllFiles(root)
    const { output } = runCommand(['init'], root)

    assert.match(output, /^Create docplan\.config\.json:$/m)
    assert.match(output, /^Create \.claude\/settings\.json:$/m)
    assert.match(output, /^Create AGENTS\.md:$/m)
    assert.match(output, /docplan init --write/)
    assert.deepEqual(readAllFiles(root), filesBefore)
  })

  it('keeps the line ends of Windows, and then has nothing left to change', (test) => {
    const root = createProject(test, { 'AGENTS.md': '# Rules\r\n\r\nBe kind.\r\n' })

    runCommand(['init', '--write'], root)

    assert.doesNotMatch(readProjectFile(root, 'AGENTS.md'), /[^\r]\n/)
    assert.match(runCommand(['init'], root).output, /^docplan is already set up/)
  })

  it('sets up an empty project that then passes its own check', (test) => {
    const root = createProject(test, {})
    const { output } = runCommand(['init', '--write'], root)

    assert.match(output, /^Wrote docplan\.config\.json, \.claude\/settings\.json, AGENTS\.md/)
    assert.equal(readProjectFile(root, 'CLAUDE.md'), '@AGENTS.md\n')
    assert.equal(runCommand(['check'], root).errorOutput, '')
  })

  it('indexes the documents at the root, and asks for a header only where there is one', (test) => {
    const root = createProject(test, {
      'README.md': '# Shop',
      'DESIGN.md': '---\ntitle: Design\n---\n# Design',
      'CLAUDE.md': '# Rules',
    })

    runCommand(['init', '--write'], root)

    const settings: unknown = JSON.parse(readProjectFile(root, 'docplan.config.json'))

    assert.deepEqual(settings, {
      files: ['DESIGN.md', 'README.md'],
      folders: ['docs', 'agents'],
      plansFolder: 'docs/plans',
      withoutHeader: ['README.md'],
    })
  })

  it('keeps the hooks and settings that are there, and their indentation', (test) => {
    const root = createProject(test, {
      'package.json': '{}',
      [CLAUDE_SETTINGS]: JSON.stringify(EXISTING_SETTINGS, undefined, 4),
    })

    runCommand(['init', '--write'], root)

    const text = readProjectFile(root, CLAUDE_SETTINGS)

    const documentHook = {
      type: 'command',
      command: '"$CLAUDE_PROJECT_DIR/node_modules/.bin/docplan" hook document-saved',
      timeout: 10,
    }

    const readHook = {
      type: 'command',
      command: '"$CLAUDE_PROJECT_DIR/node_modules/.bin/docplan" hook document-read',
      timeout: 10,
      async: true,
    }

    const terminalHook = {
      ...readHook,
      command: '"$CLAUDE_PROJECT_DIR/node_modules/.bin/docplan" hook terminal-read',
    }

    const compactHook = {
      type: 'command',
      command: '"$CLAUDE_PROJECT_DIR/node_modules/.bin/docplan" hook after-compact',
      timeout: 10,
    }

    const sessionHook = {
      ...compactHook,
      command: '"$CLAUDE_PROJECT_DIR/node_modules/.bin/docplan" hook new-session',
    }

    assert.match(text, /^ {4}"permissions"/m)

    assert.deepEqual(JSON.parse(text), {
      permissions: EXISTING_SETTINGS.permissions,
      hooks: {
        PostToolUse: [
          ...EXISTING_SETTINGS.hooks.PostToolUse,
          { matcher: 'Write|Edit', hooks: [documentHook] },
          { matcher: 'Read', hooks: [readHook] },
          { matcher: 'Bash', hooks: [terminalHook] },
        ],
        Stop: EXISTING_SETTINGS.hooks.Stop,
        SessionStart: [
          { matcher: 'compact', hooks: [compactHook] },
          { matcher: 'startup|clear', hooks: [sessionHook] },
        ],
      },
    })
  })

  it('adds its section to the rules without touching them', (test) => {
    const root = createProject(test, { 'CLAUDE.md': '# My rules\n\nBe kind.\n' })

    runCommand(['init', '--write'], root)

    assert.match(
      readProjectFile(root, 'CLAUDE.md'),
      /^# My rules\n\nBe kind\.\n\n<!-- docplan:start/,
    )

    assert.equal(existsSync(join(root, 'AGENTS.md')), false)
  })

  it('changes nothing the second time', (test) => {
    const root = createProject(test, { 'package.json': '{}', 'AGENTS.md': '# Rules' })

    runCommand(['init', '--write'], root)

    const filesBefore = readAllFiles(root)

    assert.match(runCommand(['init', '--write'], root).output, /already set up/)
    assert.deepEqual(readAllFiles(root), filesBefore)
  })

  it('brings an old section up to date and keeps the text around it', (test) => {
    const root = createProject(test, {
      'AGENTS.md': 'Before\n<!-- docplan:start -->\nold\n<!-- docplan:end -->\nAfter\n',
    })

    runCommand(['init', '--write'], root)

    const text = readProjectFile(root, 'AGENTS.md')

    assert.match(
      text,
      /^Before\n<!-- docplan:start -->\n\n## Finding[\s\S]*docplan:end -->\nAfter\n$/,
    )

    assert.doesNotMatch(text, /\nold\n/)
  })

  it('adds starter rules that pass the check, also after a plain init', (test) => {
    const root = createProject(test, { 'package.json': '{}' })

    runCommand(['init', '--write'], root)

    assert.match(runCommand(['init', '--starter'], root).output, /docplan init --starter --write/)
    assert.equal(existsSync(join(root, 'agents')), false)
    assert.match(runCommand(['init', '--starter', '--write'], root).output, /marked TODO/)

    const rules = readProjectFile(root, 'AGENTS.md')

    assert.match(rules, /agents\/structure\.md[\s\S]*docplan:start[\s\S]*docplan:end/)
    assert.match(readProjectFile(root, 'agents/testing.md'), /^updated: \d{4}-\d{2}-\d{2}$/m)
    assert.equal(runCommand(['check'], root).errorOutput, '')
    assert.match(runCommand(['init', '--write'], root).output, /already set up/)
  })

  it('keeps a document that has the name of a starter one', (test) => {
    const document = '---\ntitle: Ours\n---\n# Ours\n'
    const root = createProject(test, { 'docs/architecture.md': document })

    runCommand(['init', '--starter', '--write'], root)

    assert.equal(readProjectFile(root, 'docs/architecture.md'), document)
    assert.equal(existsSync(join(root, 'agents/structure.md')), true)
  })

  it("doesn't mix the starter with rules that are there", (test) => {
    for (const rulesFile of ['AGENTS.md', 'CLAUDE.md']) {
      const root = createProject(test, { [rulesFile]: '# My rules\n\nBe kind.\n' })
      const filesBefore = readAllFiles(root)
      const result = runCommand(['init', '--starter', '--write'], root)

      assert.equal(result.exitCode, 1)
      assert.match(result.errorOutput, /has its own rules.*Nothing was written.*guide\.md/)
      assert.deepEqual(readAllFiles(root), filesBefore)
    }
  })

  it("writes nothing at all when Claude's settings are broken", (test) => {
    const root = createProject(test, { 'package.json': '{}' })

    for (const brokenText of [
      '{ "hooks": ',
      '{ "hooks": [] }',
      '{ "hooks": { "PostToolUse": 1 } }',
    ]) {
      writeProjectFile(root, CLAUDE_SETTINGS, brokenText)

      const filesBefore = readAllFiles(root)
      const result = runCommand(['init', '--write'], root)

      assert.equal(result.exitCode, 1)
      assert.match(result.errorOutput, /settings\.json can't be changed: .*Nothing was written/)
      assert.deepEqual(readAllFiles(root), filesBefore)
    }
  })
})
