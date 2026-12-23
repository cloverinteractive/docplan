// How docplan is called in a project: from its dependencies when it has a package.json, or as a command
// installed on the machine.

import { existsSync } from 'node:fs'
import { join } from 'node:path'

export function isNodeProject(root: string): boolean {
  return existsSync(join(root, 'package.json'))
}

/** For a person or an agent to type. */
export function toCommandPrefix(root: string): string {
  return isNodeProject(root) ? 'npx docplan' : 'docplan'
}

/** For a hook, which runs after every save: straight from the dependencies, since npx is slower. */
export function toHookPrefix(root: string): string {
  return isNodeProject(root) ? '"$CLAUDE_PROJECT_DIR/node_modules/.bin/docplan"' : 'docplan'
}
