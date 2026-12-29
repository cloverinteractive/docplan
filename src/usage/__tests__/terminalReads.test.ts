import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { createProject } from '../../shared/__tests__/temporaryProject.js'
import { openProject } from '../../shared/project.js'
import { findTerminalReads } from '../terminalReads.js'

const PROJECT_FILES = {
  'docplan.config.json': '{ "files": ["README.md"], "folders": ["docs"] }',
  'README.md': '# Read me\n',
  'docs/forms.md': '# Forms\n',
  'docs/pages/home.md': '# Home\n',
  'src/notes.md': '# Not indexed\n',
}

describe('findTerminalReads', () => {
  it('finds the documents that a command reads, each one once', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const project = openProject(root)
    const findReads = (command: string) => findTerminalReads(project, { command, folder: root })

    assert.deepEqual(findReads('cat docs/forms.md'), ['docs/forms.md'])
    assert.deepEqual(findReads(`sed -n '1,5p' "${join(root, 'README.md')}"`), ['README.md'])
    assert.deepEqual(findReads('head -5 docs/forms.md | grep docs/forms.md'), ['docs/forms.md'])
    assert.deepEqual(findReads('ls && echo $(cat ./docs/forms.md)'), ['docs/forms.md'])
    assert.deepEqual(findReads("grep -n 'a|b' docs/forms.md 2>/dev/null"), ['docs/forms.md'])
  })

  it('follows cd, and finds the folders that are searched', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const project = openProject(root)
    const findReads = (command: string) => findTerminalReads(project, { command, folder: root })

    assert.deepEqual(findReads('cd docs && cat pages/home.md'), ['docs/pages/home.md'])
    assert.deepEqual(findReads('grep -rn form docs src'), ['docs/'])
    assert.deepEqual(findReads('rg form docs/pages/'), ['docs/pages/'])
  })

  it('leaves out what is written, moved or not a document', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const project = openProject(root)

    const commands = [
      'cat > docs/forms.md',
      'cat src/notes.md >> docs/forms.md',
      "sed -i 's/a/b/' docs/forms.md",
      'mv docs/forms.md docs/old.md',
      'echo "cat docs/forms.md"',
      'docplan search docs/forms.md',
      'cat docs/gone.md ../docs/forms.md',
      'ls docs',
      'grep -rn form .',
      '',
    ]

    for (const command of commands) {
      assert.deepEqual(findTerminalReads(project, { command, folder: root }), [], command)
    }
  })
})
