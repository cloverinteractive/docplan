import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { DEFAULT_SETTINGS, findProjectRoot, openProject, toSettings } from '../project.js'
import { createProject } from './temporaryProject.js'

describe('toSettings', () => {
  it('fills in what is missing with the defaults', () => {
    assert.deepEqual(toSettings({}), DEFAULT_SETTINGS)
  })

  it('cleans paths and lowercases synonyms, so they match', () => {
    const settings = toSettings({
      folders: ['./docs/', 'api\\docs'],
      synonyms: [['API', 'Endpoint']],
    })

    assert.deepEqual(settings.folders, ['docs', 'api/docs'])
    assert.deepEqual(settings.synonyms, [['api', 'endpoint']])
  })

  it('indexes the folders where documents go, each one once', () => {
    const { folders, docsFolders } = toSettings({
      folders: ['docs'],
      docsFolders: { 'web/': './web/docs/', '.': 'docs' },
    })

    assert.deepEqual(folders, ['docs', 'web/docs'])
    assert.deepEqual(docsFolders, { web: 'web/docs', '.': 'docs' })
    assert.throws(() => toSettings({ docsFolders: ['docs'] }), /"docsFolders" must be an object/)
    assert.throws(() => toSettings({ docsFolders: { web: 1 } }), /"docsFolders" must be/)
  })

  it('rejects a misspelled setting and one of the wrong type, by name', () => {
    assert.throws(() => toSettings({ folder: ['docs'] }), /unknown setting folder/)
    assert.throws(() => toSettings({ files: 'README.md' }), /"files" must be a list of paths/)
    assert.throws(() => toSettings({ synonyms: ['modal'] }), /"synonyms" must be/)
    assert.throws(() => toSettings([]), /must hold an object/)
  })
})

describe('openProject', () => {
  it('finds the settings file from a folder inside the project', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{ "files": ["DESIGN.md"] }',
      'src/pages/page.ts': '',
    })

    assert.equal(findProjectRoot(join(root, 'src', 'pages')), root)
    assert.deepEqual(openProject(join(root, 'src')).settings.files, ['DESIGN.md'])
  })

  it('names the settings file when its JSON is broken', (test) => {
    const root = createProject(test, { 'docplan.config.json': '{ "files": ' })

    assert.throws(() => openProject(root), /docplan\.config\.json isn't valid JSON/)
  })
})
