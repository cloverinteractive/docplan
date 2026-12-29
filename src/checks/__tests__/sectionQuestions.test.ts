import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject } from '../../shared/__tests__/temporaryProject.js'
import { readClosingQuestions } from '../sectionQuestions.js'

const SETTINGS = JSON.stringify({ documentFields: [] })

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
    const bodies = [
      'How many?\n\nUp to 4.',
      'Up to 4. Is that enough?',
      '- How many?',
      '1. How many?',
      '| How many? |',
      '> How many?',
      '## How many?',
      '```\nhow many?\n```',
    ]

    for (const body of bodies) {
      assert.deepEqual(readClosingQuestions(body), [], body)
    }
  })
})

describe('docplan check, on the questions of sections', () => {
  it('warns about one that finds another section first, without failing', (test) => {
    const root = createProject(test, {
      'docplan.config.json': SETTINGS,
      'docs/jobs.md':
        '# Jobs\n## Photos\nUp to 4 pictures.\n\nHow many pictures can a job have?\n## Notes\nOther text.\n\nWho can cancel a deal?\n',
      'docs/deals.md': '# Deals\n## Cancel a deal\nWho can cancel a deal: both sides cancel it.\n',
    })

    const { exitCode, output } = runCommand(['check'], root)

    assert.equal(exitCode, 0)
    assert.match(output, /^Rule files and docs are in order\./)

    assert.match(
      output,
      /- docs\/jobs\.md:6: "Who can cancel a deal\?" finds docs\/deals\.md:2 first/,
    )

    assert.doesNotMatch(output, /How many pictures/)
  })

  it('leaves out the questions of plans, and builds no index without others', (test) => {
    const root = createProject(test, {
      'docplan.config.json': JSON.stringify({ documentFields: [], planFields: [] }),
      'docs/plans/01-deals.md': '# Deals\n## Notes\nOther text.\n\nWho can cancel a deal?\n',
      'docs/deals.md': '# Deals\n## Cancel a deal\nBoth sides can.\n',
    })

    assert.equal(runCommand(['check'], root).output, 'Rule files and docs are in order.\n')
    assert.equal(existsSync(join(root, '.docplan')), false)
  })
})
