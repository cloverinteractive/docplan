// What would help in how the project is set up: its hooks, its instructions for agents and its settings.

import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { findProjectProblems } from '../checks/checkProject.js'
import { addHooks, CLAUDE_SETTINGS_FILE } from '../setup/claudeSettings.js'
import { hasOldInstructions, toInstructions } from '../setup/instructions.js'
import {
  isInstalled,
  isNodeProject,
  toCommandPrefix,
  toHookPrefix,
} from '../shared/commandPrefix.js'
import type { Project } from '../shared/project.js'
import { SETTINGS_FILE, toCleanPath } from '../shared/project.js'
import { readTextFile } from '../shared/readTextFile.js'
import {
  findMarkdownIn,
  findSources,
  isRuleFile,
  PLAN_TEMPLATE_FILE,
  toDoneFolder,
} from '../shared/sources.js'
import { toCountText, toItemsText } from './suggestion.js'
import type { Suggestion } from './suggestion.js'

// Every session loads them, so they don't need the search.
const AGENT_FILES = ['AGENTS.md', 'CLAUDE.md']

const SEARCH_PATTERN = /\bdocplan\b["'`]?\s+search\b/
const PATH_PATTERN = /[\p{L}\p{N}_@./-]+/gu

function readText(root: string, path: string): string {
  return existsSync(join(root, path)) ? readTextFile(root, path) : ''
}

/** What `init` would do, for the person to look at first: it can add more than what is missing. */
function toInitAction(root: string): string {
  return `Run "${toCommandPrefix(root)} init" to see what it would change, and again with --write to do it.`
}

export function suggestInstall({ root }: Project): readonly Suggestion[] {
  return isNodeProject(root) && !isInstalled(root)
    ? [
        {
          found: "docplan isn't installed in this project.",
          reason: 'The commands and hooks that init writes run the installed one, so they fail.',
          action: 'Run "npm install", or "npm install --save-dev @cloverinteractive/docplan".',
        },
      ]
    : []
}

export function suggestHooks({ root }: Project): readonly Suggestion[] {
  const isUsingClaude = ['.claude', 'CLAUDE.md'].some((path) => existsSync(join(root, path)))

  if (!isUsingClaude) {
    return []
  }

  const settingsText = readText(root, CLAUDE_SETTINGS_FILE)

  try {
    const { addedCommands } = addHooks(settingsText || undefined, toHookPrefix(root))
    const names = addedCommands.map((command) => command.split(' ').at(-1) ?? '')

    return names.length === 0
      ? []
      : [
          {
            found: `${CLAUDE_SETTINGS_FILE} lacks ${toCountText(names.length, 'hook')}: ${names.join(', ')}.`,
            reason: 'The hooks record what Claude Code reads, and remind it of headers and rules.',
            action: toInitAction(root),
          },
        ]
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)

    return [
      {
        found: `${CLAUDE_SETTINGS_FILE} can't be read: ${reason}.`,
        reason: "Claude Code's hooks may not run.",
        action: 'Fix the file, and run doctor again.',
      },
    ]
  }
}

/** The files that every session loads and the core of each set of rules, when they exist. */
function findInstructionFiles({ root, settings }: Project): readonly string[] {
  return [...new Set([...AGENT_FILES, ...settings.rules.map(({ core }) => core)])].filter((path) =>
    existsSync(join(root, path)),
  )
}

export function suggestInstructions(project: Project): readonly Suggestion[] {
  const { root } = project

  const isTold = findInstructionFiles(project).some((path) =>
    SEARCH_PATTERN.test(readText(root, path)),
  )

  return isTold
    ? []
    : [
        {
          found: 'No AGENTS.md or CLAUDE.md tells agents to run "docplan search".',
          reason:
            'Agents only use what they are told about. Without it, they open whole documents.',
          action: toInitAction(root),
        },
      ]
}

/** After an update, the instructions of the earlier version are still there until init changes them. */
export function suggestNewInstructions({ root, settings }: Project): readonly Suggestion[] {
  const instructions = toInstructions(toCommandPrefix(root), settings.plansFolder)

  // Only the first one that exists: it is the one that init changes.
  const path = AGENT_FILES.find((name) => existsSync(join(root, name)))

  return path === undefined || !hasOldInstructions(readText(root, path), instructions)
    ? []
    : [
        {
          found: `docplan's section in ${path} isn't the one of this version.`,
          reason: 'Agents search the way it says, and each version improves it.',
          action: toInitAction(root),
        },
      ]
}

/** A path and all the folders it is in:"docs/a/b.md", "docs/a" and "docs". */
function toPathAndFolders(path: string): readonly string[] {
  const folder = posix.dirname(path)

  return folder === '.' ? [path] : [path, ...toPathAndFolders(folder)]
}

/** Whether a text names one of the documents or their folders, from its own folder or from the root. */
function hasDocumentName(
  text: string,
  folder: string,
  documentPaths: ReadonlySet<string>,
): boolean {
  return (text.match(PATH_PATTERN) ?? [])
    .filter((name) => name.includes('/') || name.endsWith('.md'))
    .flatMap((name) => [posix.join(folder, name), posix.normalize(name)])
    .some((path) => documentPaths.has(toCleanPath(path)))
}

/** Rules that send agents to the documents without saying how to find the right lines in them. */
export function suggestSearchInRules(project: Project): readonly Suggestion[] {
  const { root, settings } = project

  // Then the instructions are missing everywhere, which is a suggestion of its own.
  if (suggestInstructions(project).length > 0) {
    return []
  }

  const documentPaths = new Set(
    findSources(project)
      .filter((path) => !isRuleFile(project, path))
      .flatMap((path) => toPathAndFolders(path)),
  )

  const corePaths = settings.rules
    .map(({ core }) => core)
    .filter((core) => {
      const text = readText(root, core)

      return !SEARCH_PATTERN.test(text) && hasDocumentName(text, posix.dirname(core), documentPaths)
    })

  return corePaths.length === 0
    ? []
    : [
        {
          found: `Rules that name documents, but not the search: ${toItemsText(corePaths)}.`,
          reason: 'An agent that follows them opens the documents whole.',
          action: `Next to the documents they name, say to run \`${toCommandPrefix(root)} search "<the question>"\` first.`,
        },
      ]
}

export function suggestIndexing(project: Project): readonly Suggestion[] {
  const { root, settings } = project
  const sources = findSources(project)
  const templatePath = `${settings.plansFolder}/${PLAN_TEMPLATE_FILE}`

  const otherPaths = findMarkdownIn(root, '', toDoneFolder(settings.plansFolder)).filter(
    (path) =>
      !sources.includes(path) &&
      !AGENT_FILES.includes(posix.basename(path)) &&
      path !== templatePath,
  )

  if (otherPaths.length === 0) {
    return []
  }

  const countText = toCountText(otherPaths.length, 'markdown file')

  return [
    {
      found: `Not in the index: ${countText} (${toItemsText(otherPaths)}).`,
      reason: "A search never finds what isn't in it.",
      action: `Add the ones that agents need to "files" or "folders" in ${SETTINGS_FILE}.`,
    },
  ]
}

export function suggestCheck(project: Project): readonly Suggestion[] {
  const { length } = findProjectProblems(project)

  return length === 0
    ? []
    : [
        {
          found: `"check" finds ${toCountText(length, 'problem')} in the headers or the rule files.`,
          reason: 'It fails in CI, and agents rely on those headers and links.',
          action: `Run "${toCommandPrefix(project.root)} check" to see them.`,
        },
      ]
}
