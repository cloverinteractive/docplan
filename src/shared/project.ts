// The project docplan works on: its root folder and its settings.

import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { readTextFile } from './readTextFile.js'

export const SETTINGS_FILE = 'docplan.config.json'

const ROOT_MARKERS = [SETTINGS_FILE, '.git']

/** A short file of rules that every session loads, and the folder with the detailed ones it links to. */
export type RuleSet = {
  readonly core: string
  readonly folder: string
  readonly maxLines: number
}

export type Settings = {
  /** Single documents to index, relative to the root. */
  readonly files: readonly string[]
  /** Folders whose markdown is indexed, subfolders included. */
  readonly folders: readonly string[]
  /**
   * Where documents go, by the part of the project they are about, such as { "web": "web/docs" }. "." is for
   * what concerns the whole project. They are indexed too: `folders` includes them.
   */
  readonly docsFolders: Readonly<Record<string, string>>
  readonly plansFolder: string
  /** The branches that finished work is merged into. */
  readonly mainBranches: readonly string[]
  /** Groups of words that mean the same in this project. Searching for one also finds the others. */
  readonly synonyms: readonly (readonly string[])[]
  /** The file with the questions of `docplan benchmark`. */
  readonly questionsFile: string
  /** The header fields every document must have. */
  readonly documentFields: readonly string[]
  /** The ones an open plan must have as well. */
  readonly planFields: readonly string[]
  /** Documents that need no header. */
  readonly withoutHeader: readonly string[]
  readonly rules: readonly RuleSet[]
  /** Whether searches and document reads are written down, on this computer only. */
  readonly recordUsage: boolean
}

export type Project = {
  readonly root: string
  readonly settings: Settings
}

export const DEFAULT_SETTINGS: Settings = {
  files: ['README.md'],
  folders: ['docs', 'agents'],
  docsFolders: {},
  plansFolder: 'docs/plans',
  // One that doesn't exist is skipped.
  mainBranches: ['main', 'master'],
  synonyms: [],
  questionsFile: 'docplan.questions.json',
  documentFields: ['title', 'summary', 'agent', 'agent_version', 'model', 'updated'],
  planFields: ['status', 'branch', 'suggested_model'],
  // Read by people first, on GitHub, where a header shows as a table above the title.
  withoutHeader: ['README.md'],
  rules: [{ core: 'AGENTS.md', folder: 'agents', maxLines: 200 }],
  recordUsage: true,
}

// Lets an editor find a schema; docplan itself doesn't read it.
const IGNORED_SETTINGS = ['$schema']

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTextList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isListOfTextLists(value: unknown): value is readonly (readonly string[])[] {
  return Array.isArray(value) && value.every((item) => isTextList(item))
}

function isRuleSet(value: unknown): value is RuleSet {
  return (
    isRecord(value) &&
    typeof value.core === 'string' &&
    typeof value.folder === 'string' &&
    typeof value.maxLines === 'number'
  )
}

function isRuleSetList(value: unknown): value is readonly RuleSet[] {
  return Array.isArray(value) && value.every((item) => isRuleSet(item))
}

/** Forward slashes, with no "./" at the start or "/" at the end, so paths compare as text. */
export function toCleanPath(path: string): string {
  return path
    .replaceAll('\\', '/')
    .replace(/^(\.\/)+/, '')
    .replace(/\/+$/, '')
}

function toSettingError(name: string, expected: string): Error {
  return new Error(`${SETTINGS_FILE}: "${name}" must be ${expected}.`)
}

function readTextList(
  values: Readonly<Record<string, unknown>>,
  name: 'files' | 'folders' | 'mainBranches' | 'withoutHeader' | 'documentFields' | 'planFields',
  expected: string,
) {
  const value = values[name] ?? DEFAULT_SETTINGS[name]

  if (!isTextList(value)) {
    throw toSettingError(name, expected)
  }

  return value
}

function readPathList(
  values: Readonly<Record<string, unknown>>,
  name: 'files' | 'folders' | 'withoutHeader',
) {
  return readTextList(values, name, 'a list of paths').map((path) => toCleanPath(path))
}

function readRules(values: Readonly<Record<string, unknown>>): readonly RuleSet[] {
  const rules = values.rules ?? DEFAULT_SETTINGS.rules

  if (!isRuleSetList(rules)) {
    throw toSettingError('rules', 'a list of { "core", "folder", "maxLines" }')
  }

  return rules.map(({ core, folder, maxLines }) => ({
    core: toCleanPath(core),
    folder: toCleanPath(folder),
    maxLines,
  }))
}

function readDocsFolders(values: Readonly<Record<string, unknown>>) {
  const docsFolders = values.docsFolders ?? DEFAULT_SETTINGS.docsFolders

  if (!isRecord(docsFolders)) {
    throw toSettingError('docsFolders', 'an object, such as { "web": "web/docs" }')
  }

  return Object.fromEntries(
    Object.entries(docsFolders).map(([area, folder]) => {
      if (typeof folder !== 'string' || toCleanPath(folder) === '') {
        throw toSettingError('docsFolders', 'an object, such as { "web": "web/docs" }')
      }

      return [toCleanPath(area), toCleanPath(folder)]
    }),
  )
}

function readPath(
  values: Readonly<Record<string, unknown>>,
  name: 'plansFolder' | 'questionsFile',
) {
  const value = values[name] ?? DEFAULT_SETTINGS[name]

  if (typeof value !== 'string' || toCleanPath(value) === '') {
    throw toSettingError(name, 'a path')
  }

  return toCleanPath(value)
}

/** Checks the settings and fills in the missing ones. A wrong or misspelled setting is an error. */
export function toSettings(values: unknown): Settings {
  if (!isRecord(values)) {
    throw new Error(`${SETTINGS_FILE} must hold an object.`)
  }

  const knownNames = [...Object.keys(DEFAULT_SETTINGS), ...IGNORED_SETTINGS]
  const unknownNames = Object.keys(values).filter((name) => !knownNames.includes(name))

  if (unknownNames.length > 0) {
    throw new Error(`${SETTINGS_FILE}: unknown setting ${unknownNames.join(', ')}.`)
  }

  const synonyms = values.synonyms ?? DEFAULT_SETTINGS.synonyms

  if (!isListOfTextLists(synonyms)) {
    throw toSettingError('synonyms', 'a list of word lists')
  }

  const recordUsage = values.recordUsage ?? DEFAULT_SETTINGS.recordUsage

  if (typeof recordUsage !== 'boolean') {
    throw toSettingError('recordUsage', 'true or false')
  }

  const docsFolders = readDocsFolders(values)
  const folders = [...readPathList(values, 'folders'), ...Object.values(docsFolders)]

  return {
    files: readPathList(values, 'files'),
    folders: [...new Set(folders)],
    docsFolders,
    plansFolder: readPath(values, 'plansFolder'),
    mainBranches: readTextList(values, 'mainBranches', 'a list of branch names'),
    synonyms: synonyms.map((group) => group.map((word) => word.toLowerCase())),
    questionsFile: readPath(values, 'questionsFile'),
    documentFields: readTextList(values, 'documentFields', 'a list of field names'),
    planFields: readTextList(values, 'planFields', 'a list of field names'),
    withoutHeader: readPathList(values, 'withoutHeader'),
    rules: readRules(values),
    recordUsage,
  }
}

/** The nearest folder, from the given one up, with a settings file or a git repository. */
export function findProjectRoot(startFolder: string): string | undefined {
  const folder = resolve(startFolder)

  if (ROOT_MARKERS.some((marker) => existsSync(join(folder, marker)))) {
    return folder
  }

  const parentFolder = dirname(folder)

  return parentFolder === folder ? undefined : findProjectRoot(parentFolder)
}

/** Reads a JSON file, and names the file when its JSON is broken. */
export function readJsonFile(root: string, path: string): unknown {
  const text = readTextFile(root, path)

  try {
    return JSON.parse(text)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)

    throw new Error(`${path} isn't valid JSON: ${reason}`, { cause: error })
  }
}

export function openProject(startFolder: string): Project {
  const root = findProjectRoot(startFolder)

  if (root === undefined) {
    throw new Error(`No project found: no folder from here up has ${ROOT_MARKERS.join(' or ')}.`)
  }

  const hasSettingsFile = existsSync(join(root, SETTINGS_FILE))

  return {
    root,
    settings: hasSettingsFile ? toSettings(readJsonFile(root, SETTINGS_FILE)) : DEFAULT_SETTINGS,
  }
}
