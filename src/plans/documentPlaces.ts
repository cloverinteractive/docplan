// Where a new document goes. In a project with parts, such as web/ and api/, each part keeps its own documents,
// while the plans can all be in one folder.

import { posix } from 'node:path'
import { SETTINGS_FILE, type Project } from '../shared/project.js'

const WHOLE_PROJECT = '.'

/** The folders with documents: the indexed ones, without the rules. */
function findDocumentFolders({ settings }: Project): readonly string[] {
  const ruleFolders = settings.rules.map(({ folder }) => folder)

  return settings.folders.filter((folder) => !ruleFolders.includes(folder))
}

/** The parts of the project that have rules of their own, such as web for web/AGENTS.md. */
function findAreas({ settings }: Project): readonly string[] {
  const areas = settings.rules
    .map(({ core }) => posix.dirname(core))
    .filter((area) => area !== WHOLE_PROJECT)

  return [...new Set(areas)]
}

/** The documents' folder of each part, guessed from the rules and the indexed folders. */
function guessDocsFolders(project: Project): Readonly<Record<string, string>> {
  const folders = findDocumentFolders(project)
  const areas = findAreas(project)
  const isInArea = (folder: string) => areas.some((area) => folder.startsWith(`${area}/`))

  const areaEntries = areas.map(
    (area) =>
      [area, folders.find((folder) => folder.startsWith(`${area}/`)) ?? `${area}/docs`] as const,
  )

  const sharedFolder = folders.find((folder) => !isInArea(folder)) ?? 'docs'

  return Object.fromEntries([...areaEntries, [WHOLE_PROJECT, sharedFolder] as const])
}

/** Says where a new document goes, one line for each part of the project. */
export function toPlacesText(project: Project): string {
  const { settings } = project
  const isSet = Object.keys(settings.docsFolders).length > 0
  const docsFolders = isSet ? settings.docsFolders : guessDocsFolders(project)
  const hasAreas = Object.keys(docsFolders).some((area) => area !== WHOLE_PROJECT)

  const lines = Object.entries(docsFolders).map(([area, folder]) => {
    const subject = hasAreas ? 'what concerns several parts, or none' : 'everything'

    return `   - ${folder}/ for ${area === WHOLE_PROJECT ? subject : `what is only about ${area}/`}`
  })

  const newFolders = Object.values(docsFolders).filter(
    (folder) => !settings.folders.includes(folder),
  )

  return newFolders.length === 0
    ? lines.join('\n')
    : [
        ...lines,
        `   ${newFolders.join(', ')} isn't indexed yet. Before writing there, add this to ${SETTINGS_FILE}, or no search finds it:`,
        `   "docsFolders": ${JSON.stringify(docsFolders)}`,
      ].join('\n')
}
