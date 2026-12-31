import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { runCommand } from '../../runCommand.js'
import { createProject, writeProjectFile } from '../../shared/__tests__/temporaryProject.js'

const QUESTIONS = [
  { question: 'zebra stamp', path: 'docs/post.md', heading: 'Post office' },
  { question: 'violin strings', path: 'docs/music.md', heading: 'Music room' },
]

const PROJECT_FILES = {
  'docplan.config.json': '{}',
  'docplan.questions.json': JSON.stringify(QUESTIONS),
  'docs/post.md': '# Post office\nThe zebra is on every stamp that we sell.\n',
  'docs/music.md': '# Music room\nThe violin has four strings.\n',
}

const COMPETING_PATH = 'docs/animals.md'
const COMPETING_TEXT = '# Zebra stamp\nZebra stamp, zebra stamp.\n'

function benchmark(root: string, ...options: readonly string[]): string {
  const { exitCode, output } = runCommand(['benchmark', ...options], root)

  assert.equal(exitCode, 0)

  return output
}

describe('docplan benchmark, compared with the run before', () => {
  it('compares nothing the first time, and then says when nothing moved', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.doesNotMatch(benchmark(root), /Since the run/)
    assert.match(benchmark(root), /^Since the run of \d{4}-\d{2}-\d{2}: nothing moved\.$/m)
  })

  it('names the question that a new document pushed down, and what took its place', (test) => {
    const root = createProject(test, PROJECT_FILES)

    benchmark(root)
    writeProjectFile(root, COMPETING_PATH, COMPETING_TEXT)

    const output = benchmark(root)

    assert.match(
      output,
      /^Since the run of .*, it got worse:\nFound first: 2 to 1\. Found: 2 to 2\./m,
    )

    assert.match(
      output,
      /^Down: 1\n {2}#1 to #2: zebra stamp\n {4}now first: docs\/animals\.md {2}Zebra/m,
    )

    assert.match(output, /^Most of the added tokens:\n {2}\+\d+: zebra stamp$/m)
    assert.doesNotMatch(output, /^Up/m)
  })

  it('replaces the earlier run, except with --keep', (test) => {
    const root = createProject(test, PROJECT_FILES)

    benchmark(root)
    writeProjectFile(root, COMPETING_PATH, COMPETING_TEXT)

    assert.match(benchmark(root, '--keep'), /^Down: 1$/m)
    assert.match(benchmark(root, '--keep'), /^Down: 1$/m)
    assert.match(benchmark(root), /^Down: 1$/m)
    assert.match(benchmark(root), /nothing moved/)

    writeProjectFile(root, COMPETING_PATH, '# Animals\nGiraffes.\n')

    assert.match(
      benchmark(root),
      /^Since the run of [\d-]+:\n.*\nUp: 1\n {2}#2 to #1: zebra stamp$/m,
    )
  })

  it('leaves new questions out of the comparison', (test) => {
    const root = createProject(test, PROJECT_FILES)

    benchmark(root)

    const newQuestion = { question: 'four', path: 'docs/music.md', heading: 'Music room' }

    writeProjectFile(root, 'docplan.questions.json', JSON.stringify([...QUESTIONS, newQuestion]))
    assert.match(benchmark(root), /nothing moved\.\nNew questions, not compared: 1$/m)

    const onlyQuestion = { ...newQuestion, question: 'strings' }

    writeProjectFile(root, 'docplan.questions.json', JSON.stringify([onlyQuestion]))
    assert.match(benchmark(root), /no question is the same/)
  })

  it('compares a question whose answer moved to another document', (test) => {
    const root = createProject(test, PROJECT_FILES)

    benchmark(root)
    writeProjectFile(root, 'docs/post.md', '# Post office\nWe sell stamps.\n')
    writeProjectFile(root, 'docs/zoo.md', '# Zoo\nThe zebra is on every stamp that we sell.\n')
    writeProjectFile(root, COMPETING_PATH, COMPETING_TEXT)

    const movedQuestion = { question: 'zebra stamp', path: 'docs/zoo.md', heading: 'Zoo' }

    writeProjectFile(
      root,
      'docplan.questions.json',
      JSON.stringify([movedQuestion, ...QUESTIONS.slice(1)]),
    )

    const output = benchmark(root)

    assert.match(output, /^Down: 1\n {2}#1 to #2: zebra stamp$/m)
    assert.match(output, /^Questions that expect another place now, still compared: 1$/m)
    assert.doesNotMatch(output, /New questions/)
  })

  it('compares a question whose heading changed', (test) => {
    const root = createProject(test, PROJECT_FILES)

    benchmark(root)
    writeProjectFile(root, 'docs/music.md', '# Concert hall\nThe violin has four strings.\n')

    const renamedQuestion = {
      question: 'violin strings',
      path: 'docs/music.md',
      heading: 'Concert hall',
    }

    writeProjectFile(
      root,
      'docplan.questions.json',
      JSON.stringify([...QUESTIONS.slice(0, 1), renamedQuestion]),
    )

    const output = benchmark(root)

    assert.match(output, /^Questions that expect another place now, still compared: 1$/m)
    assert.doesNotMatch(output, /New questions/)
  })

  it('takes a second question with the same words as a new one', (test) => {
    const root = createProject(test, PROJECT_FILES)

    benchmark(root)

    const sameWords = { question: 'zebra stamp', path: 'docs/music.md', heading: 'Music room' }

    writeProjectFile(root, 'docplan.questions.json', JSON.stringify([...QUESTIONS, sameWords]))

    const output = benchmark(root)

    assert.match(output, /nothing moved\.\nNew questions, not compared: 1$/m)
    assert.doesNotMatch(output, /expect another place/)
  })

  it('does not guess which question moved when several have the same words', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const [zebraQuestion, violinQuestion] = QUESTIONS
    const sameWords = { ...violinQuestion, question: 'zebra stamp' }

    writeProjectFile(
      root,
      'docplan.questions.json',
      JSON.stringify([zebraQuestion, sameWords, violinQuestion]),
    )

    benchmark(root)
    writeProjectFile(root, 'docs/zoo.md', '# Zoo\nThe zebra is on every stamp that we sell.\n')

    const movedQuestion = { question: 'zebra stamp', path: 'docs/zoo.md', heading: 'Zoo' }

    writeProjectFile(
      root,
      'docplan.questions.json',
      JSON.stringify([movedQuestion, sameWords, violinQuestion]),
    )

    assert.match(benchmark(root), /^New questions, not compared: 1$/m)
  })

  it('starts over when the kept run cannot be understood', (test) => {
    const root = createProject(test, PROJECT_FILES)

    writeProjectFile(root, '.docplan/benchmark.json', '{ broken')
    assert.doesNotMatch(benchmark(root, '--keep'), /Since the run/)
    assert.match(benchmark(root, '--keep'), /nothing moved/)
  })
})
