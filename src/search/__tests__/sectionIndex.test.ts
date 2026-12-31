import assert from 'node:assert/strict'
import { statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject, writeProjectFile } from '../../shared/__tests__/temporaryProject.js'

const BIDS_PATH = 'docs/bids.md'
const LAST_YEAR = new Date('2025-01-01')
const NEXT_CENTURY = new Date('2100-01-01')

const PROJECT_FILES = {
  'docplan.config.json': '{}',
  [BIDS_PATH]: '# Bids\nA bid is final.',
}

function search(root: string, question: string): string {
  return runCommand(['search', question], root).output
}

function readIndexTime(root: string): number {
  return statSync(join(root, '.docplan/index.db')).mtimeMs
}

describe('the index', () => {
  it('has the new text when an older file takes the place of a document', (test) => {
    const root = createProject(test, PROJECT_FILES)

    search(root, 'final')
    writeProjectFile(root, BIDS_PATH, '# Bids\nA pro withdraws a bid.')
    utimesSync(join(root, BIDS_PATH), LAST_YEAR, LAST_YEAR)

    assert.match(search(root, 'withdraws'), /^docs\/bids\.md:1-2/)
    assert.match(search(root, 'final'), /^No section matches/)
  })

  it('is not built again for a document dated in the future', (test) => {
    const root = createProject(test, PROJECT_FILES)

    utimesSync(join(root, BIDS_PATH), NEXT_CENTURY, NEXT_CENTURY)
    search(root, 'final')

    const timeBefore = readIndexTime(root)

    search(root, 'final')

    assert.equal(readIndexTime(root), timeBefore)
  })

  it('has only the documents of the settings, also after they change', (test) => {
    const root = createProject(test, { ...PROJECT_FILES, 'docs/jobs.md': '# Jobs\nA job.' })

    search(root, 'final')
    writeProjectFile(root, 'docplan.config.json', '{ "folders": ["docs/other"] }')
    writeProjectFile(root, 'docs/other/bids.md', '# Bids\nA bid is final.')

    assert.match(search(root, 'final'), /^docs\/other\/bids\.md:1-2/)
    assert.match(search(root, 'job'), /^No section matches/)
  })
})
