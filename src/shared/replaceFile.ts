// Puts a finished file in the place of another, while other processes may be reading it.

import { renameSync } from 'node:fs'

const WAIT_MILLISECONDS = 2000
const PAUSE_MILLISECONDS = 20

// What Windows answers while another process has the file open.
const BUSY_CODES: ReadonlySet<string | undefined> = new Set(['EACCES', 'EBUSY', 'EPERM'])

function isBusyError(error: unknown): boolean {
  return error instanceof Error && BUSY_CODES.has((error as NodeJS.ErrnoException).code)
}

function pause(): void {
  const neverChanged = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))

  Atomics.wait(neverChanged, 0, 0, PAUSE_MILLISECONDS)
}

/** Whether the file was renamed. False when the other one is busy and there is still time to wait. */
function tryToRename(newPath: string, path: string, endTime: number): boolean {
  try {
    renameSync(newPath, path)

    return true
  } catch (error) {
    if (!isBusyError(error) || Date.now() >= endTime) {
      throw error
    }

    return false
  }
}

/**
 * Renames a file over another one. Windows refuses while someone has the old one open, such as a second
 * search that reads the index, so it tries again for a moment before it fails with the real reason.
 */
export function replaceFile(newPath: string, path: string): void {
  const endTime = Date.now() + WAIT_MILLISECONDS

  while (!tryToRename(newPath, path, endTime)) {
    pause()
  }
}
