# AGENTS.md

Rules for everyone who changes this project, people and coding agents alike. This file is loaded in every session,
so it stays short: the detail is in `agents/`, one file for each kind of task.

TODO: say in two or three lines what this project is, who uses it and what it is built with.

- How it works, and why: [`docs/architecture.md`](docs/architecture.md)
- MUST and MUST NOT are requirements. SHOULD and AVOID need a stated reason to do otherwise.
- When a rule and the existing code disagree, follow the rule.

## Commands

| Command | What it does       |
| ------- | ------------------ |
| TODO    | Starts the project |
| TODO    | Runs the tests     |
| TODO    | Checks the code    |

## Read before

Read the whole file before the task it names. A new rule goes in one of them, or in a new file with a row here.

| File                                                   | Read before                                        |
| ------------------------------------------------------ | -------------------------------------------------- |
| [`agents/structure.md`](agents/structure.md)           | Creating, moving or naming a file                  |
| [`agents/code-style.md`](agents/code-style.md)         | Writing or changing code                           |
| [`agents/testing.md`](agents/testing.md)               | Writing or changing a test, or fixing a bug        |
| [`agents/plans-and-docs.md`](agents/plans-and-docs.md) | Writing a plan or a document, or splitting up work |

## Always

The rules that cost the most when they are missed, whatever the task.

1. MUST NOT put a secret in the repository, in a log or in code that reaches a browser.
2. MUST NOT invent facts: names, numbers, dates and promises come from a person or from the code.
3. MUST look for existing code that does the job before writing new code.
4. MUST NOT turn off a check, a test or a type to make an error go away.
5. MUST NOT mix unrelated changes. Report other problems instead of fixing them on the way.
6. MUST say what wasn't done or wasn't checked, and show the output of what failed.

## Ask first

TODO: keep what applies.

- Adding a dependency or an outside service
- Changing data, a public interface or how the project is deployed
- Deleting something that the task didn't mention
- Committing, pushing or publishing

## Done means

- [ ] The tests and checks above pass.
- [ ] New behavior has a test, and so does a fixed bug.
- [ ] Documents that describe what changed say how it is now.
- [ ] `docplan check` passes.
- [ ] A person knows exactly what is left for them to check.
