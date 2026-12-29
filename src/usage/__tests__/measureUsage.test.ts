import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { countRepeatReads, findMissedSearches, followSearches, toTotals } from '../measureUsage.js'
import type { RecordedRead, RecordedSearch } from '../readUsage.js'

const USE = { session: 's1', plan: '01-forms', planStatus: 'ready' }
const FORMS_HIT = { path: 'docs/forms.md', startLine: 10, endLine: 20, wholeTokens: 1000 }
const HOME_HIT = { path: 'docs/home.md', startLine: 1, endLine: 5, wholeTokens: 400 }

function toTime(minute: number): string {
  return `2026-01-05T10:${String(minute).padStart(2, '0')}:00.000Z`
}

function toSearch(minute: number, fields: Partial<RecordedSearch> = {}): RecordedSearch {
  return {
    ...USE,
    time: toTime(minute),
    question: 'forms',
    isFull: false,
    hits: [FORMS_HIT],
    outputTokens: 50,
    ...fields,
  }
}

function toRead(minute: number, fields: Partial<RecordedRead> = {}): RecordedRead {
  return {
    ...USE,
    time: toTime(minute),
    path: 'docs/forms.md',
    startLine: 10,
    endLine: 20,
    isWhole: false,
    readTokens: 100,
    wholeTokens: 1000,
    ...fields,
  }
}

describe('toTotals', () => {
  it('compares what was used with each document read whole once in a session', () => {
    const usage = {
      searches: [toSearch(1)],
      reads: [
        toRead(2),
        toRead(3),
        toRead(4, { isWhole: true, readTokens: 1000 }),
        toRead(5, { session: 's2' }),
      ],
    }

    assert.deepEqual(toTotals(usage), {
      searchCount: 1,
      readCount: 4,
      partialReadCount: 3,
      searchTokens: 50,
      readTokens: 1300,
      documentCount: 2,
      wholeTokens: 2000,
      documentCountWithPrinted: 2,
      wholeTokensWithPrinted: 2000,
    })
  })

  it('keeps apart the documents that a search only printed a part of', () => {
    const searches = [
      toSearch(1, { hits: [{ ...HOME_HIT, isPrinted: true }, FORMS_HIT] }),
      toSearch(2, { hits: [{ ...FORMS_HIT, isPrinted: true }] }),
    ]

    const totals = toTotals({ searches, reads: [toRead(3)] })

    assert.equal(totals.wholeTokens, 1000)
    // The forms were opened too: they count once.
    assert.equal(totals.wholeTokensWithPrinted, 1400)
    assert.equal(totals.documentCountWithPrinted, 2)
  })

  it('counts only the best document of a search that prints several in full', () => {
    const searches = [toSearch(1, { isFull: true, hits: [HOME_HIT, FORMS_HIT] })]

    assert.equal(toTotals({ searches, reads: [] }).wholeTokens, 400)
  })

  it('has nothing to compare when no read is known', () => {
    assert.equal(toTotals({ searches: [toSearch(1)], reads: [] }).wholeTokens, 0)
  })
})

describe('countRepeatReads', () => {
  it('counts a document again only in the same session', () => {
    assert.equal(countRepeatReads([toRead(1), toRead(2), toRead(3, { session: 's2' })]), 1)
  })
})

describe('followSearches', () => {
  it('tells how the documents found were read', () => {
    const searches = [1, 3, 5, 7, 9].map((minute) => toSearch(minute))

    const reads = [
      toRead(2),
      toRead(4, { isWhole: true, startLine: 1, endLine: 90 }),
      toRead(6, { startLine: 50, endLine: 60 }),
      toRead(8, { path: 'docs/home.md' }),
    ]

    assert.deepEqual(
      followSearches({ searches, reads }).map(({ outcome }) => outcome),
      ['read-at-lines', 'read-whole', 'read-elsewhere', 'read-elsewhere', 'nothing-read'],
    )
  })

  it('gives a read to the search that found it, when several were sent at once', () => {
    const searches = [toSearch(1), toSearch(1, { question: 'home', hits: [HOME_HIT] })]

    assert.deepEqual(
      followSearches({ searches, reads: [toRead(2)] }).map(({ outcome }) => outcome),
      ['read-at-lines', 'nothing-read'],
    )
  })

  it('does not say that nothing was read when the session records no reads', () => {
    const searches = [toSearch(1), toSearch(2, { isFull: true })]

    assert.deepEqual(
      followSearches({ searches, reads: [toRead(3, { session: 's2' })] }).map(
        ({ outcome }) => outcome,
      ),
      ['not-known', 'printed-in-full'],
    )
  })
})

describe('findMissedSearches', () => {
  it('pairs a search that led nowhere with the next one that worked', () => {
    const searches = [
      toSearch(1, { question: 'contact questionnaire', hits: [] }),
      toSearch(2, { question: 'contact form' }),
      toSearch(4, { question: 'home zebra', hits: [] }),
      toSearch(5, { question: 'home', session: 's2', isFull: true }),
    ]

    assert.deepEqual(findMissedSearches(followSearches({ searches, reads: [toRead(3)] }), []), [
      {
        question: 'contact questionnaire',
        nextQuestion: 'contact form',
        nextPath: 'docs/forms.md',
      },
    ])
  })

  it('leaves out two questions about different things, but knows synonyms and plurals', () => {
    const findPairs = (question: string) => {
      const searches = [toSearch(1, { question, hits: [] }), toSearch(2, { question: 'ModalForm' })]

      return findMissedSearches(followSearches({ searches, reads: [toRead(3)] }), [
        ['modal', 'dialog'],
      ])
    }

    assert.equal(findPairs('zebra').length, 0)
    assert.equal(findPairs('dialogs').length, 1)
    assert.equal(findPairs('forms').length, 1)
  })
})
