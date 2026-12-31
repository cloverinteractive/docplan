// Turns a question into a full-text query.

import { splitCodeName } from './codeNames.js'

// A task id, such as ABC-12, stays whole: "ABC" alone would find every other task.
const WORD_PATTERN = /\p{L}[\p{L}\p{N}]*-\p{N}+(?![\p{L}\p{N}_])|[\p{L}\p{N}_]+/gu

const PLAIN_WORD_PATTERN = /[\p{L}\p{N}_]+/gu

// Words too common to say anything about which section is meant. Without "get" and "not": they mean
// something in "GET /orders" and "not found".
const STOP_WORDS: ReadonlySet<string> = new Set(
  [
    'a an and any are as at be by can do does for from had has have how i if in is it its many more much',
    'of on or other same should some that the their them they this to we what when where which who why',
    'with you',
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

/** In lower case, with one space around each word: " how do i sign in ". So a phrase can be looked for in it. */
function toSpacedWords(text: string): string {
  return ` ${(text.toLowerCase().match(PLAIN_WORD_PATTERN) ?? []).join(' ')} `
}

/** The synonyms of the groups with several words that a question has, such as "sign in" or "sign-in". */
function findPhraseSynonyms(question: string, synonymGroups: SynonymGroups): readonly string[] {
  const questionWords = toSpacedWords(question)
  const isInQuestion = (words: string) => questionWords.includes(toSpacedWords(words))
  const isPhrase = (words: string) => toSpacedWords(words).trim().includes(' ')

  return synonymGroups
    .filter((group) => group.some((words) => isPhrase(words) && isInQuestion(words)))
    .flatMap((group) => group.filter((words) => !isInQuestion(words)))
}

/** The words of a question that say something about what is meant, as typed. Each one once. */
export function findMeaningfulWords(question: string): readonly string[] {
  const words = question.match(WORD_PATTERN) ?? []

  return [...new Set(words.filter((word) => !STOP_WORDS.has(word.toLowerCase())))]
}

/** Each meaningful word, a camel case name also as its words, and the synonyms. Each one once. */
function toSearchWords(question: string, synonymGroups: SynonymGroups): readonly string[] {
  const expandedWords = findMeaningfulWords(question).flatMap((word) => [
    word.toLowerCase(),
    splitCodeName(word).toLowerCase(),
    ...findSynonyms(word.toLowerCase(), synonymGroups),
  ])

  return [...new Set([...expandedWords, ...findPhraseSynonyms(question, synonymGroups)])]
}

/**
 * The words quoted and joined with OR, so the sections that hold the most of them rank first. Quoted
 * words match only next to each other. Empty when no word is left.
 */
export function toMatchQuery(question: string, synonymGroups: SynonymGroups): string {
  return toSearchWords(question, synonymGroups)
    .map((word) => `"${word.replaceAll('"', '""')}"`)
    .join(' OR ')
}

/** Whether two questions share a word or a synonym, in the singular or the plural. */
export function hasCommonWord(
  firstQuestion: string,
  secondQuestion: string,
  synonymGroups: SynonymGroups,
): boolean {
  const toForms = (question: string) =>
    toSearchWords(question, synonymGroups)
      // "contact dialog", from ContactDialog, is two words.
      .flatMap((words) => words.split(' '))
      .flatMap((word) => toLookupForms(word))

  const firstForms = new Set(toForms(firstQuestion))

  return toForms(secondQuestion).some((form) => firstForms.has(form))
}
