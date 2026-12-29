import { estimateTokens } from '../shared/estimateTokens.js'
import { isLongText } from '../shared/sectionParts.js'
import type { IndexedDocument, SectionHit } from './findSections.js'

// What --full prints before it gives only the lines. In a project with 520 sections, 95% of them have
// under 1,100 tokens, so the best one usually fits with room for others.
const FULL_TOKENS = 2000

/** "docs/forms.md:8-9  Forms > Sending". */
function toLocationText(hit: SectionHit): string {
  const { sectionStartLine, sectionEndLine } = hit
  const isPart = hit.startLine !== sectionStartLine || hit.endLine !== sectionEndLine
  // Where to go on reading when the part isn't enough.
  const sectionText = isPart ? `  (part of ${sectionStartLine}-${sectionEndLine})` : ''
  const trailText = hit.trail.length > 0 ? `  ${hit.trail}` : ''

  return `${hit.path}:${hit.startLine}-${hit.endLine}${trailText}${sectionText}`
}

/** What the search prints for one hit: its location and a snippet, or the text of its lines. */
export function toHitText(hit: SectionHit, isFull: boolean): string {
  if (isFull) {
    return `== ${toLocationText(hit)}\n${hit.body}\n`
  }

  const snippet = hit.snippet.replaceAll(/\s+/g, ' ').trim()

  return `${toLocationText(hit)}\n    ${snippet}\n`
}

/** Only the lines and a snippet of each hit. */
export function toBriefText(hits: readonly SectionHit[]): string {
  return hits.map((hit) => toHitText(hit, false)).join('\n')
}

/** Whether a search prints the text of its best hit, which saves the agent a step. Not a very long one. */
export function isBestPrinted(hits: readonly SectionHit[]): boolean {
  return hits[0] !== undefined && !isLongText(hits[0].body)
}

/** The text of the best hit, and only the lines and a snippet of the rest. */
export function toBestText(hits: readonly SectionHit[]): string {
  const [bestHit, ...otherHits] = hits

  if (bestHit === undefined || !isBestPrinted(hits)) {
    return toBriefText(hits)
  }

  return [
    `${toLocationText(bestHit)}\n${bestHit.body}\n`,
    ...(otherHits.length > 0 ? ['Other matches, by their lines:\n'] : []),
    ...otherHits.map((hit) => toHitText(hit, false)),
  ].join('\n')
}

/**
 * The best sections whole, as many as fit, and only the lines of the rest. The best one is always whole:
 * it is what was asked for.
 */
export function toFullText(hits: readonly SectionHit[]): string {
  const wholeTexts: string[] = []
  let usedTokens = 0

  for (const hit of hits) {
    const text = toHitText(hit, true)

    usedTokens += estimateTokens(text)

    if (wholeTexts.length > 0 && usedTokens > FULL_TOKENS) {
      break
    }

    wholeTexts.push(text)
  }

  const otherHits = hits.slice(wholeTexts.length)

  return [
    ...wholeTexts,
    ...(otherHits.length > 0 ? ['Not printed whole, to keep this short:\n'] : []),
    ...otherHits.map((hit) => toHitText(hit, false)),
  ].join('\n')
}

/** One line of the list: the path, then the header's status, suggested model and summary. */
export function toDocumentText(document: IndexedDocument): string {
  const suggestedModel = document.suggestedModel ? `run with ${document.suggestedModel}` : ''
  const tags = [document.status, suggestedModel].filter((tag) => tag.length > 0)
  const tagText = tags.length > 0 ? `  [${tags.join(', ')}]` : ''
  const description = document.summary || document.title

  return `${document.path}${tagText}${description ? `  ${description}` : ''}\n`
}
