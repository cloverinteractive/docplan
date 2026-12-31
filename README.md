# docplan

**Your coding agent finds the rules and reasons in your docs, often in one step.**

An agent that needs to know how something works searches the whole project for a word, then opens files until it understands. Every line it reads takes tokens and room in its context. `docplan` indexes your project's markdown by section and answers with the section that says it.

In a small test with Claude Code, two questions that the docs answer took **66% and 28% fewer tokens** than without docplan. One about the code alone took about the same, and one that needed both took 42% more. [What to expect](#what-to-expect) has the details.

It also checks that every document says who wrote it and with which model, and takes plans from draft to archive.

It runs on your machine: no account, no npm dependencies, and nothing sent anywhere. It needs no AI model. An [optional add-on](#search-by-meaning) has a small one, for questions in other words than your docs, and it runs on your machine too.

## How it works

```mermaid
flowchart TD
  task[An agent has a question] --> kind{What does it need?}
  kind -->|a name, or where something is in the code| grep[It uses grep, without docplan]
  kind -->|how it works, its rules, or why| search["docplan search 'contact dialog'"]
  search --> changed{Did a document change?}
  changed -->|yes| split[Split docs, rules and open plans at their headings]
  split --> index[("Index: .docplan/index.db")]
  changed -->|no| index
  index --> hits["The best section, and the next 4 as path:start-end"]
  hits --> enough{Enough?}
  enough -->|no| slice[It reads the lines of another one, or searches with other words]
  enough -->|yes| work[It goes on with the task]
```

`AGENTS.md` tells the agent which way to choose. It doesn't always follow that.

What the agent sees:

```console
$ docplan search "contact dialog" --limit 2
agents/routing.md:38-48  2. Routing and document head > 2.2 The contact dialog
## 2.2 The contact dialog

`/contact` is a dialog over another page.

- Links to it use...

Other matches, by their lines:

DESIGN.md:151-161  Design > Components > Contact dialog
    ### [Contact] [dialog] - `725px` at most, white, radius `4px`, shadow `1px 3px 15px 2px rgb(0 0 0...
```

## What to expect

**docplan helps when the answer is in your docs:** how something works, its rules and limits, and why it is that way. It doesn't help to find a name, a constant or a place in the code. Grep does that, and often in one step.

### With an agent

We asked Claude Code the same four questions about a web app and its API, with docplan and without it, three times each. Without docplan, it had the same documents and code, and searched them with grep. These are the average tokens it processed for a whole answer:

| Where the answer is                        | Without docplan | With docplan | Difference   |
| ------------------------------------------ | --------------- | ------------ | ------------ |
| In the docs, in one section                | 77,700          | 26,300       | **66% less** |
| In the docs, and the agent also read code  | 98,700          | 71,000       | **28% less** |
| Only in the code                           | 71,400          | 73,700       | 3% more      |
| A limit in the docs, its place in the code | 32,000          | 45,500       | 42% more     |
| **All four**                               | **279,800**     | **216,500**  | **23% less** |

All 24 answers were right.

- **It is a small test:** one project with good docs, four questions, and short sessions. The same question can take almost twice as many tokens from one time to the next. Measured in December 2026 with Claude Code 2.1.358 and Claude Opus 5.6.
- **An agent that finds the answer in the docs may not check the code.** That is where the first question saves most, and it is only as right as your docs are.
- **The instructions it adds to `AGENTS.md` cost about 480 tokens a session,** which are in these numbers.
- **With a few short files, you may not need it.**

### The search alone

`docplan benchmark` checks whether the search finds the right section. It compares with reading the right file whole, which is more than an agent with grep reads, so **don't take "saved" as what an agent saves**. Use it to see if a change to your docs helps:

|                                     | A website | A web app and its API |
| ----------------------------------- | --------- | --------------------- |
| Documents                           | 14        | 61                    |
| Questions                           | 16        | 47                    |
| Right section first                 | 12 of 16  | 27 of 47              |
| Right section in the first five     | 16 of 16  | 41 of 47              |
| Tokens, reading the files           | 32,847    | 560,433               |
| Tokens, with docplan                | 8,870     | 99,188                |
| Saved in total                      | 73%       | 82%                   |
| Saved on the question in the middle | 69%       | 81%                   |

A miss costs the search and the whole file. In the web app, 40% of docplan's tokens come from a single miss, in its longest document. Tokens are estimates, at four characters each.

To test your own docs, write `docplan.questions.json` and run `docplan benchmark`. [`docplan usage`](#usage-in-real-work) shows what happens in real work.

```json
[
  {
    "question": "how forms are sent",
    "path": "docs/architecture.md",
    "heading": "Sending the forms"
  }
]
```

Each run is kept in `.docplan/`, and the next one says what moved. Here, a new document took the place of a better one (an example, with invented numbers):

```console
Since the run of 2026-01-05, it got worse:
Found first: 12 to 11. Found: 16 to 16. Tokens: 8870 to 9320 (+5.1%)
Down: 1
  #1 to #3: how forms are sent
    now first: docs/contact.md  Contact > Forms
Most of the added tokens:
  +450: how forms are sent
```

It says "worse" when fewer questions are found or come first, or when the tokens grow by more than 1%. While you reword a document, run `docplan benchmark --keep`: it compares with the same earlier run each time, instead of with your last try. When you move a document or rename a heading, update its questions but keep their words: they are still compared, and the report says how many.

When a question misses, it shows what came first instead. Read it before you blame the search: the question may expect the wrong section. It also shows why it missed:

- **"Ranked too low"** gives the section's real place. Other sections match the question better. A heading that says what the section answers brings it up.
- **"No match"** means that the section shares no word with the question.
- **"Other lines of the right section"** means that the search gave another part of a long section. It is only checked for a question with a `"text"`: some words from the line that answers it.
- **"Not in the section"** lists the question's words that it doesn't have. Add the ones that matter to the document's `keywords`, or to `synonyms` when they mean the same in the whole project.

## Install

You need Node 22.16 or later, and nothing else. The search uses the SQLite that comes with Node: earlier versions have it without full-text search.

To see what it would change in your project, without installing or changing anything there:

```sh
npx @cloverinteractive/docplan init
```

To set it up:

```sh
npm install --save-dev @cloverinteractive/docplan
npx --no -- docplan init --write
```

`npx --no --` runs the installed command and never downloads another package with the same name. The examples below leave it out.

Releases are also copied to [GitHub Packages](https://github.com/cloverinteractive/docplan/pkgs/npm/docplan), which asks for a token to install them.

`init` adds:

- `docplan.config.json`, with the documents it finds
- a short section on finding and writing docs in `AGENTS.md`, or in `CLAUDE.md` when that's the one you have
- five hooks in `.claude/settings.json`, next to the ones you have

Anyone who joins only runs `npm install`: the first search builds the index. That includes people who had the project before you added docplan.

It doesn't decide whether your plans go in git. To keep them on your machine, add `docs/plans/` to `.gitignore`.

### Updating

From any version, 0.1 included:

```sh
npm install --save-dev @cloverinteractive/docplan@latest
docplan init          # shows what the new version would change
docplan init --write  # changes it
docplan doctor        # says what else would help
```

- **`npm update` isn't enough.** Before 1.0, it stays in the same 0.x version: from 0.1.1 it never gets to 0.2.0.
- **Don't skip `init`.** The search works without it, but your agents keep the instructions of the old version, and new hooks are missing. It replaces docplan's own section in `AGENTS.md`, so keep your rules outside of its marks. Your settings and the rest of your files stay as they are.
- **The index updates itself,** with the first search.
- **With the [add-on](#search-by-meaning),** update both packages in the same command.

How do I upgrade docplan from an old version?

## Adding docplan to a project that already has documents

You don't have to rewrite your documents: the search works with the ones you have, with or without headers. After [`init --write`](#install), in this order:

1. **Look at what is indexed.** `docplan list` shows every document. Add the ones that are missing to `files` or `folders` in `docplan.config.json`.
2. **Ask something you know the answer to:** `docplan search "how are forms sent?"`. When it misses, the document may not have those words, or the answer may not be written down.
3. **Decide about headers.** `docplan check` asks for one in every document, which can be a long list at first. Ask your agent to add them, or ask for fewer: `"documentFields": []` in the [settings](#settings) asks for none, and `withoutHeader` leaves out single documents. `title`, `summary` and `keywords` are the ones that help the search and `list`.
4. **Follow `docplan doctor`.** It names what helps most in your project, with the reason and what to do. Your agent can do most of it:

   > Run `npx --no -- docplan doctor`. Take the suggestions one at a time, and show me what you would change before you do it.

5. **Save what old plans know.** If you have finished plans, `docplan plan to-docs` tells your agent how to turn what is still true into [documents](#from-plans-to-documents).
6. **Write a few real questions** in `docplan.questions.json`, and run [`docplan benchmark`](#the-search-alone). From then on, you can see if a change to your documents helps.

Then work as usual. After a week or two, `docplan usage` shows [what agents searched for](#usage-in-real-work), and `doctor` learns from it: which words found nothing, and which long documents are still opened whole. If people ask in other words than your documents use, try the [search by meaning](#search-by-meaning).

The [guide](docs/guide.md) goes further: how to write rules that agents follow, and documents that the search finds.

What do I do first when I add docplan to a project that already has documents?

## Starter rules

For a project without rules of its own, `--starter` also adds a set to begin with:

```sh
docplan init --starter          # shows the files
docplan init --starter --write  # writes them
```

| File                       | What it is                                                                     |
| -------------------------- | ------------------------------------------------------------------------------ |
| `AGENTS.md`                | The short core: commands, what to read before each task, and what "done" means |
| `agents/structure.md`      | Where files go, and how features stay independent                              |
| `agents/code-style.md`     | What a linter can't check                                                      |
| `agents/testing.md`        | What gets a test, and what a person checks                                     |
| `agents/plans-and-docs.md` | How to write plans in phases, and documents that the search can find           |
| `docs/architecture.md`     | How the project works, and the choices not to undo by mistake                  |

They work for any language. Fill in the lines marked TODO, and delete what doesn't apply. It never replaces a file, and stops if you already have rules.

**Already have an `AGENTS.md`?** The [guide](docs/guide.md) says how to split it, with a prompt for your agent, and what we learned about rules that agents follow.

## Which agents it works with

Any agent that can run a command. There is no server or protocol: the agent reads the instructions in `AGENTS.md`, runs `docplan` in its terminal and reads the text it prints.

| Feature                                                      | Any agent | Claude Code |
| ------------------------------------------------------------ | --------- | ----------- |
| Every command in the [table below](#commands), except `hook` | Yes       | Yes         |
| Instructions in `AGENTS.md`                                  | Yes       | Yes         |
| Its searches are recorded, for each plan                     | Yes       | Yes         |
| The documents it opens by itself are recorded                | No        | Yes         |
| Told right after saving that a header needs attention        | No        | Yes         |
| Reminded of the rules after its context is compacted         | No        | Yes         |
| Reminded to start each phase of a plan in a new session      | No        | Yes         |

The last four are hooks, which each agent does in its own way. With another agent, run `docplan check` before a commit or in CI to catch the same missing fields.

## Commands

| Command                                           | What it does                                               | Options                                               |
| ------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------- |
| [`init`](#install)                                | Shows what setting up docplan would change, or changes it  | `--write`, `--starter`                                |
| [`search "<words>"`](#search)                     | Prints the best section, and where the next ones are       | `--limit`, `--path`, `--full`, `--brief`, `--rebuild` |
| [`index`](#search-by-meaning)                     | Gets the documents ready to search by meaning              | `--workers`                                           |
| [`list`](#search)                                 | Lists the documents with their status and summary          | `--path`                                              |
| [`check`](#checks)                                | Checks the document headers, the rule files and the links  |                                                       |
| [`doctor`](#suggestions)                          | Suggests what would help agents find things                | `--all`                                               |
| [`plan new <title>`](#plans)                      | Creates the next numbered plan                             | `--branch`                                            |
| [`plan list`](#plans)                             | Lists the open plans, and what each one waits for          |                                                       |
| [`plan show [plan]`](#plans)                      | Prints the phase to work on                                | `--phase`                                             |
| [`plan archive`](#plans)                          | Moves the merged plans to the `done` folder                | `--dry-run`                                           |
| [`plan to-docs [plan]`](#from-plans-to-documents) | Tells your agent how to turn finished plans into documents | `--limit`                                             |
| [`benchmark`](#the-search-alone)                  | Tests the search with your own questions, and what moved   | `--keep`                                              |
| [`usage`](#usage-in-real-work)                    | Reports the searches and document reads of real work       | `--since`, `--sessions`, `--missed`                   |
| [`hook <name>`](#claude-code-hooks)               | What Claude Code's hooks call. You don't run it yourself   |                                                       |

`docplan --help` explains each option.

## Search

```sh
docplan search "contact form"          # the best section, and the next ones as path:start-end
docplan search "contact form" --full   # several sections, printed whole
docplan search "contact form" --brief  # only where they are
docplan list --path docs/plans/        # every document, with its status and summary
```

It prints the text of the best one, up to about 800 tokens, so an agent often needs no second step. Which option fits:

| When                                  | Use                                              |
| ------------------------------------- | ------------------------------------------------ |
| You know the area, such as the API    | `search "<words>" --path api/`                   |
| You need several whole sections       | `search "<words>" --full`                        |
| You only want to see where things are | `search "<words>" --brief`                       |
| You need a name or a place in code    | grep, without docplan                            |
| You don't know which documents exist  | `list`                                           |
| You go on with a plan                 | [`plan show`](#plans), instead of the whole plan |

`--full` prints the best section whole, and the next ones while they fit in about 2,000 tokens. Of the rest it gives the lines, to read only if they are needed.

Of a section longer than about 800 tokens, a search gives the part that matches best, and says where the whole section is:

```console
docs/forms.md:140-168  Forms > Errors  (part of 92-215)
```

A part never cuts a paragraph, a list item or a code block. Your documents don't change.

Search with the whole question, in its own words: it [found more](docs/decisions.md#why-agents-search-with-the-whole-question) than a few nouns, or a guess of the answer. Endings don't matter ("validated" finds "validation"), a match in a heading counts most, and a doc ranks above a plan that matches as well. Only the best section of each open plan competes with the docs: its others come last, unless `--path` names the plans folder.

"contact dialog" also finds `ContactDialog`, and a task id such as `ABC-12` finds that task and no other.

A document's header can add words that people search for but the text doesn't use:

```yaml
---
title: The contact dialog
summary: How it opens over another page
keywords: modal, popup
---
```

Add them when you write the document, and when a search misses and other words find the answer. For a pair of words that several documents need, use `synonyms` in the [settings](#settings). Don't take either from a plan: plans often stay out of git, and the settings don't.

### Search by meaning

docplan looks for the words of a question. When someone asks "can I take back an offer?" and the document says "withdrawing a bid", it can miss. An optional add-on, [docplan-meaning](https://github.com/cloverinteractive/docplan-meaning), also compares meanings, with a small model that runs on your computer:

```sh
npm install --save-dev @cloverinteractive/docplan-meaning
docplan index
```

That is all: `docplan search` uses it from then on. To stop, uninstall it.

**Is it worth it?** With many documents and questions in everyday words, yes. With a few documents, you don't need it. These are the questions that found the right section first, in copies of two projects:

| Questions                      | Words only | With the add-on | Tokens |
| ------------------------------ | ---------- | --------------- | ------ |
| Web app, 148 in everyday words | 32         | 43              | -23%   |
| Web app, 58 of its own         | 39         | 42              | -10%   |
| Web app, 54 of them reworded   | 35         | 40              | -13%   |
| Website, 16 of its own         | 12         | 13              | -2%    |
| Website, 12 in everyday words  | 3          | 6               | -21%   |

None dropped out of the first five. We chose how much meaning counts with these same questions, so expect somewhat less. To know for your project, run `docplan benchmark` before you install it, and again after `docplan index`.

**What it costs:**

- **Size:** 27 MB to download and 44 MB on disk, for everyone who installs the project, CI included. docplan itself takes less than 1 MB.
- **Time:** about a second more for each search.
- **The first `docplan index`:** about two minutes for a project with 66 documents, with `--workers 6`. By default it uses three threads and about 0.7 GB of memory. If you stop it, it goes on from there the next time.

**After that,** a search notices the sections that changed and updates them in the background. Until then, they are found by their words. After a change to many documents, it asks you to run `docplan index` again.

- **A question with a code name,** such as `ContactDialog`, `MAX_PHOTOS` or a path, is only searched by words. That finds them better, and as fast as before.
- **When the add-on can't be used,** the search goes on by words and says why.
- **`benchmark` says which search it used,** and when the earlier run used another one, since two computers differ when only one has run `docplan index`. `check` always uses words.
- **It only knows English well.** We haven't tested other languages.

How do I turn on the search by meaning, and is it worth it for my project?

## The index

One SQLite file, `.docplan/index.db`, which hides itself from git. The markdown is the source of truth: delete the index whenever you like, and the next search builds it again. `docplan search "<words>" --rebuild` does the same without deleting it.

```mermaid
erDiagram
  documents ||--o{ sections : "path"
  sections ||--o{ section_parts : "path, start_line"
  documents {
    text path PK
    text title
    text summary
    text status "plans: draft to built"
    text suggested_model "the model to run a plan with"
  }
  sections {
    text path "searched"
    text heading "searched, counts most"
    text body "searched"
    text keywords "searched, from the header"
    text code_names "searched, ContactDialog as Contact Dialog"
    text trail "Design > Layout > Breakpoints"
    int start_line
    int end_line
  }
  section_parts {
    text body "searched"
    text code_names "searched"
    text path
    int section_start_line
    int start_line
    int end_line
  }
```

- `documents` has one row per file, from its header. `docplan list` reads it.
- `sections` has one row per heading, in a full-text table (FTS5). `docplan search` reads it, and `start_line` and `end_line` are the lines the agent opens.
- `section_parts` has the parts of each long section. The ranking doesn't use it: it only chooses which lines of a section to give.

With the [add-on](#search-by-meaning), `.docplan/meaning.db` has the numbers that stand for each section's meaning. It is a file of its own because they take longer to make: only a text that changes gets new ones.

## Usage in real work

`docplan benchmark` tests the search with your questions. `docplan usage` shows what agents did with it (an example, with invented numbers):

```console
$ docplan usage
Plan             Searches  Search tokens  Doc reads (partial)  Read tokens  Whole docs      Saved
01-contact-form        12          3,900              15 (11)        5,500      31,000  70 to 76%
No plan                 3            900                4 (1)        4,300       6,100        15%
Total                  15          4,800              19 (12)        9,800      37,100  61 to 68%

After a search: 9 read at the lines found, 3 read whole, 2 only what it printed, 1 printed in full.
Searches with --full: 1, tokens: 1,200.
Searches by the plan's status: 8 draft, 4 in-progress.
Docs read again in the same session: 2.
Docs read or searched from the terminal: 3. Not in the table: how much was printed isn't known.
Reads of plans: 7, again in the same session: 6, tokens: 12,500. Not in the table: an agent rereads the plan it works on.
Reads of rule files: 6, again in the same session: 2, tokens: 8,300. Not in the table: they are read whole on purpose.
```

```sh
docplan usage --since 2026-01-05  # only from this day on, in UTC
docplan usage --sessions          # one line for each session instead of each plan
docplan usage --missed            # also the searches that worked only with other words
```

- **"Saved" is an estimate:** the tokens that searches and reads took, against reading the same documents whole, once in each session. Nobody can know what the agent would have read without docplan. With fewer than three documents it shows `-`: one of them would decide it.
- **It compares with reading whole documents,** which isn't what an agent does without docplan: it also searches with grep. The [test with an agent](#what-to-expect) is closer to that.
- **"61 to 68%" is a range.** A search prints the text of its best section, and nobody knows if that was the answer. The first number counts only the documents that were opened. The second also counts the ones a search printed a part of, as if each had the answer.
- **"Search tokens" is what docplan itself costs,** whatever was saved. `--full` can be most of it.
- **Plans and rule files aren't in the table,** because an agent reads them with docplan or without it. Their tokens are below it. Until 0.2.0, plans were in the table: what was recorded then is counted in the new way too.
- **Your numbers are yours.** They depend on your documents, your agent and the work.
- **It works with any agent, but not equally.** Searches always count. Documents that an agent opens by itself need a hook, which `init` adds for Claude Code. Without it, a plan has nothing to compare and shows `-`, unless the agent searches with `--full`.
- **`--missed` finds words for `keywords`.** It pairs a search that led nowhere with the next one, when they share a word. It quotes what was searched, so look at it before you share it.

### What it records

Each search, and each document that Claude Code reads, adds a line to `.docplan/usage.db`: when, in which session, for which plan and its status, what was searched and found, and how many tokens it took. The plan is the open one whose `branch` is checked out, or whose `task` is in the branch's name.

It stays on your computer. Git doesn't see it, and docplan sends nothing anywhere. It holds the words that were searched and the paths of your documents, never their text. Delete the file to start over, or set `recordUsage` to `false` to stop it.

When Claude Code reads a document with a terminal command, such as `cat` or `grep`, only the document's path is recorded, or the folder's. The command never is. It recognizes the usual commands, not everything a terminal can do.

## Plans

A plan is a markdown file that says what will be built, in which phases, and how to know that each one is done.

```sh
docplan plan new "Contact form" --branch features/contact  # docs/plans/01-contact-form.md
docplan plan list                                          # the open ones, and what each waits for
docplan plan show                                          # the phase to work on, for this branch
docplan plan archive --dry-run                             # says which merged ones would move
docplan plan archive                                       # moves them to docs/plans/done/
```

```mermaid
flowchart TD
  new[docplan plan new] --> draft
  subgraph open["docs/plans/: open, and searched"]
    draft --> ready --> progress[in-progress] --> built
  end
  built --> archive[docplan plan archive reads the git history]
  archive --> merged{Is the work on a main branch?}
  merged -->|not yet| built
  merged -->|yes| done["docs/plans/done/: kept, and no longer searched"]
```

You or the agent set the status in the plan's header. Archiving keeps finished plans out of the search, so old decisions don't compete with the current docs. Run it by hand or from a git hook, such as `post-merge`.

`plan show` prints the plan's introduction, the next phase that isn't done and the lines of everything else, so an agent doesn't read a long plan again to go on. A phase has a number in its heading, such as `### 2. The request`. It is done when all its boxes are ticked, its heading ends in "(done)", or one of its lines starts with "**Built".

**Start each phase in a new session.** A long session costs more with every step, and agents read their plan and rules again in it. With Claude Code you don't have to remember: when an edit finishes a phase, a hook asks Claude to end by telling you to type `/clear`. The new session is told which phase comes next, so "go on" is enough. Ask for several phases in a row, and it doesn't stop between them.

`plan new` fills in what it can know. Each phase has a place for the questions that people will ask about its result, and `plan to-docs` has the agent put them into the documents, where they help the search. For your own template, write `docs/plans/_template.md`, with `{{title}}` where the title goes.

These header fields drive the rest:

| Field        | Example            | What it does                                                                                  |
| ------------ | ------------------ | --------------------------------------------------------------------------------------------- |
| `status`     | `in-progress`      | `draft`, `ready`, `in-progress` or `built`                                                    |
| `depends_on` | `03, 05`           | The plan waits until these are archived                                                       |
| `pr`         | `23`               | Archived once a commit on a main branch ends in `(#23)`, or merges that pull request          |
| `branch`     | `features/contact` | Archived once a merge commit names the branch and the status is `built`                       |
| `task`       | `ABC-12`           | The same, with a task id in a commit's subject or a merged branch's name. Several: use commas |
| `docs`       | `docs/forms.md`    | The documents that say what the plan settled, or `none`                                       |

A plan needs a `pr`, a `branch` or a `task`. A squash merge doesn't name its branch, so a plan merged that way needs its `pr`. With a `pr`, the status doesn't matter.

### From plans to documents

Archived plans aren't searched, and plans often stay on one computer. What they settled has to reach a document, or everyone else has to find it out again.

```sh
docplan plan to-docs     # the finished plans with the most to add, and what to do with them
docplan plan to-docs 12  # only that one
```

Ask your agent to run it and follow it. docplan has no AI, so it doesn't write the documents. It finds the plans, says which lines to read, and gives the steps. The agent keeps what is still true, checks it against the code, and names the documents in the plan's `docs`. It works in a project that has plans and no documents, a few plans at a time.

**Not every plan is worth it.** If you update your documents along with the code, most of a plan is already in them, and turning it into another one only costs tokens. So docplan counts the code names in a plan, such as `ROW_LIMIT`, that no document has. When fewer than a quarter are missing, the plan is "probably covered" and comes last. That is a sign, not a proof.

**A new document can also make the search worse,** by coming before a better one. With a [questions file](#the-search-alone), the agent runs `docplan benchmark` before and after, sees which questions moved, and undoes what doesn't help.

In a project with several parts, say where the documents of each one go. The plans can still be in one folder:

```json
{ "docsFolders": { "web": "web/docs", "api": "api/docs", ".": "docs" } }
```

`"."` is for what concerns the whole project. These folders are indexed too, so they don't have to be in `folders`. Without the setting, docplan goes by your `rules`: `web/AGENTS.md` means `web/docs/`.

After that, Claude Code is reminded when a plan becomes `built`, `plan archive` says which plans have no document, and `docplan doctor` counts the ones that may have something to add.

## Checks

`docplan check` fails, with one line per problem, when:

- a document's header is missing a field, or a plan has an unknown status
- `AGENTS.md` is too long, doesn't link to one of the rule files in `agents/`, or links to one that doesn't exist

Run it before a commit or in CI.

It also warns, without failing, when a question at the end of a section finds another section first. Then two sections answer it, or its own needs the question's words in its heading. Plans and rule files are left out.

And it warns about links to a document, or to a heading in one, that isn't there, such as after you split a document. It leaves out plans and templates, and doesn't know headings that are underlined with `===` or `---` instead of starting with `#`.

## Suggestions

`docplan check` says what is wrong. `docplan doctor` says what would help, the most useful first:

```console
$ docplan doctor
docplan works here, with 61 documents in the index.

1. Rules that name documents, but not the search: api/AGENTS.md.
   Why: An agent that follows them opens the documents whole.
   Do: Next to the documents they name, say to run `docplan search "<the question>"` first.
```

It looks at:

- **the setup:** the instructions for agents, also when they are from an earlier version, Claude Code's hooks, and markdown that isn't in the index
- **the documents:** finished plans that no document covers, missing `keywords` and summaries, questions for `benchmark` that are out of date, and last, long sections
- **the last 30 days of [real use](#usage-in-real-work),** once there are 10 searches: words that missed, `--full`, and long documents that are often opened whole

It shows five suggestions, and `--all` shows the rest. It never changes your files, and fails only when docplan can't work.

## Claude Code hooks

| Hook                          | When                                 | What it does                                                                                         |
| ----------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `docplan hook document-saved` | `PostToolUse`, for `Write\|Edit`     | Tells Claude what the header is missing, that a phase is done, or that a built plan has no documents |
| `docplan hook document-read`  | `PostToolUse`, for `Read`            | Records which lines of a document were read, in the background                                       |
| `docplan hook terminal-read`  | `PostToolUse`, for `Bash`            | Records which documents a terminal command read, in the background                                   |
| `docplan hook after-compact`  | `SessionStart`, for `compact`        | Reminds Claude of the rule files the next step needs, and of `plan show`                             |
| `docplan hook new-session`    | `SessionStart`, for `startup\|clear` | Tells Claude the next phase of the branch's plan. Without a plan for the branch, it says nothing     |

A hook can't start a new session or clear one, so you type `/clear`.

The model is compared when Claude writes a whole document or changes its `model` line, not after a small edit. That needs Claude Code 2.1.345 or later.

## Settings

Optional, in `docplan.config.json` at the root of the project:

| Setting          | Default                                                              | What it is                                                        |
| ---------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `files`          | `["README.md"]`                                                      | Single documents to index                                         |
| `folders`        | `["docs", "agents"]`                                                 | Folders whose markdown is indexed                                 |
| `docsFolders`    | `{}`                                                                 | [Where new documents go](#from-plans-to-documents), by part       |
| `plansFolder`    | `docs/plans`                                                         | Plans rank below the docs, and its `done` folder isn't searched   |
| `mainBranches`   | `["main", "master"]`                                                 | Where finished work is merged. One that doesn't exist is skipped  |
| `synonyms`       | `[]`                                                                 | Words searched together, such as `[["slider", "carousel"]]`       |
| `questionsFile`  | `docplan.questions.json`                                             | The questions of `docplan benchmark`                              |
| `documentFields` | `["title", "summary", "agent", "agent_version", "model", "updated"]` | The header fields every document must have                        |
| `planFields`     | `["status", "branch", "suggested_model"]`                            | The ones a plan must have as well                                 |
| `withoutHeader`  | `["README.md"]`                                                      | Documents that need no header                                     |
| `rules`          | `[{ "core": "AGENTS.md", "folder": "agents", "maxLines": 200 }]`     | The rule files; a monorepo can have several sets                  |
| `recordUsage`    | `true`                                                               | Whether [its use is recorded](#what-it-records), on your computer |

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

It is written in TypeScript and published as plain JavaScript, so using it needs no TypeScript.

[Why docplan is this way](docs/decisions.md) has the reasons behind the search, such as why search by meaning is an add-on, and the ideas that were tried and dropped. [Contributing](CONTRIBUTING.md) says how to try a new one.

## License

[MIT](LICENSE)
