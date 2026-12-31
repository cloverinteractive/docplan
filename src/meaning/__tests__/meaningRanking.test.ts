import assert from 'node:assert/strict'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject, writeProjectFile } from '../../shared/__tests__/temporaryProject.js'
import { ADD_ON_PACKAGE } from '../addOn.js'

const ADD_ON_FOLDER = `node_modules/${ADD_ON_PACKAGE}`

// Stands in for the model. It knows two meanings, taking an offer back and pictures, each with several words.
const PROGRAM = `
const { texts } = JSON.parse(require('node:fs').readFileSync(0, 'utf8'))
const MEANINGS = [/withdraw|take back|undo/i, /photo|picture|image/i]
for (const text of texts) {
  if (text.includes('broken')) throw new Error('The model is broken.')
  const vector = Float32Array.from([...MEANINGS.map((meaning) => (meaning.test(text) ? 1 : 0)), 0.1])
  console.log(Buffer.from(vector.buffer).toString('base64'))
}
`

const DOCUMENTS = {
  'docplan.config.json': '{}',
  'docs/a-prices.md': '# Prices\nAn offer has a price.',
  'docs/b-bids.md': '# Bids\nA pro withdraws a bid at any time.',
  'docs/c-photos.md': '# Photos\nUp to four for each job.',
}

const PROJECT_FILES = {
  ...DOCUMENTS,
  [`${ADD_ON_FOLDER}/package.json`]: JSON.stringify({
    docplan: { protocol: 1, program: 'embed.cjs', model: 'small' },
  }),
  [`${ADD_ON_FOLDER}/embed.cjs`]: PROGRAM,
}

type Run = {
  readonly paths: readonly string[]
  readonly output: string
  readonly notes: string
  readonly started: readonly (readonly string[])[]
}

function run(root: string, commandArguments: readonly string[]): Run {
  const notes: string[] = []
  const started: (readonly string[])[] = []

  const { output } = runCommand(commandArguments, root, undefined, {
    writeProgress: (text) => {
      notes.push(text)
    },
    startCommand: (startedArguments) => {
      started.push(startedArguments)
    },
  })

  const paths = [...output.matchAll(/^(\S+\.md):\d+-\d+/gm)].map((match) => match[1] ?? '')

  return { paths, output, notes: notes.join(''), started }
}

describe('docplan search, by meaning', () => {
  it('finds a section that says it in other words', (test) => {
    const root = createProject(test, PROJECT_FILES)

    run(root, ['index'])

    const { paths, notes, started } = run(root, ['search', 'undo it'])

    assert.equal(paths[0], 'docs/b-bids.md')
    assert.equal(notes, '')
    assert.deepEqual(started, [])
  })

  it('keeps first a section with the words of the question', (test) => {
    const root = createProject(test, PROJECT_FILES)

    run(root, ['index'])

    assert.equal(run(root, ['search', 'offer price picture']).paths[0], 'docs/a-prices.md')
  })

  it('searches for a code name only by its words', (test) => {
    const root = createProject(test, PROJECT_FILES)

    run(root, ['index'])

    // By meaning, both would find something.
    assert.deepEqual(run(root, ['search', 'undoIt']).paths, [])
    assert.deepEqual(run(root, ['search', 'MAX_PICTURES']).paths, [])
  })

  it('stays in the folder that was asked for', (test) => {
    const root = createProject(test, PROJECT_FILES)

    run(root, ['index'])

    assert.deepEqual(run(root, ['search', 'undo it', '--path', 'docs/c']).paths, [
      'docs/c-photos.md',
    ])
  })

  it('shows only the closest section of the open plans', (test) => {
    const root = createProject(test, {
      ...PROJECT_FILES,
      'docs/plans/01.md': '---\nstatus: ready\n---\n# Undo\nFirst.\n## Undo more\nSecond.',
    })

    run(root, ['index'])

    const { paths } = run(root, ['search', 'withdrawing it'])

    assert.equal(paths.filter((path) => path === 'docs/plans/01.md').length, 1)
  })

  it('keeps the place of a section that has just changed, and updates it in the background', (test) => {
    const root = createProject(test, PROJECT_FILES)

    run(root, ['index'])
    writeProjectFile(root, 'docs/a-prices.md', '# Prices\nAn offer has one price.')

    const { paths, notes, started } = run(root, ['search', 'offer price'])

    assert.equal(paths[0], 'docs/a-prices.md')
    assert.equal(notes, '')
    assert.deepEqual(started, [['index', '--workers', '1']])
    // One update is enough for several searches in a row.
    assert.deepEqual(run(root, ['search', 'offer price']).started, [])
  })

  it('searches by words before the first index, and says so apart from the answer', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const { paths, output, notes, started } = run(root, ['search', 'offer'])

    assert.deepEqual(paths, ['docs/a-prices.md'])
    assert.match(notes, /^Searched only by words\. .*aren't ready.*: 3\. Run "docplan index"\.\n$/)
    assert.doesNotMatch(output, /only by words/)
    assert.deepEqual(started, [])
  })

  it('searches by words when the model fails', (test) => {
    const root = createProject(test, PROJECT_FILES)

    run(root, ['index'])

    const { paths, notes } = run(root, ['search', 'broken offer'])

    assert.deepEqual(paths, ['docs/a-prices.md'])
    assert.match(notes, /Searched only by words\. [^]*The model is broken/)
  })

  it('says nothing about meaning without the add-on', (test) => {
    const root = createProject(test, DOCUMENTS)
    const { paths, notes } = run(root, ['search', 'offer'])

    assert.deepEqual(paths, ['docs/a-prices.md'])
    assert.equal(notes, '')
  })
})

const BENCHMARK_FILES = {
  ...PROJECT_FILES,
  'docplan.questions.json': JSON.stringify([
    { question: 'undo it', path: 'docs/b-bids.md', heading: 'Bids' },
  ]),
}

describe('docplan benchmark, by meaning', () => {
  it('says which search it measured', (test) => {
    const root = createProject(test, BENCHMARK_FILES)

    const { output: outputBefore } = run(root, ['benchmark'])

    run(root, ['index'])

    const { output } = run(root, ['benchmark'])

    assert.match(outputBefore, /^Searched only by words\. .*aren't ready.*: 3\./)
    assert.match(outputBefore, /Found first: 0\/1/)
    assert.match(output, /^Searched by words and by meaning\.\n/)
    assert.match(output, /Found first: 1\/1/)
  })

  it('says when the earlier run used another search', (test) => {
    const root = createProject(test, BENCHMARK_FILES)

    run(root, ['benchmark'])
    run(root, ['index'])

    assert.match(
      run(root, ['benchmark']).output,
      /^That run searched only by words, and this one also by meaning\./m,
    )

    assert.doesNotMatch(run(root, ['benchmark']).output, /That run/)

    rmSync(join(root, '.docplan/meaning.db'))

    assert.match(
      run(root, ['benchmark']).output,
      /^That run also searched by meaning, and this one only by words\./m,
    )
  })

  it('says nothing about the search of a run that an earlier version kept', (test) => {
    const root = createProject(test, BENCHMARK_FILES)

    const keptPath = join(root, '.docplan/benchmark.json')

    run(root, ['benchmark'])

    const kept = JSON.parse(readFileSync(keptPath, 'utf8')) as Record<string, unknown>

    writeFileSync(keptPath, JSON.stringify({ ...kept, isByMeaning: undefined }))
    run(root, ['index'])

    const { output } = run(root, ['benchmark'])

    assert.match(output, /^Up: 1$/m)
    assert.doesNotMatch(output, /That run/)
  })
})
