// How docplan is called in a project: from its dependencies when it has a package.json, or as a command
// installed on the machine.

import { existsSync } from 'node:fs'
import { join } from 'node:path'

export function isNodeProject(root: string): boolean {
  return existsSync(join(root, 'package.json'))
}

/** Whether docplan is in the project's dependencies, and they are installed. */
export function isInstalled(root: string): boolean {
  return existsSync(join(root, 'node_modules', '.bin', 'docplan'))
}

/**
 * For a person or an agent to type. With --no, npx only runs what is installed: without it, a project
 * whose dependencies are missing would download the package named "docplan" on npm, which isn't this one.
 * The -- keeps npx from reading docplan's name or options as its own.
 */
export function toCommandPrefix(root: string): string {
  return isNodeProject(root) ? 'npx --no -- docplan' : 'docplan'
}

/** For a hook, which runs after every save: straight from the dependencies, since npx is slower. */
export function toHookPrefix(root: string): string {
  return isNodeProject(root) ? '"$CLAUDE_PROJECT_DIR/node_modules/.bin/docplan"' : 'docplan'
}
