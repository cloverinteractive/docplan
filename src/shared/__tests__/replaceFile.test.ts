import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { createProject } from './temporaryProject.js'
import { replaceFile } from '../replaceFile.js'

// Keeps the file from being replaced for a moment: on Windows by having it open in SQLite, as a search
// does, and elsewhere by locking its folder.
const HOLDER_SCRIPT = `
  const { chmodSync } = require('node:fs')
  const { DatabaseSync } = require('node:sqlite')
  const [path, folder] = process.argv.slice(1)
  const database = new DatabaseSync(path)
  database.exec('PRAGMA user_version;')
  chmodSync(folder, 0o500)
  console.log('held')
  setTimeout(() => {
    chmodSync(folder, 0o700)
    database.close()
  }, 300)
`

describe('replaceFile', () => {
  it('waits for a file that another process is using', async (test) => {
    const root = createProject(test, { 'index/old.db': '', 'index/new.db': 'new' })
    const path = join(root, 'index', 'old.db')
    const holder = spawn(process.execPath, ['-e', HOLDER_SCRIPT, path, dirname(path)])
    const holderExit = once(holder, 'exit')

    await once(holder.stdout, 'data')

    try {
      replaceFile(join(root, 'index', 'new.db'), path)
    } finally {
      // It unlocks the folder, which can't be removed before.
      await holderExit
    }

    assert.equal(readFileSync(path, 'utf8'), 'new')
  })

  it('fails at once when there is nothing to put in its place', (test) => {
    const root = createProject(test, { 'old.db': 'old' })

    assert.throws(() => {
      replaceFile(join(root, 'new.db'), join(root, 'old.db'))
    }, /ENOENT/)

    assert.equal(readFileSync(join(root, 'old.db'), 'utf8'), 'old')
  })
})
