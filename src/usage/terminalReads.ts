// Finds the documents that a terminal command reads, such as `cat docs/forms.md`. It understands the usual
// commands and not all of the shell: what it doesn't recognize isn't counted.

import { posix, relative, resolve, sep } from 'node:path'
import type { Project } from '../shared/project.js'
import { findSources, MARKDOWN_EXTENSION } from '../shared/sources.js'

const SEARCH_PROGRAMS: ReadonlySet<string> = new Set(['egrep', 'fgrep', 'grep', 'rg'])

const READ_PROGRAMS: ReadonlySet<string> = new Set([
  ...SEARCH_PROGRAMS,
  ...['awk', 'bat', 'cat', 'head', 'less', 'more', 'nl', 'sed', 'tail'],
])

// Quoted text, what separates two commands, a redirection to a file, or a plain word.
const TOKEN_PATTERN = /"([^"]*)"|'([^']*)'|([|;&\n()]+)|(>+\s*[^\s|;&()]*)|([^\s|;&<>"'()]+)/g

type TerminalUse = {
  readonly command: string
  /** Where the command runs. */
  readonly folder: string
}

/** The words of each command in a line, without the files it writes to. */
function toCommands(commandLine: string): readonly (readonly string[])[] {
  const commands: string[][] = [[]]

  for (const [, doubleQuoted, singleQuoted, separator, , word] of commandLine.matchAll(
    TOKEN_PATTERN,
  )) {
    const text = doubleQuoted ?? singleQuoted ?? word

    if (separator !== undefined) {
      commands.push([])
    } else if (text !== undefined) {
      commands.at(-1)?.push(text)
    }
  }

  return commands
}

function isEditing(program: string, words: readonly string[]): boolean {
  return program === 'sed' && words.some((word) => word.startsWith('-i'))
}

/**
 * The documents a command reads, and the folders of documents that it searches, which end in "/". Paths
 * are relative to the project root, each one once.
 */
export function findTerminalReads(
  project: Project,
  { command, folder }: TerminalUse,
): readonly string[] {
  const sources = new Set(findSources(project))
  const paths = new Set<string>()
  let currentFolder = folder

  const isDocumentFolder = (path: string) =>
    !path.endsWith(MARKDOWN_EXTENSION) &&
    project.settings.folders.some(
      (documentFolder) => path === documentFolder || path.startsWith(`${documentFolder}/`),
    )

  for (const [program = '', ...words] of toCommands(command)) {
    if (program === 'cd') {
      currentFolder = resolve(currentFolder, words[0] ?? '')
      continue
    }

    if (!READ_PROGRAMS.has(program) || isEditing(program, words)) {
      continue
    }

    for (const word of words) {
      const path = relative(project.root, resolve(currentFolder, word)).split(sep).join(posix.sep)

      if (sources.has(path)) {
        paths.add(path)
      } else if (SEARCH_PROGRAMS.has(program) && isDocumentFolder(path)) {
        paths.add(`${path}/`)
      }
    }
  }

  return [...paths]
}
