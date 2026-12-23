# docplan

Keeps a project's markdown useful to coding agents: find the right section instead of loading whole files, record who wrote each document and with which model, and take a plan from draft to archive.

**In development.** Everything below works, but it isn't on npm yet.

## Set up a project

```sh
docplan init          # shows what it would change
docplan init --write  # changes it
```

It adds:

- `docplan.config.json`, with the documents it finds
- two hooks in `.claude/settings.json`, next to the ones you have
- a short section on finding and writing docs in `AGENTS.md`, or in `CLAUDE.md` when that's the one you have

Run it again after an update: it only changes what is missing or out of date.

It doesn't decide whether your plans go in git. To keep them on your machine, add `docs/plans/` to `.gitignore`.

## Search

```sh
docplan search "contact form"                   # the best sections, as path:start-end
docplan search "contact form" --limit 3 --full  # three, printed whole
docplan list --path docs/plans/                 # every document, with its status and summary
```

It splits the markdown at its headings, and builds its index again whenever a document changes. Nothing is sent anywhere.

It needs Node 22.13 or later and the `sqlite3` command, 3.33 or later. macOS has it. Linux: `apt install sqlite3`. Windows: `winget install SQLite.SQLite`.

A document's header can add words that people search for but the text doesn't use:

```yaml
---
title: The contact dialog
summary: How it opens over another page
keywords: modal, popup
---
```

## Plans

A plan is a markdown file that says what will be built, in which phases, and how to know that each one is done.

```sh
docplan plan new "Contact form" --branch features/contact  # docs/plans/01-contact-form.md
docplan plan list                                          # the open ones, and what each waits for
docplan plan archive                                       # moves the merged ones to docs/plans/done/
```

`plan new` fills in what it can know. For your own template, write `docs/plans/_template.md`, with `{{title}}` where the title goes.

These header fields drive the rest:

| Field        | Example            | What it does                                                                         |
| ------------ | ------------------ | ------------------------------------------------------------------------------------ |
| `status`     | `in-progress`      | `draft`, `ready`, `in-progress` or `built`                                           |
| `depends_on` | `03, 05`           | The plan waits until these are archived                                              |
| `pr`         | `23`               | Archived once a commit on a main branch ends in `(#23)`, or merges that pull request |
| `branch`     | `features/contact` | Archived once a merge commit names the branch and the status is `built`              |
| `task`       | `ABC-12`           | The same, with a task id in a commit's subject. Several are separated by commas      |

A squash merge doesn't name its branch, so a plan merged that way needs its `pr`.

## Checks

`docplan check` fails, with one line per problem, when:

- a document's header is missing a field, or a plan has an unknown status
- `AGENTS.md` is too long, doesn't link to one of the rule files in `agents/`, or links to one that doesn't exist

Run it before a commit or in CI.

## Claude Code hooks

| Hook                          | When                             | What it does                                                                        |
| ----------------------------- | -------------------------------- | ----------------------------------------------------------------------------------- |
| `docplan hook document-saved` | `PostToolUse`, for `Write\|Edit` | Tells Claude what the header is missing, or that it names a model that isn't in use |
| `docplan hook after-compact`  | `SessionStart`, for `compact`    | Reminds Claude to read the rule files again                                         |

The model is compared when Claude writes a whole document or changes its `model` line, not after a small edit. That needs Claude Code 2.1.345 or later.

## Settings

Optional, in `docplan.config.json` at the root of the project:

| Setting          | Default                                                              | What it is                                                       |
| ---------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `files`          | `["README.md"]`                                                      | Single documents to index                                        |
| `folders`        | `["docs", "agents"]`                                                 | Folders whose markdown is indexed                                |
| `plansFolder`    | `docs/plans`                                                         | Plans rank below the docs, and its `done` folder isn't searched  |
| `mainBranches`   | `["main", "master"]`                                                 | Where finished work is merged. One that doesn't exist is skipped |
| `synonyms`       | `[]`                                                                 | Words searched together, such as `[["slider", "carousel"]]`      |
| `questionsFile`  | `docplan.questions.json`                                             | The questions of `docplan benchmark`                             |
| `documentFields` | `["title", "summary", "agent", "agent_version", "model", "updated"]` | The header fields every document must have                       |
| `planFields`     | `["status", "branch", "suggested_model"]`                            | The ones a plan must have as well                                |
| `withoutHeader`  | `["README.md"]`                                                      | Documents that need no header                                    |
| `rules`          | `[{ "core": "AGENTS.md", "folder": "agents", "maxLines": 200 }]`     | The rule files; a monorepo can have several sets                 |

## Development

```sh
npm install
npm run build
node dist/bin.js --help
```

| Command                | What it does                |
| ---------------------- | --------------------------- |
| `npm test`             | Compiles and runs the tests |
| `npm run typecheck`    | Checks the types            |
| `npm run lint`         | Checks the code             |
| `npm run format:check` | Checks the format           |

## License

[MIT](LICENSE)
