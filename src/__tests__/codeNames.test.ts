import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { findCodeNameWords, splitCodeName } from '../codeNames.js'

describe('splitCodeName', () => {
  it('takes camel case apart, and keeps initials together', () => {
    assert.equal(splitCodeName('ContactDialog'), 'Contact Dialog')
    assert.equal(splitCodeName('useContactForm'), 'use Contact Form')
    assert.equal(splitCodeName('HTMLParser'), 'HTML Parser')
  })

  it('leaves other words as they are', () => {
    for (const word of ['dialog', 'Dialog', 'HTML', 'e2e', 'FORM_NOT_SENT']) {
      assert.equal(splitCodeName(word), word)
    }
  })
})

describe('findCodeNameWords', () => {
  it('lists each name once, without the words around it', () => {
    assert.equal(
      findCodeNameWords('Open `ContactDialog` with useDialog(). ContactDialog closes itself.'),
      'Contact Dialog\nuse Dialog',
    )
  })

  it('is empty for a text with no such name', () => {
    assert.equal(findCodeNameWords('Nothing here.'), '')
    assert.equal(findCodeNameWords(''), '')
  })
})
