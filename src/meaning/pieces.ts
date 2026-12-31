// The texts that get a vector: each section, in pieces that the model can read whole.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Project } from '../shared/project.js'
import { toSectionParts } from '../shared/sectionParts.js'
import { readHeader, splitMarkdown } from '../shared/sections.js'
import type { Section } from '../shared/sections.js'
import { findSources } from '../shared/sources.js'

// The model reads about 350 words. Each piece repeats the start of the next one, so a sentence that is cut in
// one is whole in the other.
const PIECE_LENGTH = 1400
const PIECE_STEP = 1300

// Tables are padded to line up, which tells the model nothing.
const PADDING_PATTERN = /[ \t]{2,}/g
const DIVIDER_PATTERN = /-{4,}/g

export type Piece = {
  /** What the model reads. */
  readonly text: string
  readonly section: Section
  /** The lines that a search shows for this piece: the section, or a part of a long one. */
  readonly part: Section
}

/** What a piece starts with says what it is about: the document's title and the headings above it. */
function toPieces(section: Section, title: string): readonly Piece[] {
  return toSectionParts(section).flatMap((part) => {
    const text = part.body.replace(PADDING_PATTERN, ' ').replace(DIVIDER_PATTERN, '---')
    const pieceCount = Math.ceil(text.length / PIECE_STEP)

    return Array.from({ length: pieceCount }, (_, pieceIndex) => {
      const start = pieceIndex * PIECE_STEP

      return {
        text: `${title} ${section.trail}\n${text.slice(start, start + PIECE_LENGTH)}`,
        section,
        part,
      }
    })
  })
}

/** The pieces of all the documents. Two can have the same text. */
export function readPieces(project: Project): readonly Piece[] {
  return findSources(project).flatMap((path) => {
    const text = readFileSync(join(project.root, path), 'utf8')
    const title = readHeader(text).title ?? ''

    return splitMarkdown(text, path).flatMap((section) => toPieces(section, title))
  })
}
