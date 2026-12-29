const PATTERN_CHARACTERS = /[\\^$.*+?()[\]{}|]/g

/**
 * Whether a commit's subject or a branch name has a task's id, in capitals or not. ABC-1 is in
 * "abc-1-contact-form", and not in "ABC-12" or "ABC-1-2", which are other ids.
 */
export function hasTaskId(text: string, taskId: string): boolean {
  const idText = taskId.replaceAll(PATTERN_CHARACTERS, '\\$&')

  return new RegExp(`(?<![\\w-])${idText}(?![a-z0-9]|[-_](?![a-z]))`, 'i').test(text)
}
