// Adds docplan's hooks to the text of .claude/settings.json, and keeps everything else in it.

import { isRecord } from '../shared/project.js'

export const CLAUDE_SETTINGS_FILE = '.claude/settings.json'

const HOOK_TIMEOUT_SECONDS = 10
const DEFAULT_INDENT = '  '
const INDENT_PATTERN = /^\{\r?\n([ \t]+)"/

type HookToAdd = {
  readonly event: 'PostToolUse' | 'SessionStart'
  readonly matcher: string
  readonly name: string
  /** Runs in the background: it has nothing to tell the agent, so the agent doesn't wait. */
  readonly isAsync: boolean
}

const HOOKS_TO_ADD: readonly HookToAdd[] = [
  { event: 'PostToolUse', matcher: 'Write|Edit', name: 'document-saved', isAsync: false },
  { event: 'PostToolUse', matcher: 'Read', name: 'document-read', isAsync: true },
  { event: 'PostToolUse', matcher: 'Bash', name: 'terminal-read', isAsync: true },
  { event: 'SessionStart', matcher: 'compact', name: 'after-compact', isAsync: false },
  { event: 'SessionStart', matcher: 'startup|clear', name: 'new-session', isAsync: false },
]

export type SettingsChange = {
  /** The whole file, with the hooks added. */
  readonly text: string
  /** The commands that were added. Empty when they were all there. */
  readonly addedCommands: readonly string[]
}

function parseSettings(settingsText: string): Readonly<Record<string, unknown>> {
  const settings: unknown = JSON.parse(settingsText)

  if (!isRecord(settings)) {
    throw new Error('it must hold an object')
  }

  return settings
}

function readHookGroups(
  hooks: Readonly<Record<string, unknown>>,
  event: string,
): readonly unknown[] {
  const groups = hooks[event] ?? []

  if (!Array.isArray(groups)) {
    throw new Error(`"hooks.${event}" must be a list`)
  }

  return groups
}

/** Whether a hook is there already, however its command starts. */
function hasHook(groups: readonly unknown[], name: string): boolean {
  return groups
    .flatMap((group): readonly unknown[] =>
      isRecord(group) && Array.isArray(group.hooks) ? group.hooks : [],
    )
    .some(
      (hook) =>
        isRecord(hook) &&
        typeof hook.command === 'string' &&
        hook.command.includes('docplan') &&
        hook.command.includes(`hook ${name}`),
    )
}

/** @param settingsText the file as it is, or undefined when there is none */
export function addHooks(settingsText: string | undefined, hookPrefix: string): SettingsChange {
  const settings = settingsText === undefined ? {} : parseSettings(settingsText)
  const hooks = settings.hooks ?? {}

  if (!isRecord(hooks)) {
    throw new Error('"hooks" must be an object')
  }

  const missingHooks = HOOKS_TO_ADD.filter(
    ({ event, name }) => !hasHook(readHookGroups(hooks, event), name),
  )

  const addedGroups = missingHooks.map(({ event, matcher, name, isAsync }) => {
    const command = `${hookPrefix} hook ${name}`

    const hook = {
      type: 'command',
      command,
      timeout: HOOK_TIMEOUT_SECONDS,
      ...(isAsync ? { async: true } : {}),
    }

    return { event, command, group: { matcher, hooks: [hook] } }
  })

  const addedEvents = [...new Set(addedGroups.map(({ event }) => event))].map(
    (addedEvent): readonly [string, readonly unknown[]] => [
      addedEvent,
      [
        ...readHookGroups(hooks, addedEvent),
        ...addedGroups.filter(({ event }) => event === addedEvent).map(({ group }) => group),
      ],
    ],
  )

  const newSettings = {
    ...settings,
    hooks: { ...hooks, ...Object.fromEntries(addedEvents) },
  }

  const indent = INDENT_PATTERN.exec(settingsText ?? '')?.[1] ?? DEFAULT_INDENT

  return {
    text: `${JSON.stringify(newSettings, undefined, indent)}\n`,
    addedCommands: addedGroups.map(({ command }) => command),
  }
}
