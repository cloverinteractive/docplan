// Sets up docplan in a project: its settings, Claude Code's hooks and the instructions for agents.
// Everything is worked out before anything is written, so an error leaves the project as it was.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { addHooks, CLAUDE_SETTINGS_FILE } from './claudeSettings.js'
import { isNodeProject, toCommandPrefix, toHookPrefix } from './commandPrefix.js'
import { addInstructions, toInstructions } from './instructions.js'
import { DEFAULT_SETTINGS, findProjectRoot, openProject, SETTINGS_FILE } from './project.js'
import type { Settings } from './project.js'
import { findBodyStart } from './sections.js'
import { MARKDOWN_EXTENSION } from './sources.js'

const AGENTS_FILE = 'AGENTS.md'
const CLAUDE_FILE = 'CLAUDE.md'

type FileChange = {
  readonly path: string
  /** The whole file after the change. */
  readonly text: string
  /** What to show: the new file, or only what is added to it. */
  readonly preview: string
}

function readText(root: string, path: string): string | undefined {
  const fullPath = join(root, path)

  return existsSync(fullPath) ? readFileSync(fullPath, 'utf8') : undefined
}

/** The documents at the root. The files of rules are left out: every session loads them anyway. */
function findRootDocuments(root: string): readonly string[] {
  return readdirSync(root)
    .filter((name) => name.endsWith(MARKDOWN_EXTENSION))
    .filter((name) => name !== AGENTS_FILE && name !== CLAUDE_FILE)
    .toSorted()
}

function hasHeader(root: string, path: string): boolean {
  return findBodyStart((readText(root, path) ?? '').split('\n')) > 0
}

function toSettingsChanges(root: string): readonly FileChange[] {
  if (existsSync(join(root, SETTINGS_FILE))) {
    return []
  }

  const files = findRootDocuments(root)

  const settings: Partial<Settings> = {
    files,
    folders: DEFAULT_SETTINGS.folders,
    plansFolder: DEFAULT_SETTINGS.plansFolder,
    withoutHeader: files.filter((path) => !hasHeader(root, path)),
  }

  const text = `${JSON.stringify(settings, undefined, 2)}\n`

  return [{ path: SETTINGS_FILE, text, preview: text }]
}

function toHookChanges(root: string): readonly FileChange[] {
  try {
    const settingsText = readText(root, CLAUDE_SETTINGS_FILE)
    const { text, addedCommands } = addHooks(settingsText, toHookPrefix(root))

    if (addedCommands.length === 0) {
      return []
    }

    const preview = addedCommands.map((command) => `A hook that runs: ${command}`).join('\n')

    return [{ path: CLAUDE_SETTINGS_FILE, text, preview }]
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)

    throw new Error(`${CLAUDE_SETTINGS_FILE} can't be changed: ${reason}. Nothing was written.`, {
      cause: error,
    })
  }
}

/** Where the instructions go: the file of rules the project has, or a new one that Claude also reads. */
function toInstructionChanges(root: string, plansFolder: string): readonly FileChange[] {
  const instructions = toInstructions(toCommandPrefix(root), plansFolder)
  const existingFile = [AGENTS_FILE, CLAUDE_FILE].find((path) => existsSync(join(root, path)))

  if (existingFile === undefined) {
    const claudeText = `@${AGENTS_FILE}\n`

    return [
      { path: AGENTS_FILE, text: `# Rules\n\n${instructions}\n`, preview: instructions },
      { path: CLAUDE_FILE, text: claudeText, preview: claudeText },
    ]
  }

  const currentText = readText(root, existingFile) ?? ''
  const newText = addInstructions(currentText, instructions)

  return newText === currentText
    ? []
    : [{ path: existingFile, text: newText, preview: instructions }]
}

function toChangeText(root: string, { path, preview }: FileChange): string {
  const action = existsSync(join(root, path)) ? 'Change' : 'Create'
  const lines = preview.trimEnd().split('\n')

  return [`${action} ${path}:`, ...lines.map((line) => `    ${line}`.trimEnd()), ''].join('\n')
}

function writeChange(root: string, { path, text }: FileChange): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

function toNextSteps(root: string): string {
  const prefix = toCommandPrefix(root)
  const isInstalled = existsSync(join(root, 'node_modules', '.bin', 'docplan'))

  const steps = [
    ...(isNodeProject(root) && !isInstalled ? ['npm install --save-dev docplan'] : []),
    `${prefix} check             see which documents need a header`,
    `${prefix} plan new <title>  write the first plan`,
  ]

  return ['Next:', ...steps.map((step) => `  ${step}`), ''].join('\n')
}

/** Shows what setting up docplan changes, and writes it only when asked to. */
export function initProject(startFolder: string, shouldWrite: boolean): string {
  const root = findProjectRoot(startFolder) ?? startFolder

  const settings = existsSync(join(root, SETTINGS_FILE))
    ? openProject(root).settings
    : DEFAULT_SETTINGS

  const changes = [
    ...toSettingsChanges(root),
    ...toHookChanges(root),
    ...toInstructionChanges(root, settings.plansFolder),
  ]

  if (changes.length === 0) {
    return `docplan is already set up in ${root}.\n`
  }

  if (!shouldWrite) {
    const changeTexts = changes.map((change) => toChangeText(root, change))

    return [
      `In ${root}, docplan init would:\n`,
      ...changeTexts,
      'Nothing was written. To do it: docplan init --write\n',
    ].join('\n')
  }

  for (const change of changes) {
    writeChange(root, change)
  }

  return `Wrote ${changes.map(({ path }) => path).join(', ')} in ${root}.\n\n${toNextSteps(root)}`
}
