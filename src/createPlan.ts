// Writes a new plan from the template, with the parts of its header that can be known.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readDonePlanNames, readOpenPlans, readPlanNumber } from './plans.js'
import type { Project } from './project.js'
import { MARKDOWN_EXTENSION, PLAN_TEMPLATE_FILE } from './sources.js'

const NUMBER_LENGTH = 2
const TITLE_PLACEHOLDER = '{{title}}'
const ACCENT_PATTERN = /\p{M}/gu
const SEPARATOR_PATTERN = /[^\p{L}\p{N}]+/gu

// A colon or a "#" that YAML would read as its own, or a first character that isn't a letter or number.
const AMBIGUOUS_VALUE_PATTERN = /:(?:\s|$)|\s#|^[^\p{L}\p{N}]/u

// Claude Code names itself and its version to the commands it runs: claude-code_2-1-356_agent.
const CLAUDE_CODE_PATTERN = /^claude-code_(\d+(?:-\d+)*)(?:_|$)/

const DEFAULT_TEMPLATE = `# ${TITLE_PLACEHOLDER}

What this plan builds, and why.

## Scope

**In:**

**Out:**

## Read first

- The files and sections to read before starting.

## Phases

### 1. First phase

What it changes.

**Done when:** the result that proves it.

## Risks

- What could go wrong, and how to notice.
`

export type Author = {
  readonly agent: string
  readonly version: string
  readonly model: string
}

export type NewPlan = {
  readonly title: string
  readonly branch: string
  readonly author: Author
  /** The date to write, as YYYY-MM-DD. */
  readonly date: string
}

/**
 * Who is running the command. An agent's model isn't known here: it stays empty, for the agent to fill in.
 *
 * @param agentName the AI_AGENT environment variable, which agents set for the commands they run
 */
export function toAuthor(agentName: string | undefined): Author {
  if (!agentName) {
    return { agent: 'human', version: 'n/a', model: 'n/a' }
  }

  const claudeCodeVersion = CLAUDE_CODE_PATTERN.exec(agentName)?.[1]

  return claudeCodeVersion === undefined
    ? { agent: agentName, version: '', model: '' }
    : { agent: 'Claude Code', version: claudeCodeVersion.replaceAll('-', '.'), model: '' }
}

/** The local date as YYYY-MM-DD. */
export function toDateText(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${date.getFullYear()}-${month}-${day}`
}

/** "Diseño: página nueva" becomes "diseno-pagina-nueva". */
export function toSlug(title: string): string {
  return title
    .normalize('NFKD')
    .replace(ACCENT_PATTERN, '')
    .toLowerCase()
    .replace(SEPARATOR_PATTERN, '-')
    .replace(/^-|-$/g, '')
}

function readTemplate({ root, settings }: Project): string {
  const templatePath = join(root, settings.plansFolder, PLAN_TEMPLATE_FILE)

  return existsSync(templatePath) ? readFileSync(templatePath, 'utf8') : DEFAULT_TEMPLATE
}

/** One above the highest number in use, archived plans included, so a number is never used twice. */
function toNextNumber(project: Project): string {
  const planNames = [
    ...readOpenPlans(project).map((plan) => plan.name),
    ...readDonePlanNames(project),
  ]

  const highestNumber = Math.max(0, ...planNames.map((name) => readPlanNumber(name) ?? 0))

  return String(highestNumber + 1).padStart(NUMBER_LENGTH, '0')
}

/** Quotes a value that YAML would misread, such as one with a colon: GitHub shows an error for it. */
function toHeaderValue(value: string): string {
  return AMBIGUOUS_VALUE_PATTERN.test(value) ? `'${value.replaceAll("'", "''")}'` : value
}

function toHeaderText({ title, branch, author, date }: NewPlan): string {
  const fields: readonly (readonly [name: string, value: string])[] = [
    ['title', title],
    ['summary', ''],
    ['agent', author.agent],
    ['agent_version', author.version],
    ['model', author.model],
    ['updated', date],
    ['status', 'draft'],
    ['branch', branch],
    ['suggested_model', ''],
  ]

  return [
    '---',
    ...fields.map(([name, value]) => `${name}: ${toHeaderValue(value)}`.trimEnd()),
    '---',
  ].join('\n')
}

/** Writes the plan and returns its path, relative to the project root. */
export function createPlan(project: Project, plan: NewPlan): string {
  const { root, settings } = project
  const title = plan.title.replaceAll(/\s+/g, ' ').trim()
  const slug = toSlug(title)

  if (slug === '') {
    throw new Error('Say what the plan is about: docplan plan new "Contact form".')
  }

  const path = `${settings.plansFolder}/${toNextNumber(project)}-${slug}${MARKDOWN_EXTENSION}`
  const body = readTemplate(project).replaceAll(TITLE_PLACEHOLDER, () => title)

  mkdirSync(join(root, settings.plansFolder), { recursive: true })

  // wx: fails instead of replacing a file that appeared in the meantime.
  writeFileSync(join(root, path), `${toHeaderText({ ...plan, title })}\n\n${body}`, { flag: 'wx' })

  return path
}
