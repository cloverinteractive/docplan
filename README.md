# docplan

Keeps a project's markdown useful to coding agents: find the right section instead of loading whole files, record who wrote each document and with which model, and take a plan from draft to archive.

**In development.** It isn't on npm yet, and only `--help` and `--version` work.

## Development

Needs Node 22.13 or later.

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
