// Splits a long section into parts, so that a search leads to the lines that answer and not to all of it.

import { estimateTokens } from './estimateTokens.js'
import type { Section } from './sections.js'
import { readOpenFence } from './sections.js'

// Measured with the questions of a web app: with shorter parts, the best one is too often not the one with
// the answer. With longer ones, a search saves less.
const MAX_TOKENS = 800

const HEADING_PATTERN = /^#{1,6}\s/
const LIST_ITEM_PATTERN = /^(?:[-*+]|\d+[.)])\s/
const TABLE_ROW_PATTERN = /^\s*\|/
// The line under a table's first row, such as "| --- | :-: |".
const TABLE_DIVIDER_PATTERN = /^\s*\|[\s|:-]+$/

/** Lines that stay together, such as a paragraph, a list item or a code block. */
type Block = {
  readonly lines: readonly string[]
  readonly isHeading: boolean
}

export function isLongText(text: string): boolean {
  return estimateTokens(text) > MAX_TOKENS
}

function isBlank(line: string | undefined): boolean {
  return line === undefined || line.trim().length === 0
}

/** Whether a line outside a code block starts something new, instead of going on with what is above. */
function isBlockStart(line: string, previousLine: string | undefined): boolean {
  if (isBlank(line)) {
    return false
  }

  // What is indented belongs to the list item above it.
  const isAfterBlank = isBlank(previousLine) && !/^\s/.test(line)

  return isAfterBlank || HEADING_PATTERN.test(line) || LIST_ITEM_PATTERN.test(line)
}

function toBlocks(lines: readonly string[]): readonly Block[] {
  const starts: number[] = []
  let openFence: string | undefined

  for (const [lineIndex, line] of lines.entries()) {
    if (lineIndex === 0 || (openFence === undefined && isBlockStart(line, lines[lineIndex - 1]))) {
      starts.push(lineIndex)
    }

    openFence = readOpenFence(line, openFence)
  }

  return starts.map((start, startIndex) => {
    const blockLines = lines.slice(start, starts[startIndex + 1])

    return { lines: blockLines, isHeading: HEADING_PATTERN.test(blockLines[0] ?? '') }
  })
}

function toTokens(blocks: readonly Block[]): number {
  return estimateTokens(blocks.flatMap(({ lines }) => lines).join('\n'))
}

/** A table that is too long by itself, as its rows. The first one keeps the names of the columns. */
function splitTable(block: Block): readonly Block[] {
  const [firstLine = '', secondLine = '', ...rows] = block.lines

  const isLongTable =
    TABLE_ROW_PATTERN.test(firstLine) &&
    TABLE_DIVIDER_PATTERN.test(secondLine) &&
    toTokens([block]) > MAX_TOKENS

  if (!isLongTable) {
    return [block]
  }

  const [firstRow, ...otherRows] = rows
  const topLines = [firstLine, secondLine, ...(firstRow === undefined ? [] : [firstRow])]

  return [topLines, ...otherRows.map((row) => [row])].map((lines) => ({ lines, isHeading: false }))
}

/** The blocks in groups of about the same length, none longer than the limit if its blocks allow it. */
function toGroups(blocks: readonly Block[]): readonly (readonly Block[])[] {
  const totalTokens = toTokens(blocks)
  const groupCount = Math.ceil(totalTokens / MAX_TOKENS)
  const wantedTokens = totalTokens / groupCount
  const groups: Block[][] = []

  for (const block of blocks) {
    const group = groups.at(-1)

    const isFull =
      group === undefined ||
      toTokens(group) >= wantedTokens ||
      toTokens([...group, block]) > MAX_TOKENS

    // A heading is never the last thing in a part: what it names comes next.
    if (group === undefined || (isFull && group.at(-1)?.isHeading !== true)) {
      groups.push([block])
    } else {
      group.push(block)
    }
  }

  return groups
}

/** The blocks under each deeper heading (####), apart from the ones before it. */
function toSubsections(blocks: readonly Block[]): readonly (readonly Block[])[] {
  const subsections: Block[][] = []

  for (const [blockIndex, block] of blocks.entries()) {
    if (blockIndex === 0 || (block.isHeading && blockIndex > 1)) {
      subsections.push([block])
    } else {
      subsections.at(-1)?.push(block)
    }
  }

  return subsections
}

/**
 * The parts of a long section, or the section itself when it isn't long. Each has the section's headings
 * and its own lines, and no line is in two parts. A code block or a list item is never cut, and a table
 * only between its rows, when it is too long by itself.
 */
export function toSectionParts(section: Section): readonly Section[] {
  if (!isLongText(section.body)) {
    return [section]
  }

  const blocks = toBlocks(section.body.split('\n')).flatMap((block) => splitTable(block))
  const groups = toSubsections(blocks).flatMap((subsection) => toGroups(subsection))
  let startLine = section.startLine

  return groups.map((group) => {
    const lines = group.flatMap((block) => block.lines)
    const contentLines = lines.slice(0, lines.findLastIndex((line) => !isBlank(line)) + 1)

    const part = {
      ...section,
      body: contentLines.join('\n'),
      startLine,
      endLine: startLine + contentLines.length - 1,
    }

    startLine += lines.length

    return part
  })
}
