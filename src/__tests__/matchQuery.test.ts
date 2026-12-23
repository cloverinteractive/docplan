import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { findSynonyms, toMatchQuery } from '../matchQuery.js'

describe('toMatchQuery', () => {
  it('drops stop words, repeats and punctuation, and joins the rest with OR', () => {
    assert.equal(
      toMatchQuery('How do forms work, and when are forms sent?', []),
      '"forms" OR "work" OR "sent"',
    )
  })

  it('returns an empty query when only stop words are left', () => {
    assert.equal(toMatchQuery('what is the', []), '')
  })

  it('adds the synonyms of each word right after it', () => {
    assert.equal(
      toMatchQuery('contact modal', [['modal', 'dialog']]),
      '"contact" OR "modal" OR "dialog"',
    )
  })
})

describe('findSynonyms', () => {
  it('finds a plural through its singular form', () => {
    assert.deepEqual(findSynonyms('sliders', [['slider', 'carousel']]), ['carousel'])
  })
})
