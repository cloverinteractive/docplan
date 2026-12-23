// The project docplan works on: its root folder and its settings.

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

export const SETTINGS_FILE = 'docplan.config.json'

const ROOT_MARKERS = [SETTINGS_FILE, '.git']

export type Settings = {
  /** Single documents to index, relative to the root. */
  readonly files: readonly string[]
  /** Folders whose markdown is indexed, subfolders included. */
  readonly folders: readonly string[]
  readonly plansFolder: string
  /** Groups of words that mean the same in this project. Searching for one also finds the others. */
  readonly synonyms: readonly (readonly string[])[]
  /** The file with the questions of `docplan benchmark`. */
  readonly questionsFile: string
}

export type Project = {
  readonly root: string
  readonly settings: Settings
}

export const DEFAULT_SETTINGS: Settings = {
  files: ['README.md'],
  folders: ['docs', 'agents'],
  plansFolder: 'docs/plans',
  synonyms: [],
  questionsFile: 'docplan.questions.json',
}

// Lets an editor find a schema; docplan itself doesn't read it.
const IGNORED_SETTINGS = ['$schema']

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTextList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isListOfTextLists(value: unknown): value is readonly (readonly string[])[] {
  return Array.isArray(value) && value.every((item) => isTextList(item))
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

function readPathList(values: Readonly<Record<string, unknown>>, name: 'files' | 'folders') {
  const value = values[name] ?? DEFAULT_SETTINGS[name]

  if (!isTextList(value)) {
    throw toSettingError(name, 'a list of paths')
  }

  return value.map((path) => toCleanPath(path))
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

  return {
    files: readPathList(values, 'files'),
    folders: readPathList(values, 'folders'),
    plansFolder: readPath(values, 'plansFolder'),
    synonyms: synonyms.map((group) => group.map((word) => word.toLowerCase())),
    questionsFile: readPath(values, 'questionsFile'),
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
  const text = readFileSync(join(root, path), 'utf8')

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
