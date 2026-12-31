// The add-on that turns texts into vectors: a package of its own, since a model is a hundred times bigger than
// docplan. docplan starts its program and never loads the model itself, so it can't fail with it.

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

export const ADD_ON_PACKAGE = '@cloverinteractive/docplan-meaning'

// How docplan and the add-on talk. Raised when one of them can't understand the other any more.
const PROTOCOL = 1

const MAX_OUTPUT_BYTES = 256 * 1024 * 1024

export type AddOn = {
  readonly programPath: string
  /** Vectors from different models can't be compared. */
  readonly model: string
}

export type EmbedRequest = {
  /** The model reads questions and documents in different ways. */
  readonly kind: 'question' | 'document'
  readonly texts: readonly string[]
  /** How many threads share the work. */
  readonly workers: number
}

type AddOnPackage = {
  readonly docplan?: {
    readonly protocol?: number
    readonly program?: string
    readonly model?: string
  }
}

/** Installed in the project, or next to a docplan that is installed on the machine. */
function findPackageFile(root: string): string | undefined {
  for (const origin of [join(root, 'package.json'), import.meta.url]) {
    try {
      return createRequire(origin).resolve(`${ADD_ON_PACKAGE}/package.json`)
    } catch {
      // Not installed there.
    }
  }

  return undefined
}

/** Undefined when it isn't installed. */
export function findAddOn(root: string): AddOn | undefined {
  const packageFile = findPackageFile(root)

  if (packageFile === undefined) {
    return undefined
  }

  const { docplan } = JSON.parse(readFileSync(packageFile, 'utf8')) as AddOnPackage

  if (
    docplan?.protocol !== PROTOCOL ||
    docplan.program === undefined ||
    docplan.model === undefined
  ) {
    throw new Error(
      `This docplan doesn't work with the installed ${ADD_ON_PACKAGE}. Update both to their latest versions.`,
    )
  }

  return { programPath: join(dirname(packageFile), docplan.program), model: docplan.model }
}

/** The vector of each text, in the same order. */
export function embedTexts(addOn: AddOn, request: EmbedRequest): readonly Uint8Array[] {
  const { status, signal, stdout, stderr, error } = spawnSync(
    process.execPath,
    [addOn.programPath],
    {
      input: JSON.stringify(request),
      encoding: 'utf8',
      maxBuffer: MAX_OUTPUT_BYTES,
      windowsHide: true,
    },
  )

  // It didn't start, so there is no output to read.
  if (error !== undefined) {
    throw new Error(`${ADD_ON_PACKAGE} failed: ${error.message}`, { cause: error })
  }

  // A container that runs out of memory stops it this way, and the program can't say anything.
  if (signal !== null) {
    throw new Error(
      `${ADD_ON_PACKAGE} was stopped (${signal}), often for lack of memory. It needs about 200 MB for each thread.`,
    )
  }

  const vectors = stdout
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => Uint8Array.from(Buffer.from(line, 'base64')))

  if (status !== 0 || vectors.length !== request.texts.length) {
    throw new Error(`${ADD_ON_PACKAGE} failed: ${stderr.trim() || 'It gave no reason.'}`)
  }

  return vectors
}
