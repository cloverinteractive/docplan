// What Claude Code's hooks call. Each one takes the hook's input and returns what to print, or an empty
// string when there is nothing to say.

import { existsSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { findCurrentPlan } from './plans/currentPlan.js'
import { hasDocuments } from './plans/finishedPlans.js'
import { toNextPhaseText, toPhaseDoneReason } from './plans/phaseReminders.js'
import { BUILT_STATUS } from './plans/plans.js'
import { toCommandPrefix } from './shared/commandPrefix.js'
import { findHeaderProblems, findModelProblems, isOpenPlan } from './shared/documentHeader.js'
import { isDebugging } from './shared/errorText.js'
import { isRecord, openProject, SETTINGS_FILE } from './shared/project.js'
import type { Project } from './shared/project.js'
import { readTextFile } from './shared/readTextFile.js'
import { readHeader } from './shared/sections.js'
import { findSources, MARKDOWN_EXTENSION } from './shared/sources.js'
import { findTerminalReads } from './usage/terminalReads.js'
import { recordDocumentRead, recordTerminalReads } from './usage/usageRecord.js'

const WHOLE_FILE_TOOL = 'Write'
const MODEL_LINE_PATTERN = /^model:/m
const BUILT_LINE_PATTERN = /^status:\s*['"]?built\b/m

const CLAUDE_FILE = 'CLAUDE.md'
const IMPORT_PATTERN = /(?:^|\s)@(?:\.\/)?(\S+\.md)/g

export type HookInput = {
  /** The JSON Claude Code sends, already parsed. Its format isn't ours, so nothing is assumed. */
  readonly data: unknown
  /** Where the hook runs. */
  readonly folder: string
}

/** What Claude asked its tool to do, such as the file to read. Empty when the data has another format. */
function readToolInput(data: unknown): Readonly<Record<string, unknown>> {
  return isRecord(data) && isRecord(data.tool_input) ? data.tool_input : {}
}

function readSession(data: unknown): string {
  return isRecord(data) && typeof data.session_id === 'string' ? data.session_id : ''
}

/** A file's path as the index has it: from the project's folder, with forward slashes. */
function toProjectPath({ root }: Project, filePath: string): string {
  return relative(root, filePath).split(sep).join('/')
}

/** Whether a project uses docplan. An agent can also read documents of one that doesn't. */
function hasSettings({ root }: Project): boolean {
  return existsSync(join(root, SETTINGS_FILE))
}

/**
 * Whether the agent just said who wrote the document: it wrote the whole file, or it changed the model
 * line. A small edit doesn't make it the author.
 */
function isAuthoring(toolName: unknown, newText: unknown): boolean {
  const hasNewModel = typeof newText === 'string' && MODEL_LINE_PATTERN.test(newText)

  return toolName === WHOLE_FILE_TOOL || hasNewModel
}

/** Whether this save may have marked a plan as built. Any other edit of a built plan isn't told again. */
function isMarkedBuilt(toolName: unknown, newText: unknown): boolean {
  return (
    toolName === WHOLE_FILE_TOOL ||
    (typeof newText === 'string' && BUILT_LINE_PATTERN.test(newText))
  )
}

function isBuiltWithoutDocuments({ root, settings }: Project, path: string, text: string): boolean {
  const header = readHeader(text)

  return (
    isOpenPlan(settings.plansFolder, path) &&
    header.status === BUILT_STATUS &&
    !hasDocuments(root, header.docs)
  )
}

/** What the document's header lacks or gets wrong. */
function toHeaderReasons(
  { settings }: Project,
  path: string,
  text: string,
  data: Readonly<Record<string, unknown>>,
): readonly string[] {
  // Claude Code sends the model since 2.1.345. With an older version it is only checked to be there.
  const modelProblems =
    typeof data.model === 'string' && isAuthoring(data.tool_name, readToolInput(data).new_string)
      ? findModelProblems(text, data.model)
      : []

  const problems = [...findHeaderProblems(settings, path, text), ...modelProblems]

  return problems.length === 0
    ? []
    : [
        `The header of ${path} needs attention: ${problems.join('; ')}. Use the agent, version and model of this session.`,
      ]
}

/** The reminder to move what a plan settled to the documents, when this save marked it as built. */
function toBuiltReasons(
  project: Project,
  path: string,
  text: string,
  data: Readonly<Record<string, unknown>>,
): readonly string[] {
  return isMarkedBuilt(data.tool_name, readToolInput(data).new_string) &&
    isBuiltWithoutDocuments(project, path, text)
    ? [
        `This plan is built. Before its pull request, move what stays true to the documents: ${toCommandPrefix(project.root)} plan to-docs ${basename(path, MARKDOWN_EXTENSION)} says how.`,
      ]
    : []
}

/** The reminder to start a new session, when this edit finished a phase of an open plan. */
function toPhaseReasons(
  { settings }: Project,
  path: string,
  text: string,
  { old_string: oldText, new_string: newText }: Readonly<Record<string, unknown>>,
): readonly string[] {
  if (
    !isOpenPlan(settings.plansFolder, path) ||
    typeof oldText !== 'string' ||
    typeof newText !== 'string'
  ) {
    return []
  }

  const reason = toPhaseDoneReason(path, text, { oldText, newText })

  return reason === undefined ? [] : [reason]
}

/**
 * After Claude saves a document, tells it what its header is missing or gets wrong, and what to do when a plan
 * or one of its phases is done.
 */
export function toDocumentSavedAnswer({ data }: HookInput): string {
  const toolInput = readToolInput(data)
  const filePath = toolInput.file_path

  if (!isRecord(data) || typeof filePath !== 'string' || !existsSync(filePath)) {
    return ''
  }

  const project = openProject(dirname(filePath))
  const path = toProjectPath(project, filePath)

  if (!findSources(project).includes(path) || project.settings.withoutHeader.includes(path)) {
    return ''
  }

  const text = readTextFile(project.root, path)

  const reasons = [
    ...toHeaderReasons(project, path, text, data),
    ...toBuiltReasons(project, path, text, data),
    ...toPhaseReasons(project, path, text, toolInput),
  ]

  return reasons.length === 0
    ? ''
    : `${JSON.stringify({ decision: 'block', reason: reasons.join(' ') })}\n`
}

/** Whether the CLAUDE.md beside a rule file includes it, with a line such as "@AGENTS.md". */
function isLoadedByClaude(root: string, core: string): boolean {
  const claudePath = join(dirname(core), CLAUDE_FILE)

  if (!existsSync(join(root, claudePath))) {
    return false
  }

  const importedPaths = [...readTextFile(root, claudePath).matchAll(IMPORT_PATTERN)].map(
    (match) => match[1],
  )

  return importedPaths.includes(basename(core))
}

function toRulesReminder({ root, settings }: Project): readonly string[] {
  const presentRules = settings.rules.filter(({ core }) => existsSync(join(root, core)))

  if (presentRules.length === 0) {
    return []
  }

  const folders = presentRules.map(({ folder }) => `${folder}/`).join(', ')
  const cores = presentRules.map(({ core }) => core).join(', ')

  const loadedCores = presentRules
    .map(({ core }) => core)
    .filter((core) => isLoadedByClaude(root, core))

  const loadedText =
    loadedCores.length === 0
      ? []
      : [
          `Don't read ${loadedCores.join(', ')} yourself: Claude Code loads ${loadedCores.length === 1 ? 'it' : 'them'} again when you work on a file next to ${loadedCores.length === 1 ? 'it' : 'them'}.`,
        ]

  return [
    'Rule files read earlier survive only as a summary.',
    `Before the next step, read again the files in ${folders} that this step needs, and no others yet: ${cores} says which.`,
    ...loadedText,
  ]
}

/** How to go on with the plan of the current branch, without reading all of it again. */
function toPlanReminder(project: Project): readonly string[] {
  const plan = findCurrentPlan(project)

  return plan === undefined
    ? []
    : [
        `This branch's plan is ${plan.name}: \`${toCommandPrefix(project.root)} plan show\` prints the phase to work on. Use it instead of reading the plan whole again.`,
      ]
}

function toSessionStartAnswer(additionalContext: string): string {
  return `${JSON.stringify({
    hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext },
  })}\n`
}

/** After a compaction, reminds Claude of its rule files and its plan. */
export function toAfterCompactAnswer({ folder }: HookInput): string {
  const project = openProject(folder)

  const additionalContext = [
    'The conversation was just compacted.',
    ...toRulesReminder(project),
    ...toPlanReminder(project),
    `Find details in the docs with \`${toCommandPrefix(project.root)} search "<words>"\` instead of reading whole files again.`,
  ].join(' ')

  return toSessionStartAnswer(additionalContext)
}

/** In a new session, or after /clear, tells Claude which phase of the branch's plan comes next. */
export function toNewSessionAnswer({ folder }: HookInput): string {
  const nextPhaseText = toNextPhaseText(openProject(folder))

  return nextPhaseText === undefined ? '' : toSessionStartAnswer(nextPhaseText)
}

function toLineNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined
}

/** After an agent reads a document, writes down which lines. Says nothing. */
export function recordReadDocument({ data }: HookInput): string {
  const toolInput = readToolInput(data)
  const filePath = toolInput.file_path

  if (typeof filePath !== 'string' || !filePath.endsWith(MARKDOWN_EXTENSION)) {
    return ''
  }

  const project = openProject(dirname(filePath))
  const path = toProjectPath(project, filePath)

  if (!hasSettings(project) || !findSources(project).includes(path)) {
    return ''
  }

  recordDocumentRead(project, {
    session: readSession(data),
    path,
    firstLine: toLineNumber(toolInput.offset),
    lineCount: toLineNumber(toolInput.limit),
  })

  return ''
}

/** After an agent runs a command, writes down the documents it read. Never the command. Says nothing. */
export function recordTerminalCommand({ data, folder }: HookInput): string {
  const { command } = readToolInput(data)

  if (typeof command !== 'string') {
    return ''
  }

  const commandFolder = isRecord(data) && typeof data.cwd === 'string' ? data.cwd : folder
  const project = openProject(commandFolder)

  if (!hasSettings(project)) {
    return ''
  }

  recordTerminalReads(project, {
    session: readSession(data),
    paths: findTerminalReads(project, { command, folder: commandFolder }),
  })

  return ''
}

const HOOKS = new Map([
  ['document-saved', toDocumentSavedAnswer],
  ['document-read', recordReadDocument],
  ['terminal-read', recordTerminalCommand],
  ['after-compact', toAfterCompactAnswer],
  ['new-session', toNewSessionAnswer],
])

export function runHook(hookName: string, inputText: string, folder: string): string {
  const toAnswer = HOOKS.get(hookName)

  if (toAnswer === undefined) {
    throw new Error(`Unknown hook: ${hookName}. The hooks are ${[...HOOKS.keys()].join(', ')}.`)
  }

  try {
    return toAnswer({ data: JSON.parse(inputText || '{}'), folder })
  } catch (error) {
    if (isDebugging()) {
      throw error
    }

    // A hook must never get in the way of the agent's work: any problem here says nothing.
    return ''
  }
}
