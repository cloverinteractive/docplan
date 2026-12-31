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

  it('keeps the common words that mean something in code', () => {
    assert.equal(
      toMatchQuery('do they have the same GET not found', []),
      '"get" OR "not" OR "found"',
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

  it('adds the synonyms of several words that are together in the question', () => {
    const synonymGroups = [['login', 'sign in']]

    assert.equal(toMatchQuery('How do I sign-in?', synonymGroups), '"sign" OR "login"')
    assert.equal(toMatchQuery('a sign in the login', synonymGroups).includes('"login"'), true)
    assert.equal(toMatchQuery('design in blue', synonymGroups), '"design" OR "blue"')
  })

  it('looks for a camel case name as written, and as its words', () => {
    assert.equal(
      toMatchQuery('ContactDialog focus', []),
      '"contactdialog" OR "contact dialog" OR "focus"',
    )
  })

  it('keeps a task id whole, and no other word with a dash', () => {
    assert.equal(toMatchQuery('ABC-12 sign-in', []), '"abc-12" OR "sign"')
    assert.equal(toMatchQuery('2026-12-23', []), '"2026" OR "12" OR "23"')
  })
})

describe('findSynonyms', () => {
  it('finds a plural through its singular form', () => {
    assert.deepEqual(findSynonyms('sliders', [['slider', 'carousel']]), ['carousel'])
  })
})
