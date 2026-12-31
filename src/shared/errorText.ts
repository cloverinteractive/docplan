/** Whether to show what docplan usually hides: where an error happened, and the errors of the hooks. */
export function isDebugging(): boolean {
  return Boolean(process.env.DOCPLAN_DEBUG)
}

/** What went wrong and what to do about it, for a person or an agent. When debugging, also where. */
export function toErrorText(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error)
  }

  return isDebugging() ? (error.stack ?? error.message) : error.message
}
