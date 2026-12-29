import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject, writeProjectFile } from '../../shared/__tests__/temporaryProject.js'

function toPlan(title: string, ...fields: readonly string[]): string {
  return ['---', `title: ${title}`, ...fields, '---', `# ${title}`, 'Text.'].join('\n')
}

const PROJECT_FILES = {
  'docplan.config.json': '{}',
  'docs/forms.md': '# Forms\n## Contact form\nHow it sends.\n',
  'docs/_template.md': '# Contact form\nA contact form.\n',
  'docs/plans/04-open.md': toPlan('Open', 'status: in-progress'),
  'docs/plans/03-built.md': toPlan('Built', 'status: built', 'updated: 2026-01-07'),
  'docs/plans/done/02-contact.md': toPlan('Contact form', 'updated: 2026-01-05'),
  'docs/plans/done/02-contact.pr.md': 'What changed',
  'docs/plans/done/01-later.md': toPlan('Later', 'updated: 2026-01-06'),
}

function toListedPlans(output: string): readonly string[] {
  return [...output.matchAll(/^- (\S+\.md) /gm)].map((match) => match[1] ?? '')
}

describe('docplan plan to-docs', () => {
  it('puts what the documents lack first, with its lines, and says what they probably cover', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/forms.md': '# Forms\n`FORM_OPEN` `FORM_SENT` `formId` `sentAt` `openForm()`\n',
      'docs/plans/done/01-covered.md':
        '# Covered\n`FORM_OPEN` `FORM_SENT` `formId` `sentAt` `openForm()` `src/form.ts`\n',
      'docs/plans/done/02-new.md':
        '# New\nText.\n## Lists\n`rowCount` `useRows` `ROW_LIMIT` and `formId`.\n## Rest\n`sentAt`\n',
    })

    const { output } = runCommand(['plan', 'to-docs'], root)

    assert.match(output, /name no document: 2, of which 1 are probably covered\./)

    assert.deepEqual(toListedPlans(output), [
      'docs/plans/done/02-new.md',
      'docs/plans/done/01-covered.md',
    ])

    assert.match(output, /In no document: 3 of its 5 code names, such as `rowCount`, `useRows`/)
    assert.match(output, /Most of them are in lines 3-4 \(\d+ tokens\)\./)
    assert.match(output, /Probably covered: documents have all of its 5 code names\./)
  })

  it('sends documents to the part of the project they are about', (test) => {
    const files = {
      'api/docs/forms.md': '# Forms\nText.\n',
      'docs/plans/done/01-forms.md': '# Forms\nText.\n',
    }

    const settings = {
      folders: ['docs', 'api/docs', 'api/agents'],
      rules: ['api', 'web'].map((area) => ({
        core: `${area}/AGENTS.md`,
        folder: `${area}/agents`,
        maxLines: 200,
      })),
    }

    const readPlaces = (moreSettings: object) => {
      const root = createProject(test, {
        ...files,
        'docplan.config.json': JSON.stringify({ ...settings, ...moreSettings }),
      })

      return runCommand(['plan', 'to-docs'], root).output
    }

    const guessed = readPlaces({})

    assert.match(guessed, /- api\/docs\/ for what is only about api\/\n {3}- web\/docs\/ for what/)
    assert.match(guessed, /- docs\/ for what concerns several parts/)
    assert.match(guessed, /web\/docs isn't indexed yet\./)

    const set = readPlaces({ docsFolders: { web: 'web/notes', '.': 'docs' } })

    assert.match(set, /- web\/notes\/ for what is only about web\//)
    assert.doesNotMatch(set, /isn't indexed yet/)
  })

  it('asks to measure with the questions of the project, when it has them', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.doesNotMatch(runCommand(['plan', 'to-docs'], root).output, /benchmark before/)
    writeProjectFile(root, 'docplan.questions.json', '[]')
    assert.match(runCommand(['plan', 'to-docs'], root).output, /benchmark before you write/)
  })

  it('lists the ones without code names from the oldest', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const { output } = runCommand(['plan', 'to-docs'], root)

    assert.deepEqual(toListedPlans(output), [
      'docs/plans/done/02-contact.md',
      'docs/plans/done/01-later.md',
      'docs/plans/03-built.md',
    ])

    assert.match(output, /^ {2}May belong in: docs\/forms\.md$/m)
    assert.match(output, /The code wins/)
    assert.match(output, /End it with a question that it answers, .*: one from the plan/)
  })

  it('leaves out a plan that names a document that exists, or none', (test) => {
    const root = createProject(test, PROJECT_FILES)

    const setDocs = (value: string) => {
      writeProjectFile(root, 'docs/plans/done/01-later.md', toPlan('Later', `docs: ${value}`))
    }

    const isListed = () =>
      toListedPlans(runCommand(['plan', 'to-docs'], root).output).some((path) =>
        path.includes('01-later'),
      )

    setDocs('docs/gone.md')
    assert.equal(isListed(), true)
    setDocs('docs/gone.md, docs/forms.md')
    assert.equal(isListed(), false)
    setDocs('none')
    assert.equal(isListed(), false)
  })

  it('gives a few at a time, or the one that was asked for', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const { output } = runCommand(['plan', 'to-docs', '--limit', '1'], root)

    assert.match(output, /name no document: 3, .* Here is the one with the most to add:/)
    assert.equal(toListedPlans(output).length, 1)

    assert.deepEqual(toListedPlans(runCommand(['plan', 'to-docs', '3'], root).output), [
      'docs/plans/03-built.md',
    ])

    assert.match(
      runCommand(['plan', 'to-docs', '04-open'], root).output,
      /^No finished plan "04-open" is waiting/,
    )

    assert.match(runCommand(['plan', 'to-docs', '--limit', '0'], root).errorOutput, /--limit must/)
  })

  it('works in a project that has plans and no documents, and writes none itself', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      // From before plans had a header.
      'docs/plans/done/forms.md': '# The forms\nText.\n',
    })

    const { exitCode, output } = runCommand(['plan', 'to-docs'], root)

    assert.equal(exitCode, 0)
    assert.match(output, /^- docs\/plans\/done\/forms\.md .*\n {2}The forms\n\nFor each plan/m)
    assert.match(output, /- docs\/ for everything\n/)
    assert.equal(existsSync(join(root, 'docs/forms.md')), false)
  })

  it('says when there is nothing to do', (test) => {
    const root = createProject(test, { 'docplan.config.json': '{}' })

    assert.match(runCommand(['plan', 'to-docs'], root).output, /^No finished plan is waiting/)
  })
})
