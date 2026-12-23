import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** What docplan keeps on this computer: the index, and the record of its use. */
export const LOCAL_FOLDER = '.docplan'

/** Creates the folder, and hides all of it from git without touching the project's own .gitignore. */
export function createLocalFolder(root: string): void {
  mkdirSync(join(root, LOCAL_FOLDER), { recursive: true })
  writeFileSync(join(root, LOCAL_FOLDER, '.gitignore'), '*\n')
}
