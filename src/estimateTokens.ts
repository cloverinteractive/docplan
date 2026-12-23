const CHARACTERS_PER_TOKEN = 4

/** Close enough to compare texts with each other. Each model counts in its own way. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARACTERS_PER_TOKEN)
}
