import type { IndexedDocument, SectionHit } from './findSections.js'

/** What the search prints for one hit: its location and a snippet, or its whole body. */
export function toHitText(hit: SectionHit, isFull: boolean): string {
  const location = `${hit.path}:${hit.startLine}-${hit.endLine}`
  const heading = hit.trail.length > 0 ? `  ${hit.trail}` : ''

  if (isFull) {
    return `== ${location}${heading}\n${hit.body}\n`
  }

  const snippet = hit.snippet.replaceAll(/\s+/g, ' ').trim()

  return `${location}${heading}\n    ${snippet}\n`
}

/** One line of the list: the path, then the header's status, suggested model and summary. */
export function toDocumentText(document: IndexedDocument): string {
  const suggestedModel = document.suggestedModel ? `run with ${document.suggestedModel}` : ''
  const tags = [document.status, suggestedModel].filter((tag) => tag.length > 0)
  const tagText = tags.length > 0 ? `  [${tags.join(', ')}]` : ''
  const description = document.summary || document.title

  return `${document.path}${tagText}${description ? `  ${description}` : ''}\n`
}
