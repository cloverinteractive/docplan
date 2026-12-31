# Contributing

## Before a pull request

```sh
npm install
npm test
npm run typecheck
npm run lint
npm run format:check
```

They have to pass on Node 22.16, the oldest version that docplan supports. It has no dependencies at runtime, and a new
one needs a very good reason.

The model and its engine are in another project, [docplan-meaning](https://github.com/cloverinteractive/docplan-meaning), with
its own releases. How both rankings are mixed is here, in `src/search/searchSections.ts`. When a change to one needs a
change to the other, raise the protocol number in both, and release the add-on first.

## Finding your way in the code

`src/bin.ts` is the program, and `src/runCommand.ts` has a function for each command. The rest is by subject:

| Where          | What                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------- |
| `src/search`   | The index, the search by words, how both rankings are mixed, and `benchmark`              |
| `src/meaning`  | The search by meaning: what gets a vector, where vectors are kept, and calling the add-on |
| `src/plans`    | Everything about plans                                                                    |
| `src/checks`   | `check`                                                                                   |
| `src/doctor`   | `doctor`                                                                                  |
| `src/setup`    | `init`                                                                                    |
| `src/usage`    | What is written down about searches and reads, and `usage`                                |
| `src/hooks.ts` | What Claude Code's hooks call                                                             |
| `src/shared`   | Reading the project, its markdown and SQLite                                              |

An error only says what to do about it, and a hook hides its errors, so that it never gets in an agent's way. Set
`DOCPLAN_DEBUG` to see both, with where they happened:

```sh
npm run build
echo '{"tool_input":{"file_path":"/path/to/a/document.md"}}' | DOCPLAN_DEBUG=1 node dist/bin.js hook document-saved
```

## Trying an idea

An idea about how agents find things is a guess until it is measured, also when a paper or another tool says that it
works. [Why docplan is this way](docs/decisions.md) has the ones we tried: look there first.

1. **Write the hypothesis,** and what would prove it wrong. Such as: "searching with a full question puts the right section
   first more often than searching with names and nouns". [It did](docs/decisions.md#why-agents-search-with-the-whole-question).
2. **Try it with the agent you have.** Any agent will do. Say which one, and its model.
3. **Measure it with `docplan benchmark`,** before and after, on at least one real project with its own
   `docplan.questions.json`. Two projects are better. Whoever writes the questions shouldn't have read the documents. With
   `--keep`, each try is compared with the same earlier run.
4. **Decide by the result:**

   | Result                                        | What happens                                                                     |
   | --------------------------------------------- | -------------------------------------------------------------------------------- |
   | Better in some situation, and worse in none   | It stays, and is documented                                                      |
   | Better in one situation, and worse in another | It can be an option, if the documentation can say when to use it. Off by default |
   | No better, or worse                           | It is left out                                                                   |

5. **Add the numbers to [Why docplan is this way](docs/decisions.md),** whatever the result. A failed idea that is written
   down saves the next person from trying it.

"Better" means that the right section comes first more often. "Worse" means that one is lost from the first five, or that
the tokens go up. Describe your project without naming it, unless it is public.

## What needs paid API access

`benchmark` is free: it only runs searches. It shows whether the right section is found, not whether an agent's whole
answer gets cheaper. That takes at least five runs for each side, because the same question can take twice as many tokens
from one run to the next.

No change waits for such a test, and we don't claim what we couldn't measure. If you have API access to spare, open an issue
with what you would like to test. The [test in the README](README.md#with-an-agent) shows how one is done.
