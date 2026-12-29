// Splits one markdown file into sections at its #, ## and ### headings, and reads its header (the
// frontmatter block: title, status, model...).

const HEADING_PATTERN = /^(#{1,3})\s+(.+?)\s*$/
const FENCE_PATTERN = /^\s*(`{3,}|~{3,})(.*)$/
const HEADER_LINE_PATTERN = /^([a-z_]+):\s*(.*?)\s*$/
const QUOTED_VALUE_PATTERN = /^(['"])(.*)\1$/
const HEADER_DELIMITER = '---'

export type Header = Readonly<Partial<Record<string, string>>>

export type Section = {
  /** The file, relative to the project root. */
  readonly path: string
  /** The section's own heading, empty before the first heading. */
  readonly heading: string
  /** The headings that lead to the section, joined with " > ". */
  readonly trail: string
  /** The section's text, its heading included. */
  readonly body: string
  /** The first and last lines, counted from 1. */
  readonly startLine: number
  readonly endLine: number
}

type Heading = {
  readonly level: number
  readonly text: string
}

type LineRange = {
  readonly lines: readonly string[]
  readonly path: string
  /** The headings that the range is under, its own last. */
  readonly openHeadings: readonly Heading[]
  readonly startIndex: number
  /** The line after the last one. */
  readonly endIndex: number
}

/** The index of the first line after the header, or 0 when the file has no closed header. */
export function findBodyStart(lines: readonly string[]): number {
  if (lines[0]?.trimEnd() !== HEADER_DELIMITER) {
    return 0
  }

  const closingIndex = lines.findIndex(
    (line, lineIndex) => lineIndex > 0 && line.trimEnd() === HEADER_DELIMITER,
  )

  return closingIndex === -1 ? 0 : closingIndex + 1
}

/** A header value without its quotes. YAML writes a single quote inside single quotes twice. */
function toPlainValue(value: string): string {
  const quotedMatch = QUOTED_VALUE_PATTERN.exec(value)
  const [, quote, content = ''] = quotedMatch ?? []

  if (quote === undefined) {
    return value
  }

  return quote === "'" ? content.replaceAll("''", "'") : content
}

/** The fields of a file's header. Only flat `key: value` lines are read: no lists or nested values. */
export function readHeader(text: string): Header {
  const lines = text.split('\n')
  const headerLines = lines.slice(1, Math.max(findBodyStart(lines) - 1, 1))
  const fieldMatches = headerLines.map((line) => HEADER_LINE_PATTERN.exec(line))

  return Object.fromEntries(
    fieldMatches
      .filter((match) => match !== null)
      .map((match) => [match[1] ?? '', toPlainValue(match[2] ?? '')]),
  )
}

/**
 * The code fence that is open after a line. A fence closes with the same character, at least as many
 * times, so an example inside a longer fence never closes it.
 */
export function readOpenFence(line: string, openFence: string | undefined): string | undefined {
  const fenceMatch = FENCE_PATTERN.exec(line)
  const marker = fenceMatch?.[1]

  if (marker === undefined) {
    return openFence
  }

  if (openFence === undefined) {
    return marker
  }

  const isClosing = marker.startsWith(openFence) && fenceMatch?.[2]?.trim() === ''

  return isClosing ? undefined : openFence
}

/** The section for a range of lines, or undefined when it holds no text besides its heading. */
function toSection({
  lines,
  path,
  openHeadings,
  startIndex,
  endIndex,
}: LineRange): Section | undefined {
  const sectionLines = lines.slice(startIndex, endIndex)
  const isHeadingFirst = HEADING_PATTERN.test(sectionLines[0] ?? '')
  const contentLines = isHeadingFirst ? sectionLines.slice(1) : sectionLines
  const hasContent = contentLines.some((line) => line.trim().length > 0)

  if (!hasContent) {
    return undefined
  }

  const lastContentOffset = sectionLines.findLastIndex((line) => line.trim().length > 0)

  return {
    path,
    heading: isHeadingFirst ? (openHeadings.at(-1)?.text ?? '') : '',
    trail: openHeadings
      .map(({ text }) => text)
      .filter((text) => text.length > 0)
      .join(' > '),
    body: sectionLines.slice(0, lastContentOffset + 1).join('\n'),
    startLine: startIndex + 1,
    endLine: startIndex + lastContentOffset + 1,
  }
}

/**
 * Splits a markdown file into sections. A section runs from a heading to the line before the next
 * heading of any of the three levels, so no text is in two sections. Text before the first heading is
 * a section of its own. Lines inside code fences are never headings.
 */
export function splitMarkdown(text: string, path: string): readonly Section[] {
  const lines = text.split('\n')
  const bodyStart = findBodyStart(lines)
  const ranges: LineRange[] = []
  let openHeadings: readonly Heading[] = []
  let startIndex = bodyStart
  let openFence: string | undefined

  for (const [lineIndex, line] of lines.entries()) {
    if (lineIndex < bodyStart) {
      continue
    }

    const headingMatch = openFence === undefined ? HEADING_PATTERN.exec(line) : null

    openFence = readOpenFence(line, openFence)

    if (!headingMatch) {
      continue
    }

    ranges.push({ lines, path, openHeadings, startIndex, endIndex: lineIndex })

    const headingLevel = headingMatch[1]?.length ?? 1

    // By level, not by position: a document can skip one, such as ### right after #.
    openHeadings = [
      ...openHeadings.filter(({ level }) => level < headingLevel),
      { level: headingLevel, text: headingMatch[2] ?? '' },
    ]

    startIndex = lineIndex
  }

  ranges.push({ lines, path, openHeadings, startIndex, endIndex: lines.length })

  return ranges.map((range) => toSection(range)).filter((section) => section !== undefined)
}
