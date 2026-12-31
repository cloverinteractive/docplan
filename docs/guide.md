# Rules and docs that agents follow

What worked while building a website and a web app with coding agents, one plan at a time, together with common good
practice. Only the search and a [small test with an agent](../README.md#what-to-expect) were measured, so treat the rest
as advice to try, not as proof.

**New project?** `docplan init --starter` writes files that follow this guide. **Already have rules?** Go to
[Splitting the rules you have](#splitting-the-rules-you-have).

## Three layers

Everything an agent reads takes room from the task. Decide when each text is worth it:

| Layer              | What goes in it                            | When it is read                 |
| ------------------ | ------------------------------------------ | ------------------------------- |
| `AGENTS.md`        | What applies to every task                 | Every session                   |
| `agents/`          | The detailed rules for one kind of task    | Whole, before that task         |
| `docs/`, the plans | How the project works, and what comes next | Searched, one section at a time |

```mermaid
flowchart LR
  session[Every session] --> core[AGENTS.md]
  core -->|the task names it| rules[One file in agents/]
  core -->|a question comes up| search[docplan search]
  search --> section[One section of docs/ or a plan]
```

Rules are read whole because half a rule file is worse than none: an agent can't search for a rule that it doesn't
know exists. Facts are searched, because the question is known.

## docplan or grep

An agent already has a good way to search code. Send it to the docs only for what the code doesn't say:

| The question                               | Where to look first                |
| ------------------------------------------ | ---------------------------------- |
| How does this work? What are its rules?    | `docplan search`                   |
| Why is it this way?                        | `docplan search`                   |
| Where is this set? Who calls it?           | grep                               |
| What is the limit, and which file sets it? | grep, then the docs for the reason |
| Is this document still right?              | The code                           |

In our test, docplan saved most when one section had the whole answer. It cost more than grep alone when the question was
about a place in the code. Agents still look in both more often than they need to.

Where it is installed, [ripgrep](https://github.com/BurntSushi/ripgrep) (`rg`) is a faster grep: two searches in a web app
took 0.2 seconds each instead of 2 to 4. It skips the files that git ignores, so it doesn't find plans kept out of git.

## Writing AGENTS.md

- **Keep it short.** `docplan check` fails above 200 lines. When it grows, move the detail to
  `agents/` instead of squeezing the text.
- **Give it a "Read before" table.** "Writing or changing a test" tells an agent when to open the file. "Testing
  guidelines" doesn't.
- **Repeat only the rules that cost the most to miss.** They are the safety net for the day the agent doesn't open the
  right file.
- **Write rules that can be checked.** "Under 200 lines" can be followed. "Keep it clean" can't.
- **Use MUST for what is never negotiable,** and few of them. When everything is a MUST, nothing is.
- **Say what needs a person's approval,** such as deploys, deletions and new dependencies.
- **Say what "done" means,** as a list of results.
- **Say which one wins** when a rule and the existing code disagree. Agents copy the code they see.

## Splitting rules into agents/

- **One file per kind of task,** not per technology or team. The question is: what is someone about to do?
- **Split when the readers differ.** If every task that needs one half also needs the other, keep them together.
- **A good size is one that you would read before starting.** If you would skim it, split it or cut it.
- **Let tools enforce what they can.** A rule in the linter costs nothing to load and is never forgotten. Delete it
  from the text.
- **Add a rule after a mistake, not before.** Write down what went wrong the second time that you correct it.
- **Give the reason when it isn't obvious.** An agent that knows why can handle the case you didn't write.

Common files: structure, code style, testing, and plans and docs. Then the ones your project needs: interface,
accessibility, data, security, releases.

## Slicing the work

The same idea applies to the code. When a feature lives in one folder and doesn't reach into others, an agent can
change it after reading only that folder.

- Put code that changes together in the same place, with its tests.
- Share code when a second feature needs it, not before.
- Plan in slices that work from end to end. "The form sends a message" can be checked. "All the types" can't.

## Writing documents that the search finds

- **Write what the code doesn't show:** rules, limits, how parts work together, and why. A list of names and files is
  found faster in the code, and goes out of date.
- **Name the constant next to its rule,** such as "up to 4 photos (`MAX_PHOTOS`)". Whoever needs the code can grep for it
  instead of guessing its name.
- **End a section with a question that it answers,** in everyday words, such as "How many pictures can a job have?". People
  don't search with the words of the document. In our tests, more searches found the right section with it.
  `docplan check` warns when the question finds another section first.
- **One topic per section,** under a heading with the words that someone would type.
- **Put the whole answer in one section.** An agent that finds it there can stop. The search returns it without its
  neighbors, so it has to make sense alone.
- **Keep it right.** An agent that finds the answer in the docs may not check the code.
- **Say each fact once.** A second copy goes out of date, and competes with the first in the results.
- **Add `keywords`** for words that people use and the text doesn't, and `synonyms` for the ones that apply everywhere.
  Keep them specific: a common word, such as "list", brings the document up for questions about something else.
- **Look at what missed.** `docplan usage --missed` lists the searches that worked only with other words. Those words are
  good `keywords`.
- **Ask what to improve first.** `docplan doctor` names the rules that name documents but not the search, and the
  documents without `keywords`.
- **Consider the [search by meaning](../README.md#search-by-meaning)** when you have many documents and good `keywords`
  aren't enough. It is an add-on, and a clear heading and a closing question still help everyone who doesn't have it.
- **Check what a new document took from others.** Run `docplan benchmark` before you write it, and `benchmark --keep`
  after: it lists the questions that moved.
- **Describe how it is now.** Git has the history.
- **Keep a section called "Why it is this way"** for choices that look like mistakes. Without it, an agent will
  helpfully undo them.

## Planning with agents

- **One plan is one pull request,** in phases that each leave the project working.
- **End every phase with "Done when":** a result that you can check without reading the code.
- **List the questions that each phase will answer,** in everyday words. Whoever plans it knows what people will ask, and
  the questions go into the documents with the result.
- **Start each plan, and each of its phases, in a new session.** The plan says what to read first, so nothing from the
  last conversation is needed. In Claude Code, hooks remind you at the end of a phase and find the next one.
- **Review between phases.** A wrong turn costs one phase instead of the whole plan.
- **Change the plan when the work proves it wrong,** then go on.
- **Mark each finished phase.** Then `docplan plan show` gives the next one, and nobody reads the whole plan again.
- **Move lasting facts to `docs/` before you merge,** name the document in the plan's `docs`, and archive the plan. Old
  plans describe a project that no longer exists, and often only one person has them. For the plans that are already
  finished, ask your agent to follow `docplan plan to-docs`.
- **Use `suggested_model`** to run a plan full of decisions with a stronger model, and one that follows a pattern with
  a faster one.

## When an agent ignores a rule

| What you see                                | What to try                                                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| It never opened the file                    | Make the "Read before" row match how you describe the task                                                    |
| It forgot halfway through a long session    | Its context was compacted: ask it to read the file again. In Claude Code, the `after-compact` hook reminds it |
| It copied older code that breaks the rule   | Fix the old code, or say in the rule that the rule wins                                                       |
| It followed the words but not the intention | Add the reason and one short example                                                                          |
| It does this again and again                | Move the rule to a linter, a test or CI                                                                       |
| It says that it is done, and it isn't       | Ask for the output of the checks, not for a summary                                                           |

## Splitting the rules you have

Do it in a branch, and read the result: these files change how every later task is done. Run `docplan init` first, then
give your agent this:

```text
Split our AGENTS.md (or CLAUDE.md) into a short core and task files.

1. Read it whole. List every rule with where it should go:
   - core: applies to every task, or is very costly to miss
   - agents/<task>.md: only matters for one kind of task
   - docs/: explains how something works and isn't a rule
   - tool: our linter, formatter or CI already enforces it, or could
   - remove: out of date, repeated, or visible in the code
2. Show me the list and wait for my answer. Don't change the meaning of any rule.
3. Write the files, each with a docplan header. Add a "Read before" table to the core that links to all of them.
4. Run docplan check, and tell me which rules you removed.
```

Then write a few questions in `docplan.questions.json` and run `docplan benchmark`. It shows whether the answers are
found, and which headings need better words. After a few tasks, run `docplan usage` to see whether your agents search
first, and how often they still open whole documents.
