import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Some Windows editors start a file with it. It can't be seen, but a header or a heading after it isn't the first
// thing in the file any more.
const BYTE_ORDER_MARK_PATTERN = /^\uFEFF/

/** The text of a file of the project. */
export function readTextFile(root: string, path: string): string {
  return readFileSync(join(root, path), 'utf8').replace(BYTE_ORDER_MARK_PATTERN, '')
}
