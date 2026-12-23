import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Project } from './project.js'

const MARKDOWN_EXTENSION = '.md'
const DEPENDENCIES_FOLDER = 'node_modules'

/** Finished plans stay on disk for audit, but their facts live in the docs. */
export function toDoneFolder(plansFolder: string): string {
  return `${plansFolder}/done`
}

/** The markdown files in a folder and its subfolders, relative to the project root. */
export function findMarkdownIn(
  root: string,
  folder: string,
  skippedFolder?: string,
): readonly string[] {
  if (folder === skippedFolder || !existsSync(join(root, folder))) {
    return []
  }

  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const entryPath = folder === '' || folder === '.' ? entry.name : `${folder}/${entry.name}`

    if (entry.isDirectory()) {
      const isSkipped = entry.name === DEPENDENCIES_FOLDER || entry.name.startsWith('.')

      return isSkipped ? [] : findMarkdownIn(root, entryPath, skippedFolder)
    }

    return entry.isFile() && entry.name.endsWith(MARKDOWN_EXTENSION) ? [entryPath] : []
  })
}

/** Every document to index, relative to the project root, sorted. */
export function findSources({ root, settings }: Project): readonly string[] {
  const doneFolder = toDoneFolder(settings.plansFolder)
  const listedFiles = settings.files.filter((path) => existsSync(join(root, path)))

  const folderFiles = settings.folders.flatMap((folder) => findMarkdownIn(root, folder, doneFolder))

  return [...new Set([...listedFiles, ...folderFiles])].toSorted()
}
