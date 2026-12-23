# docplan

Keeps a project's markdown useful to coding agents: find the right section instead of loading whole files, record who wrote each document and with which model, and take a plan from draft to archive.

**In development.** It isn't on npm yet. The search works; the checks of headers and the plans come next.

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

## Settings

Optional, in `docplan.config.json` at the root of the project:

| Setting         | Default                  | What it is                                                      |
| --------------- | ------------------------ | --------------------------------------------------------------- |
| `files`         | `["README.md"]`          | Single documents to index                                       |
| `folders`       | `["docs", "agents"]`     | Folders whose markdown is indexed                               |
| `plansFolder`   | `docs/plans`             | Plans rank below the docs, and its `done` folder isn't searched |
| `synonyms`      | `[]`                     | Words searched together, such as `[["slider", "carousel"]]`     |
| `questionsFile` | `docplan.questions.json` | The questions of `docplan benchmark`                            |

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
