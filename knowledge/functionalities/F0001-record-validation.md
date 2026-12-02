---
kind: functionality
id: F0001
status: active
name: Record validation
coverage:
  state: partial
  date: 2026-08-27
touchpoints:
  - where: lib/store.mjs
    role: reads the store — resolves the repo root, finds the store directory, splits every record at its frontmatter fence and parses it. The only place frontmatter is read, so a validator and a reader can never disagree about what a record says
  - where: lib/validate.mjs
    role: every rule a record must satisfy — required fields, allowed statuses, id shape and uniqueness, coverage, and touchpoint resolution. Collects problems rather than throwing, so one run names them all
  - where: bin/check.mjs
    role: the binary a hook and CI block on. Thin caller — loads, validates, prints, exits non-zero. Run at a project root it validates the project instead of a repository, which is what it was standing in and could not answer for before 27 Aug
  - where: lib/project.mjs
    role: "the same validation one level up — reads every adopted member's store through the ordinary loader, prefixes each problem with the repository it came from, and folds the project's tickets in beside them. Same flat-list contract as `validate`, so the binary and the Stop hook refuse on identical evidence at either level"
  - where: test/refusal.mjs
    role: exercises the refusal path — builds a store of deliberately broken records in a temporary directory and asserts that each defect is both caught and named. Law 1's own claim, tested rather than asserted
  - where: test/line-endings.mjs
    role: the same records saved with CRLF, a byte-order mark, or both must read exactly as in LF — added 2 Dec 2026, when every record in a Windows clone read as having no frontmatter
  - where: .gitattributes
    role: keeps every text file LF on checkout, so records and the templates init copies never arrive as CRLF on Windows
  - where: package.json
    role: exposes it as `npm run check` and as the `sjak-check` bin
  - where: templates/decision.md
    role: the shape a decision must satisfy; drifting from the check here means records that fail on creation
  - where: templates/rule.md
    role: same, for rules
  - where: templates/functionality.md
    role: same, for functionalities
  - where: templates/work.md
    role: same, for work — the fourth kind, and the only one the repository store does not hold
  - where: knowledge/rules/R0001-records-pass-the-check.md
    role: the rule this functionality enforces — the two are meaningless apart
---

# Record validation

## Why it exists

This repository's first law is that a rule calling itself hard must have a
mechanism that can refuse. Validation is that mechanism, and it is the only
reason any other rule here can be called hard rather than suggested.

It also enforces the second law from the other side: because a record's
frontmatter is validated on the way in, no record can land that a reader cannot
read. The failure class that defeated the predecessor — artifacts written in a
shape their own reader could not parse — is closed at the point of writing
rather than discovered later.

## Core mechanics

Every file under the store is split at the frontmatter fence. The frontmatter
goes through a real YAML parser; the body is carried as an opaque string and
never parsed. Each kind declares its required fields, its allowed statuses and
its id pattern. Ids must be unique across all kinds.

**Loading and validating are separate.** `lib/store.mjs` reads and returns
whatever is there, including records it could not parse; `lib/validate.mjs`
decides what is acceptable. Everything that reads records — the check, the
tools, the hooks — goes through the same loader, which is what stops a record
passing the check and then breaking a tool.

Three checks are more than structural:

- **Every touchpoint without an `owner` must name a path that exists.** A
  touchpoint carrying an `owner` is a seam — an endpoint or an external API
  owned elsewhere — and is not resolved against the filesystem, because this
  repository does not hold that code.
- **`coverage` must be present and honest.** `swept` without a named commit is
  refused, because swept means the proposer was run somewhere knowable and
  without that it is a claim rather than a record.
- **A touchpoint may not carry an unknown field.** `wher:` would otherwise be a
  silently unclaimed file.

Failures are collected rather than thrown on first sight, so one run names every
problem. Exit code is 1 if any exist.

## Impacts

A hook blocks on it, so a broken record cannot land. Changing a template without
changing the check produces records that fail the moment they are created —
which is why both are touchpoints of this functionality rather than separate
concerns.

The path-existence check is the first thing here that can go stale in a useful
way: move or delete a file and every functionality claiming it fails loudly.
That is the intended behaviour, not a nuisance — an unmapped move is exactly the
kind of lost piece this whole repository exists to prevent.

**Its refusal paths are exercised, not asserted.** `test/refusal.mjs` writes
deliberately broken records and runs the check against them.
