import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { findHeaderProblems } from '../shared/documentHeader.js'
import type { Project, RuleSet } from '../shared/project.js'
import { readTextFile } from '../shared/readTextFile.js'
import { findMarkdownIn, findSources } from '../shared/sources.js'
import { findRuleProblems } from './ruleFiles.js'

function findProblemsInRules(root: string, ruleSet: RuleSet): readonly string[] {
  return findRuleProblems({
    ruleSet,
    coreText: existsSync(join(root, ruleSet.core)) ? readTextFile(root, ruleSet.core) : undefined,
    ruleFiles: findMarkdownIn(root, ruleSet.folder),
  })
}

/** Everything wrong with the project's rule files and document headers, one message per problem. */
export function findProjectProblems(project: Project): readonly string[] {
  const { root, settings } = project
  const ruleProblems = settings.rules.flatMap((ruleSet) => findProblemsInRules(root, ruleSet))

  const headerProblems = findSources(project).flatMap((path) =>
    findHeaderProblems(settings, path, readTextFile(root, path)).map(
      (problem) => `${path}: ${problem}.`,
    ),
  )

  return [...ruleProblems, ...headerProblems]
}
