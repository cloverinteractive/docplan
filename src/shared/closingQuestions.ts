// The question at the end of a section, which helps the search find that section.

const PARAGRAPH_BREAK_PATTERN = /\n\s*\n/
const SENTENCE_BREAK_PATTERN = /(?<=[.!?])\s+/

// A list, a table, a quote, a heading or a code block. A list of questions is often what is still open.
const OTHER_BLOCK_PATTERN = /^\s*(?:[-*+>]\s|#+\s|\||\d+[.)]\s|```|~~~)/

/** The sentences of a section's last paragraph. None when it ends with something else. */
function readClosingSentences(body: string): readonly string[] {
  const paragraph = body.split(PARAGRAPH_BREAK_PATTERN).at(-1) ?? ''

  return OTHER_BLOCK_PATTERN.test(paragraph)
    ? []
    : paragraph.trim().replaceAll(/\s+/g, ' ').split(SENTENCE_BREAK_PATTERN)
}

function isQuestion(sentence: string): boolean {
  return sentence.endsWith('?')
}

/** The questions that a section's last paragraph starts with. An answer can follow them. */
export function readClosingQuestions(body: string): readonly string[] {
  const sentences = readClosingSentences(body)
  const answerIndex = sentences.findIndex((sentence) => !isQuestion(sentence))

  return answerIndex === -1 ? sentences : sentences.slice(0, answerIndex)
}

/** A section's text without its last paragraph, when that has only questions. With an answer, it stays. */
export function withoutClosingQuestions(body: string): string {
  const sentences = readClosingSentences(body)
  const paragraphs = body.split(PARAGRAPH_BREAK_PATTERN)

  if (paragraphs.length === 1 || sentences.length === 0 || !sentences.every(isQuestion)) {
    return body
  }

  return body.slice(0, body.lastIndexOf(paragraphs.at(-1) ?? '')).trimEnd()
}
