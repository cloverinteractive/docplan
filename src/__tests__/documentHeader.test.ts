import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { findHeaderProblems, findModelProblems } from '../documentHeader.js'
import { DEFAULT_SETTINGS } from '../project.js'

const DOCUMENT_FIELDS = [
  'title: Forms',
  'summary: How forms are sent',
  'agent: Claude Code',
  'agent_version: 2.1.356',
  'model: claude-opus-5-6',
  'updated: 2026-12-22',
]

const PLAN_FIELDS = ['status: ready', 'branch: features/forms', 'suggested_model: claude-opus-5-6']

function toDocument(fields: readonly string[]): string {
  return ['---', ...fields, '---', '# Forms', 'Text.'].join('\n')
}

function findProblems(path: string, text: string): readonly string[] {
  return findHeaderProblems(DEFAULT_SETTINGS, path, text)
}

describe('findHeaderProblems', () => {
  it('accepts a complete document and a complete plan', () => {
    const plan = toDocument([...DOCUMENT_FIELDS, ...PLAN_FIELDS])

    assert.deepEqual(findProblems('docs/forms.md', toDocument(DOCUMENT_FIELDS)), [])
    assert.deepEqual(findProblems('docs/plans/01-forms.md', plan), [])
  })

  it('names each missing field, and asks a plan for more than a document', () => {
    const problems = findProblems('docs/plans/01-forms.md', toDocument(DOCUMENT_FIELDS.slice(1)))

    assert.deepEqual(problems, [
      'missing "title"',
      'missing "status"',
      'missing "branch" (or "task", or "pr")',
      'missing "suggested_model"',
    ])
  })

  it('accepts a task or a pull request instead of a branch', () => {
    const otherFields = [...DOCUMENT_FIELDS, 'status: ready', 'suggested_model: claude-opus-5-6']

    for (const field of ['task: ABC-12', 'pr: 23']) {
      assert.deepEqual(
        findProblems('docs/plans/01-forms.md', toDocument([...otherFields, field])),
        [],
      )
    }
  })

  it('rejects an unknown status', () => {
    const plan = toDocument([...DOCUMENT_FIELDS, 'status: almost', ...PLAN_FIELDS.slice(1)])

    assert.match(findProblems('docs/plans/01-forms.md', plan)[0] ?? '', /"almost" is not one of/)
  })

  it('asks for no header in a README and in a pull request description', () => {
    assert.deepEqual(findProblems('README.md', '# Shop'), [])
    assert.deepEqual(findProblems('docs/plans/01-forms.pr.md', 'What changed'), [])
  })

  it('treats the roadmap as a document, not as a plan', () => {
    assert.deepEqual(findProblems('docs/plans/README.md', toDocument(DOCUMENT_FIELDS)), [])
  })
})

describe('findModelProblems', () => {
  it('names both models when they differ', () => {
    assert.deepEqual(findModelProblems(toDocument(DOCUMENT_FIELDS), 'claude-sonnet-5-6'), [
      'model is "claude-opus-5-6", but this session runs "claude-sonnet-5-6"',
    ])
  })

  it('ignores the size of the context window', () => {
    assert.deepEqual(findModelProblems(toDocument(DOCUMENT_FIELDS), 'claude-opus-5-6[1m]'), [])
  })
})
