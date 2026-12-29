// Keeps the rules an agent loads short: the core file stays under its limit and links to every detailed
// rule file, and every link leads to a file.

import { posix } from 'node:path'
import type { RuleSet } from '../shared/project.js'

const LINK_PATTERN = /\]\(([^)\s#]+\.md)(?:#[^)\s]*)?\)/g

type RuleFiles = {
  readonly ruleSet: RuleSet
  /** Undefined when the core file doesn't exist. */
  readonly coreText: string | undefined
  /** The markdown files in the rules folder, relative to the project root. */
  readonly ruleFiles: readonly string[]
}

/** What is wrong with a set of rule files, one message per problem. */
export function findRuleProblems({ ruleSet, coreText, ruleFiles }: RuleFiles): readonly string[] {
  const { core, folder, maxLines } = ruleSet

  if (coreText === undefined) {
    // A project without rule files is fine. Detailed rules that nothing points to aren't.
    return ruleFiles.length > 0 ? [`${folder}/ has rule files, but ${core} doesn't exist.`] : []
  }

  const lineCount = coreText.trimEnd().split('\n').length

  const linkedFiles = [...coreText.matchAll(LINK_PATTERN)]
    .map((match) => posix.join(posix.dirname(core), match[1] ?? ''))
    .filter((path) => path.startsWith(`${folder}/`))

  const sizeProblems =
    lineCount > maxLines
      ? [
          `${core} is ${lineCount} lines (limit ${maxLines}). Move detailed rules into a file in ${folder}/ and link to it.`,
        ]
      : []

  const unlinkedProblems = ruleFiles
    .filter((path) => !linkedFiles.includes(path))
    .map((path) => `${path} has no link in ${core}.`)

  const brokenLinkProblems = [...new Set(linkedFiles)]
    .filter((path) => !ruleFiles.includes(path))
    .map((path) => `${core} links to ${path}, which doesn't exist.`)

  return [...sizeProblems, ...unlinkedProblems, ...brokenLinkProblems]
}
