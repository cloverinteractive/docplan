import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject } from '../../shared/__tests__/temporaryProject.js'

const SETTINGS = JSON.stringify({ documentFields: [] })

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
