// Turns a question into a full-text query.

const WORD_PATTERN = /[\p{L}\p{N}_]+/gu

// Words too common to say anything about which section is meant.
const STOP_WORDS: ReadonlySet<string> = new Set(
  [
    'a an and are as at be by can do does for from how i if in is it its of on or should',
    'that the this to we what when where which who why with you',
  ]
    .join(' ')
    .split(' '),
)

type SynonymGroups = readonly (readonly string[])[]

/** As typed and without a plural ending, so "sliders" finds the group of "slider". */
function toLookupForms(word: string): readonly string[] {
  return [word, word.replace(/es$/, ''), word.replace(/s$/, '')]
}

/** The synonyms of a word, from the groups that hold any of its forms. */
export function findSynonyms(word: string, synonymGroups: SynonymGroups): readonly string[] {
  const lookupForms = toLookupForms(word)

  const matchingGroups = synonymGroups.filter((group) =>
    group.some((groupWord) => lookupForms.includes(groupWord)),
  )

  return matchingGroups.flat().filter((groupWord) => !lookupForms.includes(groupWord))
}

/**
 * Each meaningful word and its synonyms, quoted and joined with OR, so the sections that hold the most
 * of them rank first. Empty when no word is left.
 */
export function toMatchQuery(question: string, synonymGroups: SynonymGroups): string {
  const words = question.toLowerCase().match(WORD_PATTERN) ?? []
  const meaningfulWords = words.filter((word) => !STOP_WORDS.has(word))

  const expandedWords = meaningfulWords.flatMap((word) => [
    word,
    ...findSynonyms(word, synonymGroups),
  ])

  return [...new Set(expandedWords)].map((word) => `"${word.replaceAll('"', '""')}"`).join(' OR ')
}
