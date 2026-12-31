// What would make the documents easier to find. Plans and rule files are left out: they are read whole.

import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { checkQuestionsFile } from '../search/benchmark.js'
import { toCommandPrefix } from '../shared/commandPrefix.js'
import { estimateTokens } from '../shared/estimateTokens.js'
import type { Project } from '../shared/project.js'
import { readTextFile } from '../shared/readTextFile.js'
import { readHeader, splitMarkdown } from '../shared/sections.js'
import type { Header } from '../shared/sections.js'
import { findSources, isPlanFile, isRuleFile } from '../shared/sources.js'
import { toCountText, toItemsText } from './suggestion.js'
import type { Suggestion } from './suggestion.js'

/** From here on, reading a document whole costs more than a few searches. */
export const LONG_DOCUMENT_TOKENS = 2000

// About two of the parts that a search shows. A section that is a little longer than one is fine.
const LONG_SECTION_TOKENS = 1600

const README_FILE = 'README.md'

type ProjectDocument = {
  readonly path: string
  readonly text: string
  readonly header: Header
}

function readDocuments(project: Project): readonly ProjectDocument[] {
  return findSources(project)
    .filter((path) => !isPlanFile(project, path) && !isRuleFile(project, path))
    .map((path) => {
      const text = readTextFile(project.root, path)

      return { path, text, header: readHeader(text) }
    })
}

/** The documents that can have a header. In a README, GitHub would show it as a table above the title. */
function readDocumentsWithHeader(project: Project): readonly ProjectDocument[] {
  return readDocuments(project).filter(
    ({ path }) =>
      posix.basename(path) !== README_FILE && !project.settings.withoutHeader.includes(path),
  )
}

export function suggestShorterSections(project: Project): readonly Suggestion[] {
  const longSections = readDocuments(project)
    .flatMap(({ path, text }) => splitMarkdown(text, path))
    .map((section) => ({ ...section, tokens: estimateTokens(section.body) }))
    .filter(({ tokens }) => tokens > LONG_SECTION_TOKENS)
    .toSorted((first, second) => second.tokens - first.tokens)

  const sectionTexts = longSections.map(
    ({ path, startLine, endLine, tokens }) =>
      `${path}:${startLine}-${endLine} (${tokens.toLocaleString('en-US')} tokens)`,
  )

  return longSections.length === 0
    ? []
    : [
        {
          found: `Long sections: ${toItemsText(sectionTexts)}.`,
          reason:
            'A search shows only the part of a long section that matches best, which is usually enough.',
          action:
            'Split one only when searches show the wrong part of it: give that topic a heading of its own (#, ## or ###).',
        },
      ]
}

export function suggestKeywords(project: Project): readonly Suggestion[] {
  const documents = readDocumentsWithHeader(project)
  const hasKeywords = documents.some(({ header }) => header.keywords)

  const longPaths = documents
    .filter(({ text, header }) => !header.keywords && estimateTokens(text) > LONG_DOCUMENT_TOKENS)
    .toSorted((first, second) => second.text.length - first.text.length)
    .map(({ path }) => path)

  const countText = toCountText(longPaths.length, 'long document')

  return longPaths.length === 0
    ? []
    : [
        {
          found: hasKeywords
            ? `Without "keywords": ${countText} (${toItemsText(longPaths)}).`
            : `No document has "keywords", not even the long ones: ${toItemsText(longPaths)}.`,
          reason:
            "A search only finds the words that a document uses, and people don't always use those.",
          action:
            'Add "keywords" to their headers: words that people would search for and the text doesn\'t have.',
        },
      ]
}

export function suggestSummaries(project: Project): readonly Suggestion[] {
  // Then "check" reports them.
  if (project.settings.documentFields.includes('summary')) {
    return []
  }

  const paths = readDocumentsWithHeader(project)
    .filter(({ header }) => !header.summary)
    .map(({ path }) => path)

  return paths.length === 0
    ? []
    : [
        {
          found: `Without a "summary": ${toCountText(paths.length, 'document')} (${toItemsText(paths)}).`,
          reason:
            'It is what "docplan list" shows, so agents can choose a document without opening it.',
          action: 'Add a "summary" of one line to their headers.',
        },
      ]
}

/** Questions that can't be answered any more. */
export function suggestQuestionFixes(project: Project): readonly Suggestion[] {
  if (!existsSync(join(project.root, project.settings.questionsFile))) {
    return []
  }

  try {
    checkQuestionsFile(project)

    return []
  } catch (error) {
    const [message = ''] = (error instanceof Error ? error.message : String(error)).split('\n')

    return [
      {
        found: `${message.replace(/[.:]$/, '')}.`,
        reason: '"benchmark" stops until every question can be answered.',
        action: `Run "${toCommandPrefix(project.root)} benchmark" to see what to change.`,
      },
    ]
  }
}

export function suggestQuestions({ root, settings }: Project): readonly Suggestion[] {
  return existsSync(join(root, settings.questionsFile))
    ? []
    : [
        {
          found: `There is no ${settings.questionsFile}.`,
          reason:
            'With questions of your own, "benchmark" says which answers a search misses, and why.',
          action:
            'Write a few that people really ask, as a list of { "question", "path", "heading" }.',
        },
      ]
}
