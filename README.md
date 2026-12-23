# docplan

Keeps a project's markdown useful to coding agents: find the right section instead of loading whole files, record who wrote each document and with which model, and take a plan from draft to archive.

**In development.** It isn't on npm yet. The search and the checks work; the commands for plans come next.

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

| Setting          | Default                                                              | What it is                                                      |
| ---------------- | -------------------------------------------------------------------- | --------------------------------------------------------------- |
| `files`          | `["README.md"]`                                                      | Single documents to index                                       |
| `folders`        | `["docs", "agents"]`                                                 | Folders whose markdown is indexed                               |
| `plansFolder`    | `docs/plans`                                                         | Plans rank below the docs, and its `done` folder isn't searched |
| `synonyms`       | `[]`                                                                 | Words searched together, such as `[["slider", "carousel"]]`     |
| `questionsFile`  | `docplan.questions.json`                                             | The questions of `docplan benchmark`                            |
| `documentFields` | `["title", "summary", "agent", "agent_version", "model", "updated"]` | The header fields every document must have                      |
| `planFields`     | `["status", "branch", "suggested_model"]`                            | The ones a plan must have as well                               |
| `withoutHeader`  | `["README.md"]`                                                      | Documents that need no header                                   |
| `rules`          | `[{ "core": "AGENTS.md", "folder": "agents", "maxLines": 200 }]`     | The rule files; a monorepo can have several sets                |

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
