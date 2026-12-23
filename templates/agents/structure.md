---
title: Structure
summary: Where files go, how features stay independent, and when code becomes shared
agent: docplan starter
agent_version: n/a
model: n/a
updated: YYYY-MM-DD
---

# Structure

## Folders

TODO: list the main folders and what belongs in each one. Leave out what a name already says.

| Folder | What goes in it |
| ------ | --------------- |
| TODO   | TODO            |

## Features

- Code that changes together lives together: one folder per feature, with its tests.
- A feature SHOULD NOT reach into another one. When two need the same thing, it moves to shared code.
- Shared code MUST NOT depend on a feature.
- A good test of the boundary: deleting a feature's folder breaks only the place that lists the features.

## Shared code

- Look for something that exists before writing something new, and extend it when the difference is small.
- Write for one use. Move the code to a shared folder when a second use appears, not in case one does.

## Names

- A file is named after the main thing in it.
- TODO: the naming style of files and folders, with one example of each.
