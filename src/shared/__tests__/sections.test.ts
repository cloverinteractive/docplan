import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { findBodyStart, readHeader, splitMarkdown } from '../sections.js'

function toText(...lines: readonly string[]): string {
  return lines.join('\n')
}

describe('splitMarkdown', () => {
  it('splits at each heading and records the heading trail', () => {
    const text = toText('# Design', 'Intro.', '## Colors', 'Green.', '### Text', 'Purple.')

    assert.deepEqual(
      splitMarkdown(text, 'DESIGN.md').map((section) => section.trail),
      ['Design', 'Design > Colors', 'Design > Colors > Text'],
    )
  })

  it('keeps headings of the same level side by side when a level is skipped', () => {
    const text = toText(
      '# Plan',
      'Intro.',
      '### One',
      'First.',
      '### Two',
      'Second.',
      '## Risks',
      'Rain.',
    )

    assert.deepEqual(
      splitMarkdown(text, 'plan.md').map((section) => section.trail),
      ['Plan', 'Plan > One', 'Plan > Two', 'Plan > Risks'],
    )
  })

  it('counts lines from 1 and leaves trailing blank lines out of the range', () => {
    const text = toText('# One', 'First.', '', '', '# Two', 'Second.')

    assert.deepEqual(
      splitMarkdown(text, 'notes.md').map((section) => [section.startLine, section.endLine]),
      [
        [1, 2],
        [5, 6],
      ],
    )
  })

  it('never reads a line inside a code fence as a heading', () => {
    const text = toText('# Setup', '```sh', '# install the tools', 'npm install', '```')
    const sections = splitMarkdown(text, 'setup.md')

    assert.equal(sections.length, 1)
    assert.match(sections[0]?.body ?? '', /install the tools/)
  })

  it('keeps a longer fence open when it shows a shorter one', () => {
    const text = toText(
      '# Docs',
      '````md',
      '```sh',
      '# not a heading',
      '```',
      '````',
      '# Next',
      'Text.',
    )

    assert.deepEqual(
      splitMarkdown(text, 'docs.md').map((section) => section.heading),
      ['Docs', 'Next'],
    )
  })

  it('drops a heading with no text before the next heading', () => {
    const sections = splitMarkdown(toText('## 7. Style', '### 7.1 Naming', 'Text.'), 'a.md')

    assert.deepEqual(
      sections.map((section) => section.trail),
      ['7. Style > 7.1 Naming'],
    )
  })

  it('starts after the header, so its fields are never indexed as text', () => {
    const sections = splitMarkdown(toText('---', 'model: claude', '---', '# Plan', 'Text.'), 'a.md')

    assert.equal(sections.length, 1)
    assert.equal(sections[0]?.startLine, 4)
    assert.doesNotMatch(sections[0].body, /model/)
  })
})

describe('findBodyStart', () => {
  it('skips a header, Windows line endings included', () => {
    assert.equal(findBodyStart(['---\r', 'title: Plan\r', '---\r', '# Plan']), 3)
  })

  it('treats a file with no closing delimiter as having no header', () => {
    assert.equal(findBodyStart(['---', 'title: Plan']), 0)
  })
})

describe('readHeader', () => {
  it('reads flat fields, keeps colons in values and strips quotes', () => {
    const text = toText('---', 'title: Forms: contact', "agent_version: '2.1'", '---', '# Forms')

    assert.deepEqual(readHeader(text), { title: 'Forms: contact', agent_version: '2.1' })
  })

  it('returns no fields for a file without a header', () => {
    assert.deepEqual(readHeader('# Title\nmodel: not a header'), {})
  })
})
