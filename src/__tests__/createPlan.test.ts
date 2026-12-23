import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { createPlan, toAuthor, toDateText, toSlug } from '../createPlan.js'
import { openProject } from '../project.js'
import { readHeader } from '../sections.js'
import { createProject } from './temporaryProject.js'

const NEW_PLAN = {
  title: 'Contact form',
  branch: 'features/contact',
  author: { agent: 'Claude Code', version: '2.1.356', model: '' },
  date: '2026-12-22',
}

describe('createPlan', () => {
  it('fills in the header and writes the phases to complete', (test) => {
    const root = createProject(test, { 'docplan.config.json': '{}' })
    const path = createPlan(openProject(root), NEW_PLAN)
    const text = readFileSync(join(root, path), 'utf8')

    assert.equal(path, 'docs/plans/01-contact-form.md')

    assert.deepEqual(readHeader(text), {
      title: 'Contact form',
      summary: '',
      agent: 'Claude Code',
      agent_version: '2.1.356',
      model: '',
      updated: '2026-12-22',
      status: 'draft',
      branch: 'features/contact',
      suggested_model: '',
    })

    assert.match(text, /^# Contact form$/m)
    assert.match(text, /\*\*Done when:\*\*/)
  })

  it('numbers after the highest plan, archived ones included', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/plans/02-open.md': '# Open',
      'docs/plans/done/09-old.md': '# Old',
    })

    assert.equal(createPlan(openProject(root), NEW_PLAN), 'docs/plans/10-contact-form.md')
  })

  it("uses the project's own template, which is never taken for a plan", (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/plans/_template.md': '# {{title}}\n\nGoals.',
    })

    const path = createPlan(openProject(root), { ...NEW_PLAN, title: 'Costs in $& more' })

    assert.equal(path, 'docs/plans/01-costs-in-more.md')
    assert.match(readFileSync(join(root, path), 'utf8'), /# Costs in \$& more\n\nGoals\.$/)
  })

  it('quotes a title that YAML would misread, and reads it back the same', (test) => {
    const root = createProject(test, { 'docplan.config.json': '{}' })
    const title = "Services: what's new"

    const text = readFileSync(
      join(root, createPlan(openProject(root), { ...NEW_PLAN, title })),
      'utf8',
    )

    assert.match(text, /^title: 'Services: what''s new'$/m)
    assert.equal(readHeader(text).title, title)
  })

  it('asks for a title when there is none', (test) => {
    const root = createProject(test, { 'docplan.config.json': '{}' })

    assert.throws(
      () => createPlan(openProject(root), { ...NEW_PLAN, title: ' ? ' }),
      /what the plan is about/,
    )
  })
})

describe('toSlug', () => {
  it('drops accents and punctuation', () => {
    assert.equal(toSlug('¡Diseño: página nueva!'), 'diseno-pagina-nueva')
  })
})

describe('toAuthor', () => {
  it('reads the version Claude Code gives, and leaves the model for the agent', () => {
    assert.deepEqual(toAuthor('claude-code_2-1-356_agent'), {
      agent: 'Claude Code',
      version: '2.1.356',
      model: '',
    })
  })

  it('names other agents as they name themselves, and a person as human', () => {
    assert.deepEqual(toAuthor('other-agent'), { agent: 'other-agent', version: '', model: '' })
    assert.deepEqual(toAuthor(undefined), { agent: 'human', version: 'n/a', model: 'n/a' })
  })
})

describe('toDateText', () => {
  it('writes the local date', () => {
    assert.equal(toDateText(new Date(2026, 0, 5, 23, 59)), '2026-01-05')
  })
})
