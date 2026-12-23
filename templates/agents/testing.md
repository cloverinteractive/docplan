---
title: Testing
summary: What gets a test, how tests are written, and what a person checks
agent: docplan starter
agent_version: n/a
model: n/a
updated: YYYY-MM-DD
---

# Testing

TODO: the tools, where the tests live, and how to run a single one.

## What gets a test

- New behavior, and every branch that a user can reach.
- Every fixed bug: first a test that fails because of it, then the fix.
- Not the framework, and not the same thing twice.

## How

- Test what the code does for its user, not how it does it. A refactor shouldn't break a test.
- The name says what is expected: "keeps the draft when sending fails".
- Each test sets up what it needs and leaves nothing behind.
- When a test fails, find out which one is wrong, the test or the code. MUST NOT weaken a test to make it pass.

## What a person checks

TODO: what tests can't see here, such as the look, a real device or an outside service.

Ask for these checks one by one: where to go, what to do and what should happen.
