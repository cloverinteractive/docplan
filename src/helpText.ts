import { DEFAULT_PLAN_COUNT } from './plans/finishedPlans.js'
import { DEFAULT_LIMIT } from './search/findSections.js'

export const HELP_TEXT = `Usage: docplan <command> [options]

Keeps a project's markdown useful to coding agents.

Commands:
  init              Show what setting up docplan here would change
      --starter       Also add starter rules, for a project that has none
      --write         Change it
  search "<words>"  Print the section that matches best, and the next ones as path:start-end
      --limit <n>     How many (default ${DEFAULT_LIMIT})
      --path <start>  Only documents whose path starts with this
      --full          Print the best sections whole, as many as fit
      --brief         Print only where they are
      --rebuild       Build the index again first
  index             Get the documents ready to search by meaning. Needs an add-on
      --workers <n>   How many threads share the work, each with about 200 MB of memory
  list              List the documents with their status and summary
      --path <start>  Only documents whose path starts with this
  check             Check the document headers, the rule files and the links between documents
  doctor            Suggest what would help agents find things in this project
      --all           Every suggestion, not only the most useful ones
  plan new <title>  Create the next numbered plan
      --branch <name>   The branch its work happens on
  plan list         List the open plans, and what each one waits for
  plan show [plan]  Print the phase to work on. Without a plan, the current branch's
      --phase <n>     Another phase
  plan archive      Move the merged plans to the done folder
      --dry-run       Only say what would move
  plan to-docs      Tell your agent how to turn finished plans into documents
      --limit <n>     How many plans at a time (default ${DEFAULT_PLAN_COUNT})
  benchmark         Measure the search against the project's own questions, and say what moved
      --keep          Compare with the earlier run without replacing it
  usage             Report the searches and document reads of real work, by plan
      --since <date>  Only from this day on, such as 2026-01-05 (UTC)
      --sessions      One line for each session instead
      --missed        Also list the searches that led nowhere
  hook <name>       What Claude Code's hooks call: document-saved, document-read,
                    terminal-read, after-compact or new-session

Options:
  -h, --help     Show this help
  -v, --version  Show the version
`
