import assert from 'node:assert/strict'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { HELP_TEXT } from '../helpText.js'
import { runCommand } from '../runCommand.js'
import { createProject, writeProjectFile } from '../shared/__tests__/temporaryProject.js'
import { writeRows } from '../shared/sqlite.js'

const PROJECT_FILES = {
  'docplan.config.json': '{ "synonyms": [["slider", "carousel"]] }',
  'README.md': '# Shop\nHow to install it.',
  'docs/forms.md':
    '---\ntitle: Forms\nsummary: How forms are sent\nkeywords: questionnaire\n---\n# Forms\nIntro.\n## Sending\nA form goes to the server.',
  'docs/home.md': "# Home\nIt's the page with the carousel.",
  'docs/my_notes.md': '# Notes\nThe server is small.',
  'docs/myXnotes.md': '# Other notes\nThe server is large.',
  'docs/plans/01-server.md':
    '---\ntitle: Server\nstatus: ready\nsuggested_model: claude-opus-5-6\n---\n# Sending\nA form goes to the server.',
  'docs/plans/done/00-old.md': '# Old\nThe archived zebra.',
}

function readFoundPaths(output: string): readonly string[] {
  return [...output.matchAll(/^(\S+\.md):\d+-\d+/gm)].map((match) => match[1] ?? '')
}

describe('runCommand', () => {
  it('shows the help when asked, and when called with nothing', () => {
    const expectedResult = { exitCode: 0, output: HELP_TEXT, errorOutput: '' }

    assert.deepEqual(runCommand(['--help'], tmpdir()), expectedResult)
    assert.deepEqual(runCommand(['search', '-h'], tmpdir()), expectedResult)
    assert.deepEqual(runCommand([], tmpdir()), expectedResult)
  })

  it('shows the version of the package', () => {
    assert.match(runCommand(['--version'], tmpdir()).output, /^\d+\.\d+\.\d+\n$/)
  })

  it('fails on an unknown command or option, without a stack trace', () => {
    const wrongCommand = runCommand(['serch'], tmpdir())
    const wrongOption = runCommand(['search', 'form', '--colour'], tmpdir())

    assert.equal(wrongCommand.exitCode, 1)
    assert.match(wrongCommand.errorOutput, /Unknown command: serch/)
    assert.equal(wrongOption.exitCode, 1)
    assert.match(wrongOption.errorOutput, /--colour/)
    assert.doesNotMatch(wrongOption.errorOutput, /\n\s+at /)
  })

  it('says where an error happened when DOCPLAN_DEBUG is set', (test) => {
    process.env.DOCPLAN_DEBUG = '1'

    test.after(() => {
      delete process.env.DOCPLAN_DEBUG
    })

    const wrongCommand = runCommand(['serch'], tmpdir())
    const failedHook = runCommand(['hook', 'document-saved'], tmpdir(), () => 'not JSON')

    assert.match(wrongCommand.errorOutput, /Unknown command: serch[^]*\n\s+at /)
    assert.equal(failedHook.exitCode, 1)
    assert.match(failedHook.errorOutput, /JSON[^]*\n\s+at /)
  })
})

describe('--path', () => {
  it('means the whole project when it is a dot', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const everything = runCommand(['list'], root).output

    assert.equal(runCommand(['list', '--path', '.'], root).output, everything)
    assert.equal(runCommand(['list', '--path', './'], root).output, everything)

    assert.match(
      runCommand(['search', 'questionnaire', '--path', '.'], root).output,
      /^docs\/forms/,
    )
  })

  it('says so when no document starts with it, instead of asking for other words', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const expectedText = /^No document's path starts with "dcos"\./

    assert.match(runCommand(['list', '--path', 'dcos'], root).output, expectedText)
    assert.match(runCommand(['search', 'form', '--path', 'dcos'], root).output, expectedText)
  })

  it('says where documents are expected when there are none', (test) => {
    const root = createProject(test, { 'docplan.config.json': '{}' })

    assert.match(runCommand(['list'], root).output, /^There are no documents yet\./)
    assert.match(runCommand(['search', 'form'], root).output, /^There are no documents yet\./)
  })
})

describe('docplan search', () => {
  it('prints the lines and headings of the section that matches', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const { output } = runCommand(['search', 'sending', 'form'], root)

    assert.match(output, /^docs\/forms\.md:8-9 {2}Forms > Sending\n/)
  })

  it('ranks a doc above a plan that matches as well', (test) => {
    const text = '# Sending\nThe letter goes out.'

    // Indexed after the plan, so it would lose a tie.
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/plans/01.md': text,
      'docs/z.md': text,
    })

    assert.deepEqual(readFoundPaths(runCommand(['search', 'letter'], root).output), [
      'docs/z.md',
      'docs/plans/01.md',
    ])
  })

  it("puts a plan's other sections, and its pull request's, after the docs", (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/plans/01-letters.md': '# Letter\nA letter.\n## Letter box\nA letter box.',
      'docs/plans/01-letters.pr.md': '# Letter\nThe letter.',
      'docs/plans/02-stamps.md': '# Letter stamps\nA letter needs one.',
      'docs/post.md':
        '# Post\nThe office opens every day from nine to five, and someone there takes your letter.',
    })

    const allPaths = readFoundPaths(runCommand(['search', 'letter'], root).output)
    const planPaths = runCommand(['search', 'letter', '--path', 'docs/plans/'], root).output

    // One section of each plan, the doc, and then the plan's other two.
    assert.equal(allPaths.indexOf('docs/post.md'), 2)
    assert.equal(allPaths.length, 5)
    assert.equal(readFoundPaths(planPaths).length, 4)
  })

  it('finds a camel case name by its words, and the words by the name', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/parts.md': '# Parts\nUse `ContactDialog`.',
      'docs/words.md': '# Words\nThe contact dialog closes itself.',
      'docs/other.md': '# Other\nA dialog, and how to contact us.',
    })

    assert.ok(
      readFoundPaths(runCommand(['search', 'contact dialog'], root).output).includes(
        'docs/parts.md',
      ),
    )

    assert.deepEqual(
      readFoundPaths(runCommand(['search', 'ContactDialog'], root).output).toSorted(),
      ['docs/parts.md', 'docs/words.md'],
    )
  })

  it('finds a task id without the other tasks', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/one.md': '# One\nBuilt in ABC-12.',
      'docs/two.md': '# Two\nBuilt in ABC-13.',
    })

    assert.deepEqual(readFoundPaths(runCommand(['search', 'ABC-12'], root).output), ['docs/one.md'])
  })

  it('finds a document by its keywords, and a section by a synonym', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.deepEqual(
      [...new Set(readFoundPaths(runCommand(['search', 'questionnaire'], root).output))],
      ['docs/forms.md'],
    )

    assert.deepEqual(readFoundPaths(runCommand(['search', 'sliders'], root).output), [
      'docs/home.md',
    ])
  })

  it('leaves finished plans out', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.match(runCommand(['search', 'zebra'], root).output, /No section matches "zebra"/)
  })

  it('takes the path as plain text, not as a pattern', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const { output } = runCommand(['search', 'server', '--path', 'docs/my_'], root)

    assert.deepEqual(readFoundPaths(output), ['docs/my_notes.md'])
  })

  it('notices a document that was changed, added or removed', (test) => {
    const root = createProject(test, PROJECT_FILES)

    runCommand(['search', 'server'], root)
    writeProjectFile(root, 'docs/home.md', '# Home\nNow with a giraffe.')

    assert.deepEqual(readFoundPaths(runCommand(['search', 'giraffe'], root).output), [
      'docs/home.md',
    ])

    writeProjectFile(root, 'docs/new.md', '# New\nAn elephant.')

    assert.deepEqual(readFoundPaths(runCommand(['search', 'elephant'], root).output), [
      'docs/new.md',
    ])

    rmSync(join(root, 'docs/new.md'))
    assert.match(runCommand(['search', 'elephant'], root).output, /No section matches/)
  })

  it('builds the index for someone who has none, and again when it is damaged', (test) => {
    const root = createProject(test, PROJECT_FILES)
    const indexPath = join(root, '.docplan', 'index.db')
    const search = () => runCommand(['search', 'sending'], root)

    assert.equal(existsSync(indexPath), false)

    const firstResult = search()

    assert.equal(firstResult.exitCode, 0)
    assert.match(firstResult.output, /^docs\/forms\.md/)

    writeFileSync(indexPath, 'This is not a database.')
    assert.deepEqual(search(), firstResult)

    writeFileSync(indexPath, '')
    assert.deepEqual(search(), firstResult)

    // Everything but the table that a search reads, so it only fails once the search has started.
    writeRows(indexPath, 'DROP TABLE sections;', [])
    assert.deepEqual(search(), firstResult)
  })

  it('hides its index from git', (test) => {
    const root = createProject(test, PROJECT_FILES)

    runCommand(['search', 'server'], root)
    assert.ok(existsSync(join(root, '.docplan', '.gitignore')))
  })

  it('rejects a wrong limit and an empty question', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.match(runCommand(['search', 'form', '--limit', 'many'], root).errorOutput, /--limit/)
    assert.match(runCommand(['search', 'what is the'], root).errorOutput, /what to search for/)
  })
})

describe('docplan search in a long section', () => {
  const LONG_DOCUMENT = [
    '# Post office',
    ...Array.from({ length: 60 }, () => `\n${'Something else happens here. '.repeat(3)}`),
    '\nA zebra stamp costs more.',
  ].join('\n')

  const LONG_FILES = { 'docplan.config.json': '{}', 'docs/post.md': LONG_DOCUMENT }

  it('gives the lines of the part that matches, and where the section is', (test) => {
    const root = createProject(test, LONG_FILES)

    assert.match(
      runCommand(['search', 'zebra'], root).output,
      /^docs\/post\.md:\d{2,}-123 {2}Post office {2}\(part of 1-123\)\n[\s\S]*\nA zebra stamp costs more\.\n$/,
    )

    // Only the heading has the word, so no part is better than the others.
    assert.match(
      runCommand(['search', 'office'], root).output,
      /^docs\/post\.md:(?:1-\d+ {2}Post office {2}\(part of 1-123\)|1-123 {2}Post office)\n/,
    )
  })

  it('gives the part with the answer, not the question that ends the section', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/post.md': LONG_DOCUMENT.replace(
        '# Post office\n',
        '# Post office\n\nA zebra stamp costs 4 euros.\n',
      ).replace('A zebra stamp costs more.', 'How much does a zebra stamp cost?'),
    })

    const { output } = runCommand(['search', 'how much does a zebra stamp cost'], root)

    assert.match(output, /^docs\/post\.md:1-\d+ {2}Post office {2}\(part of 1-\d+\)\n/)
    assert.match(output, /costs 4 euros/)
  })

  it('measures whether that part has the answer', (test) => {
    const question = { question: 'zebra', path: 'docs/post.md', heading: 'Post office' }

    const benchmark = (text: string) =>
      runCommand(
        ['benchmark'],
        createProject(test, {
          ...LONG_FILES,
          'docplan.questions.json': JSON.stringify([{ ...question, text }]),
        }),
      )

    assert.match(benchmark('zebra stamp').output, /^Found first: 1\/1$/m)

    const { output } = benchmark('# Post office')

    assert.match(output, /^miss .* zebra\n +other lines of the right section: #1$/m)
    assert.match(output, /^Missed: 0 ranked too low, 0 without a match, 1 at other lines$/m)
    assert.match(benchmark('giraffe').errorOutput, /no line with "giraffe" under "Post office"/)
  })
})

describe('what docplan search prints', () => {
  const FILES = {
    'docplan.config.json': '{}',
    'docs/letters.md': '# Letter\nIt goes out.\n\nAt nine.\n## Letter box\nIt comes in.\n',
  }

  it('gives the text of the best section, and only the lines of the others', (test) => {
    const root = createProject(test, FILES)

    assert.equal(
      runCommand(['search', 'letter nine'], root).output,
      [
        'docs/letters.md:1-4  Letter',
        '# Letter\nIt goes out.\n\nAt nine.',
        '',
        'Other matches, by their lines:',
        '',
        'docs/letters.md:5-6  Letter > Letter box',
        '    ## [Letter] box It comes in.',
        '',
      ].join('\n'),
    )
  })

  it('gives only the lines with --brief, which --full contradicts', (test) => {
    const root = createProject(test, FILES)
    const { output } = runCommand(['search', 'letter', '--brief'], root)

    assert.doesNotMatch(output, /Other matches|^# Letter/m)
    assert.equal(readFoundPaths(output).length, 2)
    assert.match(runCommand(['search', 'a', '--brief', '--full'], root).errorOutput, /opposite/)
  })

  it('gives only the lines of a best section that is very long', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/letters.md': `# Letter\n${'The letter goes out.\n'.repeat(500)}`,
    })

    assert.ok(runCommand(['search', 'letter'], root).output.length < 1000)
  })
})

describe('docplan search --full', () => {
  it('prints the best section whole however long, and only the lines of what does not fit', (test) => {
    const longText = 'The letter goes out.\n'.repeat(500)

    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/letters.md': `# Letter\n${longText}`,
      'docs/other.md': `# Other\n${longText}`,
    })

    const { output } = runCommand(['search', 'letter', '--full'], root)

    assert.match(output, /^== docs\/letters\.md:1-501 {2}Letter\n/)
    assert.equal(output.split('The letter goes out.\n').length - 1, 500)

    assert.match(
      output,
      /\nNot printed whole, to keep this short:\n\ndocs\/other\.md:1-501 {2}Other\n/,
    )
  })

  it('prints several when they fit', (test) => {
    const root = createProject(test, {
      'docplan.config.json': '{}',
      'docs/letters.md': '# Letter\nIt goes out.\n## Letter box\nIt comes in.\n',
    })

    const { output } = runCommand(['search', 'letter', '--full'], root)

    assert.equal(output.split('== docs/letters.md').length - 1, 2)
    assert.doesNotMatch(output, /Not printed whole/)
  })
})

describe('docplan list', () => {
  it('shows the status, model and summary of the documents under a path', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.equal(
      runCommand(['list', '--path', 'docs/plans/'], root).output,
      'docs/plans/01-server.md  [ready, run with claude-opus-5-6]  Server\n',
    )

    assert.match(runCommand(['list'], root).output, /^docs\/forms\.md {2}How forms are sent$/m)
  })
})

describe('docplan benchmark', () => {
  it('counts the questions whose section was found', (test) => {
    const questions = [
      { question: 'sending form', path: 'docs/forms.md', heading: 'Sending' },
      { question: 'zebra', path: 'docs/home.md', heading: 'Home' },
    ]

    const root = createProject(test, {
      ...PROJECT_FILES,
      'docplan.questions.json': JSON.stringify(questions),
    })

    const { output } = runCommand(['benchmark'], root)

    assert.match(output, /Found first: 1\/2/)
    assert.match(output, /Found in the top 5: 1\/2/)

    assert.match(
      output,
      /^miss .* zebra\n +no match\n +not in the section: zebra\n +came first: nothing$/m,
    )

    assert.match(output, /^Missed: 0 ranked too low, 1 without a match$/m)
    assert.match(output, /^Saved on the question in the middle: -?\d+%/m)
  })

  it('gives the rank of a section below the first five, which is still a miss', (test) => {
    const letterDocuments = Object.fromEntries(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => [`docs/${name}.md`, '# Letter\nA letter.\n']),
    )

    const root = createProject(test, {
      'docplan.config.json': '{}',
      ...letterDocuments,
      'docs/post.md': `# Post\nA letter.\n${'Something else.\n'.repeat(50)}`,
      'docplan.questions.json': JSON.stringify([
        { question: 'which letters have stamps', path: 'docs/post.md', heading: 'Post' },
      ]),
    })

    const { output } = runCommand(['benchmark'], root)

    assert.match(
      output,
      /^miss .* stamps\n +ranked too low: #7\n +not in the section: stamps\n +came first: docs\/a\.md/m,
    )

    assert.match(output, /^Found in the top 5: 0\/1\nMissed: 1 ranked too low, 0 without a match$/m)
  })

  it('says nothing about misses when there are none', (test) => {
    const root = createProject(test, {
      ...PROJECT_FILES,
      'docplan.questions.json': JSON.stringify([
        { question: 'sending form', path: 'docs/forms.md', heading: 'Sending' },
      ]),
    })

    assert.doesNotMatch(runCommand(['benchmark'], root).output, /miss/i)
  })

  it('shows what came first instead of the section it expected', (test) => {
    const root = createProject(test, {
      ...PROJECT_FILES,
      'docplan.questions.json': JSON.stringify([
        { question: 'sending form', path: 'docs/home.md', heading: 'Home' },
      ]),
    })

    assert.match(
      runCommand(['benchmark'], root).output,
      /came first: docs\/forms\.md {2}Forms > Sending$/m,
    )
  })

  it('names every question whose document or section is gone, instead of missing them', (test) => {
    const root = createProject(test, {
      ...PROJECT_FILES,
      'docplan.questions.json': JSON.stringify([
        { question: 'sending form', path: 'docs/forms.md', heading: 'Sending' },
        { question: 'prices', path: 'docs/forms.md', heading: 'Prices' },
        { question: 'stamps', path: 'docs/stamps.md', heading: 'Stamps' },
      ]),
    })

    const { exitCode, errorOutput } = runCommand(['benchmark'], root)

    assert.equal(exitCode, 1)

    assert.equal(
      errorOutput,
      [
        'docplan.questions.json is out of date:',
        '- "prices": docs/forms.md has no section under "Prices"',
        '- "stamps": docs/stamps.md doesn\'t exist',
        '',
      ].join('\n'),
    )
  })

  it('says how to start when there are no questions', (test) => {
    const root = createProject(test, PROJECT_FILES)

    assert.match(
      runCommand(['benchmark'], root).errorOutput,
      /docplan\.questions\.json doesn't exist/,
    )
  })
})
