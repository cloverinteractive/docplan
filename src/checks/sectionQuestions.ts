// The question at the end of a section, which helps the search find it. One that brings up another section
// first doesn't help: it is too general, or both sections answer it.

import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { findSections } from '../search/findSections.js'
import { toMatchQuery } from '../search/matchQuery.js'
import { updateIndex } from '../search/sectionIndex.js'
import type { Project } from '../shared/project.js'
import { splitMarkdown } from '../shared/sections.js'
import type { Section } from '../shared/sections.js'
import { findSources, isPlanFile, isRuleFile } from '../shared/sources.js'

const PARAGRAPH_BREAK_PATTERN = /\n\s*\n/
const SENTENCE_BREAK_PATTERN = /(?<=[.!?])\s+/

// A list, a table, a quote, a heading or a code block. A list of questions is often what is still open.
const OTHER_BLOCK_PATTERN = /^\s*(?:[-*+>]\s|#+\s|\||\d+[.)]\s|```|~~~)/

/** The questions that a section's last paragraph starts with. An answer can follow them. */
export function readClosingQuestions(body: string): readonly string[] {
  const paragraph = body.split(PARAGRAPH_BREAK_PATTERN).at(-1) ?? ''

  if (OTHER_BLOCK_PATTERN.test(paragraph)) {
    return []
  }

  const sentences = paragraph.trim().replaceAll(/\s+/g, ' ').split(SENTENCE_BREAK_PATTERN)
  const answerIndex = sentences.findIndex((sentence) => !sentence.endsWith('?'))

  return answerIndex === -1 ? sentences : sentences.slice(0, answerIndex)
}

/** What is wrong with a question. Undefined when it finds its own section first. */
function findQuestionWarning(
  project: Project,
  { path, startLine }: Section,
  question: string,
): string | undefined {
  const matchQuery = toMatchQuery(question, project.settings.synonyms)

  if (matchQuery === '') {
    return `${path}:${startLine}: "${question}" only has words that the search ignores.`
  }

  const [firstHit] = findSections(project, { matchQuery, limit: 1, pathPrefix: '' })

  if (
    firstHit === undefined ||
    (firstHit.path === path && firstHit.sectionStartLine === startLine)
  ) {
    return undefined
  }

  const { path: firstPath, sectionStartLine, trail } = firstHit

  return `${path}:${startLine}: "${question}" finds ${firstPath}:${sectionStartLine} first (${trail}).`
}

/**
 * The questions in the documents that don't find their own section first. Plans are left out, since what they
 * describe may not exist yet, and so are rule files, which are read whole.
 */
export function findQuestionWarnings(project: Project): readonly string[] {
  const questions = findSources(project)
    .filter((path) => !isPlanFile(project, path) && !isRuleFile(project, path))
    // A template, such as _template.md.
    .filter((path) => !posix.basename(path).startsWith('_'))
    .flatMap((path) => splitMarkdown(readFileSync(join(project.root, path), 'utf8'), path))
    .flatMap((section) =>
      readClosingQuestions(section.body).map((question) => ({ section, question })),
    )

  if (questions.length === 0) {
    return []
  }

  try {
    updateIndex(project)
  } catch {
    // Such as a folder that can't be written to. The other checks don't need the index.
    return []
  }

  return questions
    .map(({ section, question }) => findQuestionWarning(project, section, question))
    .filter((warning) => warning !== undefined)
}
