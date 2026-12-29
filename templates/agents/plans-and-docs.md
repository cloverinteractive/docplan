---
title: Plans and docs
summary: How work is planned in phases, where facts go, and how to write what the search can find
agent: docplan starter
agent_version: n/a
model: n/a
updated: YYYY-MM-DD
---

# Plans and docs

## When to write a plan

When the work takes more than one session, touches several parts of the project, or needs decisions first. A small
fix doesn't need one.

## Writing a plan

- One plan is one pull request, split into phases.
- Every phase leaves the project working, and ends with **Done when**: a result that someone can check.
- Every phase lists the questions that people will ask about its result, in everyday words, such as "How many pictures
  can a job have?". They go into the documents with it.
- What others build on comes first. A phase never needs a later one.
- Say what will be built, not how the decision was reached.
- List what to read first, so that a new session can start from the plan alone.
- Name what is out of scope, and the questions that only a person can answer.

## Working on a plan

- Start in a new session: read the plan whole, then what it lists, and search for the rest. Tick what is done.
- Finish a phase, run the checks and stop for a review. Start the next one in a new session: `docplan plan show` prints
  the phase to work on.
- When the work shows that the plan is wrong, change the plan first.
- Before merging, move the facts that will still matter to `docs/`, and name those documents in the plan's `docs` field.
  An archived plan isn't searched. `docplan plan to-docs` has the steps.

## Writing a document

- One topic per section. The heading uses the words that someone would search for.
- A section makes sense alone: the search returns it without the ones around it.
- A section ends with a question that it answers, as people would ask it. The plan may already have it.
- Each fact is in one place. Link to it instead of repeating it: a copy goes out of date.
- `summary` in the header says what is inside, so that a reader can skip the file.
- Leave out what the code shows, and pasted logs or conversations.
