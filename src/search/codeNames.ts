// Names written in camel case, such as ContactDialog. The index reads each one as a single word, so their
// words are taken apart for it.

const WORD_PATTERN = /[\p{L}\p{N}]+/gu

// Between "t" and "D" in ContactDialog, and between "L" and "P" in HTMLParser.
const WORD_START_PATTERN = /(?<=[\p{Ll}\p{N}])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/u

/** "ContactDialog" as "Contact Dialog". The same text when there is nothing to take apart. */
export function splitCodeName(name: string): string {
  return name.split(WORD_START_PATTERN).join(' ')
}

// ContactDialog, MAX_PHOTOS, user_id, send() and docs/forms.md.
const CODE_NAME_PATTERN = /[a-z][A-Z]|[\p{L}\p{N}]_[\p{L}\p{N}]|\(\)|\//u

/** Whether a question names something in the code or a path. Only its words can find that. */
export function hasCodeName(question: string): boolean {
  return CODE_NAME_PATTERN.test(question)
}

/** The words of every camel case name in a text, each name once. */
export function findCodeNameWords(text: string): string {
  const words = new Set(text.match(WORD_PATTERN))

  return [...words]
    .map((word) => ({ word, splitWord: splitCodeName(word) }))
    .filter(({ word, splitWord }) => splitWord !== word)
    .map(({ splitWord }) => splitWord)
    .join('\n')
}
