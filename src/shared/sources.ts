import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Project } from './project.js'

export const MARKDOWN_EXTENSION = '.md'

/** A project's own template for new plans, in its plans folder. It isn't a document. */
export const PLAN_TEMPLATE_FILE = '_template.md'

const DEPENDENCIES_FOLDER = 'node_modules'

/** Finished plans stay on disk for audit, but their facts live in the docs. */
export function toDoneFolder(plansFolder: string): string {
  return `${plansFolder}/done`
}

export function isRuleFile({ settings }: Project, path: string): boolean {
  return settings.rules.some(({ core, folder }) => path === core || path.startsWith(`${folder}/`))
}

/** Whether a document is in the plans folder, archived or not. */
export function isPlanFile({ settings }: Project, path: string): boolean {
  return path.startsWith(`${settings.plansFolder}/`)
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
  const templatePath = `${settings.plansFolder}/${PLAN_TEMPLATE_FILE}`
  const listedFiles = settings.files.filter((path) => existsSync(join(root, path)))

  const folderFiles = settings.folders.flatMap((folder) => findMarkdownIn(root, folder, doneFolder))

  return [...new Set([...listedFiles, ...folderFiles])]
    .filter((path) => path !== templatePath)
    .toSorted()
}
