import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'

export function writeProjectFile(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

/** A folder with these files, removed after the test. */
export function createProject(test: TestContext, files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'docplan-test-'))

  test.after(() => {
    rmSync(root, { recursive: true, force: true })
  })

  for (const [path, text] of Object.entries(files)) {
    writeProjectFile(root, path, text)
  }

  return root
}
