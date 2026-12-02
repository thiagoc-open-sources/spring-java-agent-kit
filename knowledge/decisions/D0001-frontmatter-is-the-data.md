---
kind: decision
id: D0001
status: locked
name: Frontmatter is the data; the body is the reasoning
date: 2026-08-25
supersedes: []
---

# Frontmatter is the data; the body is the reasoning

A record is one file. Its frontmatter is read by a YAML parser and carries every
field a machine acts on. Its body is prose for a person and is never parsed.

## Why

The predecessor to this project could not reliably read the documents it had
just written. Strikethrough defeated a reader that looked for open questions, so
answering a question and striking it — exactly as three separate documents
instructed — left it being asked forever. Bold table cells defeated another. A
`--json` call once returned a markdown table separator as if it were an
identifier. The recurring diagnosis: *the product
cannot reliably read the documents it just wrote.*

The cause was one file serving two readers. Splitting it removes the failure
class rather than patching instances of it: nothing a person writes in the body
can confuse the machine, and nothing the machine needs can be lost to
formatting.

## What was chosen against

**A single structured file per kind** — YAML or JSON holding every decision.
Compact and trivially queryable, but it produces unreadable diffs at any size
and stops being reviewable in a pull request, which is most of why the knowledge
is committed at all.

**A database.** Best queries, worst review. Opaque to git, and unreadable
without the tooling — which is the one property this format must keep.

## What would make this wrong

If the frontmatter grows to the point that it, too, wants prose. That would mean
the split was drawn in the wrong place, not that the split was wrong.
