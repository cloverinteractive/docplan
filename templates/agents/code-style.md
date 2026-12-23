---
title: Code style
summary: How code is written here, beyond what the linter and the formatter enforce
agent: docplan starter
agent_version: n/a
model: n/a
updated: YYYY-MM-DD
---

# Code style

Only what a tool can't check. When the linter or the formatter can enforce a rule, configure it there and delete it
here.

## Readable first

- Write for the person who reviews it: small functions, plain logic, no cleverness.
- Use whole words for names, and name things after what they mean, not after their type.
- Return early instead of nesting conditions.
- A value with a meaning gets a name.

## Comments

- Explain why, or what would go wrong otherwise. The code already says what it does.
- Delete unused code. Git remembers it.

## Errors

- Handle an error where something useful can be done about it. Otherwise let it through.
- MUST NOT hide an error, or report success when something failed.
- A message says what happened and what to do next.

## In this project

TODO: two or three choices that a newcomer would get wrong, each with a short example.
