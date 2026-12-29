// Sets up docplan in a project: its settings, Claude Code's hooks and the instructions for agents.
// Everything is worked out before anything is written, so an error leaves the project as it was.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isNodeProject, toCommandPrefix, toHookPrefix } from '../shared/commandPrefix.js'
import { toDateText } from '../shared/dateText.js'
import { DEFAULT_SETTINGS, findProjectRoot, openProject, SETTINGS_FILE } from '../shared/project.js'
import type { Settings } from '../shared/project.js'
import { findBodyStart } from '../shared/sections.js'
import { MARKDOWN_EXTENSION } from '../shared/sources.js'
import { addHooks, CLAUDE_SETTINGS_FILE } from './claudeSettings.js'
import { addInstructions, toInstructions } from './instructions.js'
import { GUIDE_URL, readStarterFile, STARTER_DOCUMENTS } from './starter.js'

const PACKAGE_NAME = '@cloverinteractive/docplan'
const AGENTS_FILE = 'AGENTS.md'
const CLAUDE_FILE = 'CLAUDE.md'
const CLAUDE_TEXT = `@${AGENTS_FILE}\n`

export type InitOptions = {
  readonly shouldWrite: boolean
  /** Also adds the starter rules and documents. */
  readonly hasStarter: boolean
}

type FileChange = {
  readonly path: string
  /** The whole file after the change. */
  readonly text: string
  /** What to show: the new file, or only what is added to it. */
  readonly preview: string
}

/** The rules of a project that has none: only docplan's own section. */
function toEmptyRules(instructions: string): string {
  return `# Rules\n\n${instructions}\n`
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
function toInstructionChanges(root: string, instructions: string): readonly FileChange[] {
  const existingFile = [AGENTS_FILE, CLAUDE_FILE].find((path) => existsSync(join(root, path)))

  if (existingFile === undefined) {
    return [
      { path: AGENTS_FILE, text: toEmptyRules(instructions), preview: instructions },
      { path: CLAUDE_FILE, text: CLAUDE_TEXT, preview: CLAUDE_TEXT },
    ]
  }

  const currentText = readText(root, existingFile) ?? ''
  const newText = addInstructions(currentText, instructions)

  return newText === currentText
    ? []
    : [{ path: existingFile, text: newText, preview: instructions }]
}

/** Whether the project has rules of its own, besides what a plain init writes. */
function hasOwnRules(root: string, instructions: string): boolean {
  const agentsText = readText(root, AGENTS_FILE)
  const claudeText = readText(root, CLAUDE_FILE)

  const hasAgentsRules =
    agentsText !== undefined &&
    addInstructions(agentsText, instructions) !== toEmptyRules(instructions)

  const hasClaudeRules = claudeText !== undefined && claudeText.trim() !== CLAUDE_TEXT.trim()

  return hasAgentsRules || hasClaudeRules
}

/** The starter rules and documents, without the ones that are there already. */
function toStarterChanges(root: string, instructions: string): readonly FileChange[] {
  if (hasOwnRules(root, instructions)) {
    throw new Error(
      `This project has its own rules, and --starter doesn't mix with them. Nothing was written. Run docplan init without it, and see how to split the rules you have: ${GUIDE_URL}`,
    )
  }

  const date = toDateText(new Date())
  const rulesText = addInstructions(readStarterFile(AGENTS_FILE, date), instructions)

  const newFiles = [
    { path: CLAUDE_FILE, text: CLAUDE_TEXT },
    ...STARTER_DOCUMENTS.map((path) => ({ path, text: readStarterFile(path, date) })),
  ].filter(({ path }) => !existsSync(join(root, path)))

  return [{ path: AGENTS_FILE, text: rulesText }, ...newFiles].map(({ path, text }) => ({
    path,
    text,
    preview: text,
  }))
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

function toNextSteps(root: string, hasStarter: boolean): string {
  const prefix = toCommandPrefix(root)
  const isInstalled = existsSync(join(root, 'node_modules', '.bin', 'docplan'))

  const steps = [
    ...(isNodeProject(root) && !isInstalled ? [`npm install --save-dev ${PACKAGE_NAME}`] : []),
    ...(hasStarter ? ['Fill in the lines marked TODO in the new files, or delete them'] : []),
    `${prefix} check             see which documents need a header`,
    `${prefix} plan new <title>  write the first plan`,
  ]

  return ['Next:', ...steps.map((step) => `  ${step}`), ''].join('\n')
}

/** Shows what setting up docplan changes, and writes it only when asked to. */
export function initProject(startFolder: string, { shouldWrite, hasStarter }: InitOptions): string {
  const root = findProjectRoot(startFolder) ?? startFolder

  const settings = existsSync(join(root, SETTINGS_FILE))
    ? openProject(root).settings
    : DEFAULT_SETTINGS

  const instructions = toInstructions(toCommandPrefix(root), settings.plansFolder)

  const changes = [
    ...toSettingsChanges(root),
    ...toHookChanges(root),
    ...(hasStarter
      ? toStarterChanges(root, instructions)
      : toInstructionChanges(root, instructions)),
  ]

  if (changes.length === 0) {
    return `docplan is already set up in ${root}.\n`
  }

  if (!shouldWrite) {
    const changeTexts = changes.map((change) => toChangeText(root, change))

    return [
      `In ${root}, docplan init would:\n`,
      ...changeTexts,
      `Nothing was written. To do it: docplan init ${hasStarter ? '--starter ' : ''}--write\n`,
    ].join('\n')
  }

  for (const change of changes) {
    writeChange(root, change)
  }

  const paths = changes.map(({ path }) => path).join(', ')

  return `Wrote ${paths} in ${root}.\n\n${toNextSteps(root, hasStarter)}`
}
