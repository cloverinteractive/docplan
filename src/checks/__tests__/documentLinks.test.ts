import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject } from '../../shared/__tests__/temporaryProject.js'

const IN_ORDER = 'Rule files and docs are in order.\n'
const SETTINGS = JSON.stringify({ documentFields: [], planFields: [] })

function check(test: TestContext, files: Readonly<Record<string, string>>): string {
  const root = createProject(test, { 'docplan.config.json': SETTINGS, ...files })
  const { exitCode, output } = runCommand(['check'], root)

  assert.equal(exitCode, 0)

  return output
}

describe('docplan check, on the links between documents', () => {
  it('warns about a missing document or heading, without failing', (test) => {
    const output = check(test, {
      'docs/jobs.md':
        '# Jobs\nSee [deals](deals.md#cancelling).\n\n[Gone](old/gone.md) and [here](#nowhere "Title").\n',
      'docs/deals.md': '# Deals\n## Cancel a deal\nBoth sides can.\n',
    })

    assert.ok(output.startsWith(IN_ORDER))
    assert.match(output, /^- docs\/jobs\.md:2: "deals\.md#cancelling", but docs\/deals\.md has no/m)
    assert.match(output, /^- docs\/jobs\.md:4: "old\/gone\.md", but docs\/old\/gone\.md doesn't/m)
    assert.match(output, /^- docs\/jobs\.md:4: "#nowhere", but docs\/jobs\.md has no heading/m)
  })

  it('knows the anchors that GitHub gives to headings', (test) => {
    const links = [
      '[a](b.md#what-others-see-staff)',
      '[b](b.md#errors-1)',
      '[c](b.md#the-max_photos-setting)',
      '[d](b.md#a-linked-one)',
      '[e](b.md#deep)',
      '[f](b.md#cu%C3%A1ndo)',
      '[g](b.md#by-hand)',
      '[h](/docs/b.md#L3)',
      '[i](a%20name.md)',
      '[j](b.md#the-id-field)',
      '[k](b.md#a-new-snake_case-name)',
      '[l](b.md#in-html)',
    ]

    const output = check(test, {
      'docs/a.md': `# A\n${links.join('\n')}\n`,
      'docs/a name.md': '# Name\nText.\n',
      'docs/b.md': [
        '# What others see (staff)',
        '## Errors',
        '## Errors',
        '## The `MAX_PHOTOS` setting',
        '## A [linked](a.md) one ##',
        '##### Deep',
        '## Cuándo',
        '<a id="by-hand"></a>',
        '## The `<id>` field',
        '## A _new_ snake_case **name**',
        '<h3 align="center">In HTML</h3>',
      ].join('\n'),
    })

    assert.equal(output, IN_ORDER)
  })

  it('leaves out examples, other sites, other files and plans', (test) => {
    const output = check(test, {
      'docs/a.md': [
        '# A',
        '```md',
        '[example](gone.md)',
        '```',
        'Write `[text](gone.md)`.',
        '[site](https://example.com/gone.md) [code](../src/gone.ts) [other](../../gone.md)',
      ].join('\n'),
      'docs/_template.md': '# T\n[later](gone.md)\n',
      'docs/plans/01-later.md': '# Later\n[later](gone.md)\n',
    })

    assert.equal(output, IN_ORDER)
  })

  it('does not take a heading in an example for a real one', (test) => {
    const output = check(test, {
      'docs/a.md': '# A\n[b](b.md#setup)\n',
      'docs/b.md': '# B\n```md\n## Setup\n```\n',
    })

    assert.match(output, /"b\.md#setup", but docs\/b\.md has no heading for it/)
  })
})
