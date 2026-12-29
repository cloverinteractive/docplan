import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { toDateText } from '../dateText.js'

describe('toDateText', () => {
  it('writes the local date', () => {
    assert.equal(toDateText(new Date(2026, 0, 5, 23, 59)), '2026-01-05')
  })
})
