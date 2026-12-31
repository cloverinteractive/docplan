import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject, writeProjectFile } from '../../shared/__tests__/temporaryProject.js'
import { ADD_ON_PACKAGE } from '../addOn.js'
import { toDefaultWorkers } from '../indexMeaning.js'
import { readVectorKeys } from '../vectorStore.js'

const MEGABYTE = 1024 * 1024
const ADD_ON_FOLDER = `node_modules/${ADD_ON_PACKAGE}`

// Stands in for the model: it writes down how many texts it gets, and fails on one with "broken".
const PROGRAM = `
const fs = require('node:fs')
const { texts } = JSON.parse(fs.readFileSync(0, 'utf8'))
fs.appendFileSync(__dirname + '/calls.txt', texts.length + ' ')
if (texts.some((text) => text.includes('broken'))) throw new Error('The model is broken.')
process.stdout.write(texts.map((text) => Buffer.from([text.length % 256]).toString('base64') + '\\n').join(''))
`

function toAddOnPackage(protocol: number, model: string): string {
  return JSON.stringify({
    name: ADD_ON_PACKAGE,
    docplan: { protocol, program: 'embed.cjs', model },
  })
}

const PROJECT_FILES = {
  'docplan.config.json': '{}',
  'docs/forms.md': '# Forms\nIntro.\n## Sending\nA form goes to the server.',
  'docs/home.md': '# Home\nThe first page.',
  [`${ADD_ON_FOLDER}/package.json`]: toAddOnPackage(1, 'small'),
  [`${ADD_ON_FOLDER}/embed.cjs`]: PROGRAM,
}

function readCalls(root: string): string {
  return readFileSync(join(root, ADD_ON_FOLDER, 'calls.txt'), 'utf8').trim()
}

describe('docplan index', () => {
  it('makes a vector for each section, and only once', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.match(runCommand(['index'], root).output, /3 texts, 3 of them new, 0 old ones removed/)
    assert.match(runCommand(['index'], root).output, /3 texts, 0 of them new, 0 old ones removed/)
    assert.equal(readCalls(root), '3')
    assert.equal(readVectorKeys(root).size, 3)
  })

  it('makes only the vector of the section that changed, and removes the old one', (test) => {
    const root = createProject(test, PROJECT_FILES)

    runCommand(['index'], root)
    writeProjectFile(root, 'docs/home.md', '# Home\nAnother first page.')

    assert.match(runCommand(['index'], root).output, /3 texts, 1 of them new, 1 old ones removed/)
    assert.equal(readCalls(root), '3 1')
  })

  it('makes all of them again with another model', (test) => {
    const root = createProject(test, PROJECT_FILES)

    runCommand(['index'], root)
    writeProjectFile(root, `${ADD_ON_FOLDER}/package.json`, toAddOnPackage(1, 'large'))

    assert.match(runCommand(['index'], root).output, /3 texts, 3 of them new, 3 old ones removed/)
  })

  it('keeps what is done when it fails halfway, and goes on from there', (test) => {
    const sections = Array.from({ length: 40 }, (_, position) => `## Part ${position}\nText.`)

    const root = createProject(test, {
      ...PROJECT_FILES,
      'docs/long.md': ['# Long', ...sections, '## Last\nbroken'].join('\n'),
    })

    const progress: string[] = []

    const failure = runCommand(['index', '--workers', '1'], root, undefined, {
      writeProgress: (text) => {
        progress.push(text)
      },
    })

    assert.equal(failure.exitCode, 1)
    assert.match(failure.errorOutput, /docplan-meaning failed: [^]*The model is broken/)
    assert.match(progress.join(''), /^32 of 44 texts, about \d+ seconds left\n$/)
    assert.equal(readVectorKeys(root).size, 32)

    writeProjectFile(root, 'docs/long.md', ['# Long', ...sections].join('\n'))

    assert.match(runCommand(['index', '--workers', '1'], root).output, /43 texts, 11 of them new/)
  })

  it('says how to install the add-on, and creates nothing without it', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/home.md': '# Home\nThe first page.',
    })

    const { exitCode, errorOutput } = runCommand(['index'], root)

    assert.equal(exitCode, 1)
    assert.match(errorOutput, /npm install --save-dev @cloverinteractive\/docplan-meaning/)
    assert.equal(existsSync(join(root, '.docplan')), false)
  })

  it('asks for an update when the add-on talks in another way', (test) => {
    const root = createProject(test, {
      ...PROJECT_FILES,
      [`${ADD_ON_FOLDER}/package.json`]: toAddOnPackage(2, 'small'),
    })

    assert.match(runCommand(['index'], root).errorOutput, /Update both to their latest versions/)
  })

  it('rejects a number of workers that is not one', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.match(runCommand(['index', '--workers', 'all'], root).errorOutput, /--workers must be/)
  })

  // Windows has no signals.
  it(
    'says that memory may be the reason when the program is stopped',
    { skip: process.platform === 'win32' },
    (test) => {
      const root = createProject(test, {
        ...PROJECT_FILES,
        [`${ADD_ON_FOLDER}/embed.cjs`]: "process.kill(process.pid, 'SIGKILL')",
      })

      assert.match(
        runCommand(['index'], root).errorOutput,
        /was stopped \(SIGKILL\), often for lack of memory/,
      )
    },
  )
})

describe('toDefaultWorkers', () => {
  it('leaves a core free, and never uses more than three threads', () => {
    assert.equal(toDefaultWorkers(16, 0), 3)
    assert.equal(toDefaultWorkers(3, 0), 2)
    assert.equal(toDefaultWorkers(1, 0), 1)
  })

  it('uses fewer threads in a container with little memory', () => {
    assert.equal(toDefaultWorkers(16, 1024 * MEGABYTE), 2)
    assert.equal(toDefaultWorkers(16, 256 * MEGABYTE), 1)
    // What some systems say when there is no limit.
    assert.equal(toDefaultWorkers(16, 2 ** 63), 3)
  })
})
