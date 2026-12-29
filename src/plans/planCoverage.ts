// How much of a finished plan the documents already say. Reading a plan and checking it against the code costs
// an agent thousands of tokens, which is wasted when the documents were updated along with the code.
//
// The sign is the code names in backticks, such as `PROPOSAL_OPEN`: when no document has them, what the plan
// says about them is probably nowhere else. It's a sign and not a proof, so an agent still decides.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { estimateTokens } from '../shared/estimateTokens.js'
import type { Project } from '../shared/project.js'
import { splitMarkdown } from '../shared/sections.js'
import { findSources, isPlanFile, isRuleFile } from '../shared/sources.js'

const FENCED_CODE_PATTERN = /^\s*(`{3,}|~{3,}).*?^\s*\1/gms
const BACKTICKS_PATTERN = /`([^`\n]+)`/g

// One word with a capital, a digit or a separator inside it. Paths and files aren't names: they move.
const CODE_NAME_PATTERN = /^(?=.{4,}$)(?=.+[A-Z_\d:-])[^\s/.…]+$/

// With fewer names, their share says nothing.
const FEWEST_NAMES = 5

// Measured with questions about finished plans: with 9% of the names missing, the search answered all of them,
// with 23% most of them, and with 76% half.
const COVERED_MISSING_SHARE = 0.25

const MOST_SECTIONS = 4

export type Document = { readonly path: string; readonly text: string }

export type PlanSectionLines = {
  readonly startLine: number
  readonly endLine: number
  readonly tokens: number
}

export type PlanCoverage = {
  readonly nameCount: number
  /** The code names that no document has. */
  readonly missingNames: readonly string[]
  /** From 0 to 1, and 0 without names. */
  readonly missingShare: number
  readonly isProbablyCovered: boolean
  /** The parts of the plan with the most missing names, in the plan's order. */
  readonly sections: readonly PlanSectionLines[]
  /** The documents that share the most names with the plan, the closest first. No rule files. */
  readonly relatedPaths: readonly string[]
}

/** The indexed documents and rule files, without the plans. */
export function readDocuments(project: Project): readonly Document[] {
  return findSources(project)
    .filter((path) => !isPlanFile(project, path))
    .map((path) => ({ path, text: readFileSync(join(project.root, path), 'utf8') }))
}

function toCodeNames(text: string): readonly string[] {
  const names = [...text.replaceAll(FENCED_CODE_PATTERN, '').matchAll(BACKTICKS_PATTERN)]
    .map((match) => match[1] ?? '')
    .filter((name) => CODE_NAME_PATTERN.test(name))

  return [...new Set(names)]
}

function findSectionsWith(
  path: string,
  text: string,
  names: readonly string[],
): readonly PlanSectionLines[] {
  return splitMarkdown(text, path)
    .map(({ body, startLine, endLine }) => ({
      startLine,
      endLine,
      tokens: estimateTokens(body),
      nameCount: toCodeNames(body).filter((name) => names.includes(name)).length,
    }))
    .filter(({ nameCount }) => nameCount > 0)
    .toSorted((first, second) => second.nameCount - first.nameCount)
    .slice(0, MOST_SECTIONS)
    .toSorted((first, second) => first.startLine - second.startLine)
    .map(({ startLine, endLine, tokens }) => ({ startLine, endLine, tokens }))
}

/** A name that few documents have says more about where a plan belongs than one that most have. */
function findRelatedPaths(
  project: Project,
  names: readonly string[],
  documents: readonly Document[],
): readonly string[] {
  const scores = new Map<string, number>()

  for (const name of names) {
    const owners = documents.filter(({ text }) => text.includes(name))

    for (const { path } of owners) {
      scores.set(path, (scores.get(path) ?? 0) + 1 / owners.length)
    }
  }

  return [...scores]
    .filter(([path]) => !isRuleFile(project, path))
    .toSorted(([, first], [, second]) => second - first)
    .map(([path]) => path)
}

export function measureCoverage(
  project: Project,
  plan: Document,
  documents: readonly Document[],
): PlanCoverage {
  const names = toCodeNames(plan.text)
  const missingNames = names.filter((name) => documents.every(({ text }) => !text.includes(name)))

  const missingShare = names.length === 0 ? 0 : missingNames.length / names.length

  return {
    nameCount: names.length,
    missingNames,
    missingShare,
    isProbablyCovered: names.length >= FEWEST_NAMES && missingShare < COVERED_MISSING_SHARE,
    sections: findSectionsWith(plan.path, plan.text, missingNames),
    relatedPaths: findRelatedPaths(project, names, documents),
  }
}
