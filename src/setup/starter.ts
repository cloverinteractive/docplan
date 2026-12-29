// The starter rules and documents for a new project. They are plain markdown in templates/, next to the
// compiled code in the package.

import { readFileSync } from 'node:fs'

const TEMPLATES_FOLDER = new URL('../../templates/', import.meta.url)
const DATE_PLACEHOLDER = 'YYYY-MM-DD'

export const GUIDE_URL = 'https://github.com/cloverinteractive/docplan/blob/master/docs/guide.md'

/** What the starter adds besides AGENTS.md, which links to all of them. */
export const STARTER_DOCUMENTS = [
  'agents/structure.md',
  'agents/code-style.md',
  'agents/testing.md',
  'agents/plans-and-docs.md',
  'docs/architecture.md',
]

/** @param date the date for the header, as YYYY-MM-DD */
export function readStarterFile(path: string, date: string): string {
  return readFileSync(new URL(path, TEMPLATES_FOLDER), 'utf8').replaceAll(DATE_PLACEHOLDER, date)
}
