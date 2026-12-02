---
kind: functionality
id: F0002
status: active
name: Path context — what the store knows about one file
coverage:
  state: partial
  date: 2026-08-26
touchpoints:
  - where: lib/context.mjs
    role: the lookup itself — matches a path against every touchpoint and every rule glob, and returns the claiming functionalities, their sibling touchpoints, and the governing rules. Also renders the result for a person
  - where: lib/glob.mjs
    role: compiles an `applies_to` glob to a regular expression, so a rule can be matched against a path without a language server or a dependency
  - where: bin/context.mjs
    role: the binary a hook calls, since a hook is a shell command and has no other way in
  - where: package.json
    role: exposes it as the `sjak-context` bin
  - where: lib/store.mjs
    role: supplies the loaded records; this functionality never reads the filesystem itself
---

# Path context — what the store knows about one file

## Why it exists

The measured pain this repository was built for is **change maps that miss
pieces**: a change gets solutioned against three of the five places a
functionality actually lives, and the other two surface in review or later.

The reverse lookup is what closes that. Given a file, it answers which
functionalities claim it — and, the half that matters, **where else those
functionalities live**. A person or an agent about to change a file sees the
rest of the idea before deciding scope, instead of discovering it afterwards.

It is also the foundation the rest of v1 stands on. The edit hook is this
question asked on `Write`. The unclaimed-code check is this question asked over
a diff and inverted. The semantic half of `release_overlap` is this question
asked for two branches and intersected. None of them need their own traversal.

## Core mechanics

A path is normalised to the repo-relative, forward-slash form touchpoints are
written in. Then two passes over the loaded store:

- **Functionalities.** A touchpoint covers the path on an exact match, or by
  containment in either direction — a touchpoint naming a directory covers the
  files under it, and asking about a directory finds the touchpoints inside it.
  Touchpoints carrying an `owner` are seams in another repository and never
  match a local path. Every touchpoint of a matching functionality that is *not*
  the one that matched is returned as a **sibling**.
- **Rules.** Each `applies_to` glob is compiled to a regular expression and
  tested against the path. `**/` swallows its separator, so `src/**/*.ts`
  matches `src/a.ts` as well as `src/deep/a.ts`.

**`coverage` rides along on every functionality returned.** A record listing
four touchpoints and never swept must not read as the whole answer, and this is
the moment that distinction has to be visible or it is worthless.

`claimed` is false when nothing claims the path. That is the normal case in a
store that accumulates, so it is reported and never treated as an error — a hook
that failed on an unclaimed file would fire on almost every edit.

Retired records are counted in the rendered output but not shown. They are
history, and a hook firing on every edit cannot afford to print history.

## Impacts

Everything downstream in v1 reads this rather than the store directly, so a
change to how a touchpoint matches a path changes the edit hook, the
unclaimed-code check and `release_overlap` at once. That is intended — one
definition of *this file belongs to that idea*, in one place.

The quality of the answer is exactly the quality of the records. A missing
touchpoint means a missing sibling, which is the same regression this repository
exists to prevent, relocated from an agent's grep to a record's coverage. That
is what `coverage` and the unclaimed-code check are for, and neither of them
turns it into proof.
