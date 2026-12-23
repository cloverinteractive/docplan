import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { hasTaskId } from '../taskIds.js'

describe('hasTaskId', () => {
  it('finds an id in a subject and in a branch name, in capitals or not', () => {
    for (const text of [
      'ABC-1: add the forms',
      'Add the forms (abc-1)',
      'Merge pull request #2 from shop/abc-1-contact-form',
      'features/ABC-1_contact',
      'ABC-1',
    ]) {
      assert.equal(hasTaskId(text, 'ABC-1'), true, text)
    }
  })

  it('does not take another id for it', () => {
    for (const text of ['ABC-12', 'ABC-1-2', 'ABC-1_2', 'XABC-1', 'X-ABC-1', 'ABC 1']) {
      assert.equal(hasTaskId(text, 'ABC-1'), false, text)
    }
  })

  it('reads the id as plain text, not as a pattern', () => {
    assert.equal(hasTaskId('shopx12', 'shop.12'), false)
    assert.equal(hasTaskId('Fix #12', '#12'), true)
  })
})
