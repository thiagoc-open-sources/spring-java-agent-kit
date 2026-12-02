---
kind: decision
id: D0004
status: locked
name: Every record carries a name in its frontmatter
date: 2026-08-26
supersedes: []
---

# Every record carries a name in its frontmatter

`name` is required on all three kinds, not just on functionalities. It repeats
the record's heading, and it is the only thing a tool is allowed to use when it
has to say which record it means.

## Why

Law 2 forbids the alternative. A tool that wanted to show `R0001 — records pass
the check` had two ways to get that text without a frontmatter field, and both
are the failure this repository was built to escape:

- **Read the first `#` heading out of the body.** The body is prose. A fenced
  code block, a commented-out YAML example or a shell snippet can all contain a
  line starting with `#`, and every one of them defeats the reader. This is
  exactly the class of defeat the predecessor died of — strikethrough, bold
  table cells and non-canonical headings each broke a reader of documents the
  same system had just written.
- **Derive it from the filename.** `R0001-records-pass-the-check.md` looks like
  it carries the name, but the convention is not enforced anywhere, so the
  answer would be right until somebody renamed a file and silently wrong after.

Frontmatter is the data (D0001). A record's own name is data. It was only ever
absent because functionalities needed it first and nothing had yet asked the
question of the other two kinds.

The cost is one line per record and one more required field in the check.

## What was chosen against

- **Parsing the heading out of the body** — free, and forbidden by law 2.
- **Deriving from the filename** — free, and wrong the first time a file is
  renamed without its record being touched. A check could enforce the filename
  convention instead, but that trades one required field for a naming rule and a
  second mechanism, and leaves the name unreadable to anything that has only the
  parsed frontmatter in hand.
- **Leaving rules and decisions unnamed and printing bare ids** — costs nothing
  to build and makes every hook's output unreadable. `R0001` in the middle of an
  edit tells nobody anything.

## What would make this wrong

If the body were ever given a parsed structure — a required first line, a
machine-read heading — then the name would already be available and this field
would be duplication. That would mean reversing D0001, which is the decision
this whole format rests on.
