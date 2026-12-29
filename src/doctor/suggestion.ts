const SHOWN_ITEMS = 3

/** Something that would help the project. Never an error: docplan works without it. */
export type Suggestion = {
  readonly found: string
  /** Why it matters. */
  readonly reason: string
  readonly action: string
}

/** "a.md, b.md, c.md and 4 more". */
export function toItemsText(items: readonly string[]): string {
  const otherCount = items.length - SHOWN_ITEMS
  const shownText = items.slice(0, SHOWN_ITEMS).join(', ')

  return otherCount > 0 ? `${shownText} and ${otherCount} more` : shownText
}

/** "1 document" or "3 documents". */
export function toCountText(count: number, noun: string): string {
  return `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`
}
