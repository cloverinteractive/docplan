// The section of AGENTS.md (or CLAUDE.md) that tells an agent how to use docplan.

const START_MARK = '<!-- docplan:start -->'
const END_MARK = '<!-- docplan:end -->'

export function toInstructions(commandPrefix: string, plansFolder: string): string {
  // Someone who had the project before docplan was added has to install it.
  const isNpxCommand = commandPrefix.startsWith('npx')

  return `${START_MARK}

## Finding and writing docs

- Pick one way to look first, not both at once. For how something works, its rules or why it is so, search the docs
  with docplan. For a name, a constant or where something is in the code, use ripgrep (\`rg\`) alone, or grep when it
  isn't installed, also when the question asks for its value. Try the other one only when the first leaves a part of
  the question open.
- Search before reading a document whole: \`${commandPrefix} search "<the question>"\` prints the best section, and
  the next ones as \`path:start-end\`. Ask it whole, in its own words, without adding guesses. Read only those lines, and
  search again with other words when they miss. Add \`--path <folder>\` when you know the area, \`--full\` for several
  whole sections, or \`--brief\` for only the places.${isNpxCommand ? ' When npm says that it is missing, run `npm install` once.' : ''}
- When you write or rewrite a document, add \`keywords\` to its header: words that people would search for and its
  text doesn't use. Add one too when other words find what the first ones missed. End each section with a question
  that it answers, as people would ask it.
- A pair of words that several documents need goes in \`synonyms\`, in \`docplan.config.json\`. Never add words that
  only a plan uses.
- \`${commandPrefix} list\` shows every document with its status and summary.
- Plans live in \`${plansFolder}/\`. Create one with \`${commandPrefix} plan new "<title>" --branch <name>\`, then
  complete its header and its phases. Set \`status\` to \`ready\`, \`in-progress\` or \`built\` as it moves, tick what is
  done, and add \`pr\` once there is a pull request.
- To go on with a plan, \`${commandPrefix} plan show\` prints the phase to work on. Don't read it whole again.
- Archived plans aren't searched. When a plan is built, move what stays true to the documents and name them in its
  \`docs\` field: \`${commandPrefix} plan to-docs\` says how.
- Whoever writes or rewrites a document updates \`agent\`, \`agent_version\`, \`model\` and \`updated\` in its
  header. A small fix doesn't.
- \`${commandPrefix} check\` must pass before a commit.

${END_MARK}`
}

/** With one space between words, since a formatter can wrap the lines in another way. */
function toComparableText(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim()
}

/** Whether a file has the section, but not as this version writes it. */
export function hasOldInstructions(text: string, instructions: string): boolean {
  return (
    text.includes(START_MARK) &&
    toComparableText(addInstructions(text, instructions)) !== toComparableText(text)
  )
}

/** Adds the section at the end of a file's text, or replaces the one that is there. */
export function addInstructions(text: string, instructionsText: string): string {
  // Git on Windows can write every line end as two characters. Without this, the section would always look changed.
  const lineEnd = text.includes('\r\n') ? '\r\n' : '\n'
  const instructions = instructionsText.replaceAll('\n', lineEnd)
  const startIndex = text.indexOf(START_MARK)
  const endIndex = text.indexOf(END_MARK, startIndex)

  if (startIndex !== -1 && endIndex !== -1) {
    return text.slice(0, startIndex) + instructions + text.slice(endIndex + END_MARK.length)
  }

  const textBefore = text.trimEnd()

  return textBefore === ''
    ? `${instructions}${lineEnd}`
    : `${textBefore}${lineEnd}${lineEnd}${instructions}${lineEnd}`
}
