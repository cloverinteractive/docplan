import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isLongText, toSectionParts } from '../sectionParts.js'
import { splitMarkdown } from '../sections.js'
import type { Section } from '../sections.js'

// About 100 tokens.
const LONG_SENTENCE = `${'word '.repeat(80).trim()}.`

function toParts(lines: readonly string[]): readonly Section[] {
  return splitMarkdown(['', '# Letters', '', ...lines].join('\n'), 'letters.md').flatMap(
    (section) => toSectionParts(section),
  )
}

/** Every line with text is in one part, and each part says where its lines are. */
function checkLines(lines: readonly string[], parts: readonly Section[]): void {
  const allLines = ['', '# Letters', '', ...lines]

  for (const { body, startLine, endLine } of parts) {
    assert.equal(body, allLines.slice(startLine - 1, endLine).join('\n'))
  }

  const partLines = parts.flatMap(({ body }) => body.split('\n'))

  assert.deepEqual(
    partLines.filter((line) => line !== ''),
    allLines.filter((line) => line !== ''),
  )
}

describe('toSectionParts', () => {
  it('leaves a short section as it is', () => {
    const [section, ...others] = splitMarkdown('# Letters\nA letter.', 'letters.md')

    assert.ok(section)
    assert.equal(others.length, 0)
    assert.deepEqual(toSectionParts(section), [section])
  })

  it('splits between paragraphs, into parts that keep the headings', () => {
    const lines = Array.from({ length: 20 }, () => [LONG_SENTENCE, '']).flat()
    const parts = toParts(lines)

    assert.equal(parts.length, 3)
    checkLines(lines, parts)

    for (const { body, trail, heading } of parts) {
      assert.equal(isLongText(body), false)
      assert.deepEqual([trail, heading], ['Letters', 'Letters'])
    }
  })

  it('never cuts a list item, with what is under it', () => {
    const item = [`- ${LONG_SENTENCE}`, `  ${LONG_SENTENCE}`, '', `  - ${LONG_SENTENCE}`]
    const lines = Array.from({ length: 6 }, () => item).flat()
    const parts = toParts(lines)

    assert.ok(parts.length > 1)
    checkLines(lines, parts)

    for (const { body } of parts.slice(1)) {
      assert.match(body, /^- word/)
    }
  })

  it('never cuts a code block, however long', () => {
    const code = ['```md', ...Array.from({ length: 12 }, () => [LONG_SENTENCE, '']).flat(), '```']
    const lines = [LONG_SENTENCE, '', ...code, '', LONG_SENTENCE]
    const parts = toParts(lines)

    checkLines(lines, parts)
    assert.ok(parts.some(({ body }) => body === code.join('\n')))
  })

  it('cuts a table between its rows only when it is too long by itself', () => {
    const rows = Array.from({ length: 5 }, () => `| code | ${LONG_SENTENCE} |`)
    const table = ['| Code | Meaning |', '| ---- | ------- |', ...rows]
    const paragraphs = Array.from({ length: 5 }, () => [LONG_SENTENCE, '']).flat()
    const shortTableParts = toParts([...paragraphs, ...table])

    assert.ok(shortTableParts.some(({ body }) => body === table.join('\n')))

    const longTable = [...table, ...rows, ...rows]
    const longTableParts = toParts(longTable)

    assert.ok(longTableParts.length > 1)
    checkLines(longTable, longTableParts)
    assert.match(longTableParts[0]?.body ?? '', /^# Letters\n\n\| Code/)
  })

  it('splits at deeper headings first, and keeps each one with its text', () => {
    const paragraphs = Array.from({ length: 5 }, () => [LONG_SENTENCE, '']).flat()
    const lines = [...paragraphs, '#### Stamps', '', ...paragraphs]
    const parts = toParts(lines)

    checkLines(lines, parts)
    assert.equal(parts.length, 2)
    assert.match(parts[1]?.body ?? '', /^#### Stamps\n\nword/)
  })
})
