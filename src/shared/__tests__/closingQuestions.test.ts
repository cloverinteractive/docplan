import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readClosingQuestions, withoutClosingQuestions } from '../closingQuestions.js'

// Texts that don't end with a question of their own.
const OTHER_BODIES = [
  'How many?\n\nUp to 4.',
  'Up to 4. Is that enough?',
  '- How many?',
  '1. How many?',
  '| How many? |',
  '> How many?',
  '## How many?',
  '```\nhow many?\n```',
]

describe('readClosingQuestions', () => {
  it('reads the questions that the last paragraph starts with', () => {
    assert.deepEqual(
      readClosingQuestions('## Photos\nUp to 4.\n\nHow many photos can a job\nhave?'),
      ['How many photos can a job have?'],
    )

    assert.deepEqual(readClosingQuestions('Text.\r\n\r\nHow many? How big? Up to 10 MB.\r\n'), [
      'How many?',
      'How big?',
    ])
  })

  it('leaves out a question inside a paragraph, a list, a table or code', () => {
    for (const body of OTHER_BODIES) {
      assert.deepEqual(readClosingQuestions(body), [], body)
    }
  })
})

describe('withoutClosingQuestions', () => {
  it('takes out the last paragraph when it only has questions', () => {
    assert.equal(
      withoutClosingQuestions('## Photos\nUp to 4.\n\nHow many?\nHow big?'),
      '## Photos\nUp to 4.',
    )

    assert.equal(
      withoutClosingQuestions('How many?\r\n\r\nUp to 4.\r\n\r\nHow many?'),
      'How many?\r\n\r\nUp to 4.',
    )
  })

  it('keeps a question with its answer, one without other text, and everything else', () => {
    for (const body of [...OTHER_BODIES, 'Text.\n\nHow many? Up to 4.', 'How many?', '']) {
      assert.equal(withoutClosingQuestions(body), body)
    }
  })
})
