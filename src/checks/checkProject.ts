import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findHeaderProblems } from '../shared/documentHeader.js'
import type { Project, RuleSet } from '../shared/project.js'
import { findMarkdownIn, findSources } from '../shared/sources.js'
import { findRuleProblems } from './ruleFiles.js'

function findProblemsInRules(root: string, ruleSet: RuleSet): readonly string[] {
  const corePath = join(root, ruleSet.core)

  return findRuleProblems({
    ruleSet,
    coreText: existsSync(corePath) ? readFileSync(corePath, 'utf8') : undefined,
    ruleFiles: findMarkdownIn(root, ruleSet.folder),
  })
}

/** Everything wrong with the project's rule files and document headers, one message per problem. */
export function findProjectProblems(project: Project): readonly string[] {
  const { root, settings } = project
  const ruleProblems = settings.rules.flatMap((ruleSet) => findProblemsInRules(root, ruleSet))

  const headerProblems = findSources(project).flatMap((path) =>
    findHeaderProblems(settings, path, readFileSync(join(root, path), 'utf8')).map(
      (problem) => `${path}: ${problem}.`,
    ),
  )

  return [...ruleProblems, ...headerProblems]
}
