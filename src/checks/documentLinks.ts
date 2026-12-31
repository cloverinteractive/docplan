// The links between documents that lead nowhere, such as after a document was split or a heading reworded.

import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import type { Project } from '../shared/project.js'
import { readTextFile } from '../shared/readTextFile.js'
import { findBodyStart, readOpenFence } from '../shared/sections.js'
import { findSources, isPlanFile, MARKDOWN_EXTENSION } from '../shared/sources.js'

// [text](target) or [text](target "title").
const LINK_PATTERN = /\]\(([^)\s]+)(?:\s+["'][^)]*)?\)/g
const INLINE_CODE_PATTERN = /(`+)[^`]+\1/g

// All six levels: GitHub gives each one an anchor, also the ones that aren't sections here.
const HEADING_PATTERN = /^ {0,3}#{1,6}\s+(.+?)(?:\s+#+)?\s*$/
const HTML_HEADING_PATTERN = /^\s*<h[1-6]\b[^>]*>(.+?)<\/h[1-6]>/i

// What a heading is written with, and doesn't show.
const LINK_IN_HEADING_PATTERN = /\[([^\]]*)\]\([^)]*\)/g
const HTML_TAG_PATTERN = /<[^>]*>/g
// "_new_", but not the "_" of "snake_case".
const UNDERSCORE_EMPHASIS_PATTERN = /(?<![\p{L}\p{N}])(_+)(\S|\S.*?\S)\1(?![\p{L}\p{N}])/gu
// In brackets, so that splitting by it keeps the code.
const CODE_IN_HEADING_PATTERN = /(`[^`]*`)/

const HTML_ANCHOR_PATTERN = /\b(?:id|name)=["']([^"']+)["']/g
const NOT_IN_ANCHOR_PATTERN = /[^\p{L}\p{M}\p{N}\s_-]/gu

// "https:", "mailto:" or "//".
const OUTSIDE_LINK_PATTERN = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i
// GitHub's links to lines, such as #L10-L20.
const LINES_ANCHOR_PATTERN = /^l\d+(?:-l\d+)?$/

type TextLine = {
  readonly line: string
  /** Counted from 1. */
  readonly lineNumber: number
}

type LinkTarget = {
  /** Relative to the project root. */
  readonly path: string
  /** Empty for a link to the whole document. */
  readonly anchor: string
}

/** The lines after the header, without code blocks: a link or a heading in an example isn't a real one. */
function readTextLines(text: string): readonly TextLine[] {
  const lines = text.split('\n')
  const bodyStart = findBodyStart(lines)
  const textLines: TextLine[] = []
  let openFence: string | undefined

  for (const [lineIndex, line] of lines.slice(bodyStart).entries()) {
    const wasInFence = openFence !== undefined

    openFence = readOpenFence(line, openFence)

    if (!wasInFence && openFence === undefined) {
      textLines.push({ line, lineNumber: bodyStart + lineIndex + 1 })
    }
  }

  return textLines
}

/** A heading as it is shown. In code, "<id>" and "_id_" are shown as they are. */
function toShownHeading(heading: string): string {
  return heading
    .replaceAll(LINK_IN_HEADING_PATTERN, '$1')
    .split(CODE_IN_HEADING_PATTERN)
    .map((part) =>
      part.startsWith('`')
        ? part
        : part.replaceAll(HTML_TAG_PATTERN, '').replaceAll(UNDERSCORE_EMPHASIS_PATTERN, '$2'),
    )
    .join('')
}

/** The anchor that GitHub gives a heading: "What others see (staff)" is "what-others-see-staff". */
function toAnchor(heading: string): string {
  return toShownHeading(heading)
    .trim()
    .toLowerCase()
    .replaceAll(NOT_IN_ANCHOR_PATTERN, '')
    .replaceAll(/\s/g, '-')
}

/** Everything in a document that a link can lead to. */
function readAnchors(text: string): ReadonlySet<string> {
  const lines = readTextLines(text).map(({ line }) => line)
  const headingCounts = new Map<string, number>()

  const headingAnchors = lines
    .map((line) => (HEADING_PATTERN.exec(line) ?? HTML_HEADING_PATTERN.exec(line))?.[1])
    .filter((heading) => heading !== undefined)
    .map((heading) => {
      const anchor = toAnchor(heading)
      const earlierCount = headingCounts.get(anchor) ?? 0

      headingCounts.set(anchor, earlierCount + 1)

      // GitHub numbers the headings that repeat: "errors", "errors-1", "errors-2".
      return earlierCount === 0 ? anchor : `${anchor}-${earlierCount}`
    })

  const htmlAnchors = lines.flatMap((line) =>
    [...line.matchAll(HTML_ANCHOR_PATTERN)].map((match) => (match[1] ?? '').toLowerCase()),
  )

  return new Set([...headingAnchors, ...htmlAnchors])
}

/** "a%20plan.md" as "a plan.md". A "%" that stands for nothing stays. */
function decodeLink(link: string): string {
  try {
    return decodeURIComponent(link)
  } catch {
    return link
  }
}

/** Where a link leads. Undefined when that isn't a document of the project. */
function toLinkTarget(path: string, link: string): LinkTarget | undefined {
  if (OUTSIDE_LINK_PATTERN.test(link)) {
    return undefined
  }

  const [file = '', anchor = ''] = link.split('#').map((part) => decodeLink(part))

  if (file === '') {
    return { path, anchor: anchor.toLowerCase() }
  }

  // As on GitHub, a link that starts with "/" is from the project's root.
  const targetPath = file.startsWith('/')
    ? posix.normalize(file.slice(1))
    : posix.join(posix.dirname(path), file)

  return targetPath.endsWith(MARKDOWN_EXTENSION) && !targetPath.startsWith('../')
    ? { path: targetPath, anchor: anchor.toLowerCase() }
    : undefined
}

/** What is wrong with a link of a document. Undefined when nothing is. */
function findLinkProblem(root: string, path: string, link: string): string | undefined {
  const target = toLinkTarget(path, link)

  if (target === undefined) {
    return undefined
  }

  if (!existsSync(join(root, target.path))) {
    return `${target.path} doesn't exist`
  }

  if (target.anchor === '' || LINES_ANCHOR_PATTERN.test(target.anchor)) {
    return undefined
  }

  return readAnchors(readTextFile(root, target.path)).has(target.anchor)
    ? undefined
    : `${target.path} has no heading for it`
}

/** The links in a line. One inside inline code is an example. */
function readLinks(line: string): readonly string[] {
  const text = line.replaceAll(INLINE_CODE_PATTERN, '')

  return [...text.matchAll(LINK_PATTERN)].map((match) => match[1] ?? '')
}

function findWarningsIn(root: string, path: string): readonly string[] {
  return readTextLines(readTextFile(root, path))
    .flatMap(({ line, lineNumber }) => readLinks(line).map((link) => ({ link, lineNumber })))
    .flatMap(({ link, lineNumber }) => {
      const problem = findLinkProblem(root, path, link)

      return problem === undefined ? [] : [`${path}:${lineNumber}: "${link}", but ${problem}.`]
    })
}

/**
 * The links to other documents, or to their headings, that lead nowhere. Plans are left out, since what they
 * link to may not exist yet, and so are templates, such as _template.md.
 */
export function findLinkWarnings(project: Project): readonly string[] {
  return findSources(project)
    .filter((path) => !isPlanFile(project, path) && !posix.basename(path).startsWith('_'))
    .flatMap((path) => findWarningsIn(project.root, path))
}
