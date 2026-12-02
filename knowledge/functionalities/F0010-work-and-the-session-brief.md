---
kind: functionality
id: F0010
status: active
name: Work, and the session brief — what is open in this project and where it stands
coverage:
  state: partial
  date: 2026-08-27
touchpoints:
  - where: lib/workspace.mjs
    role: "the project — finds `spring-java-agent-kit.workspace.json` by walking up, reads its members, and loads every work record, live and archived separately. Returns `null` outside a workspace, which is an ordinary answer rather than an error"
  - where: lib/work.mjs
    role: "the kind — the stage ladder, the structural rules the check refuses on, the git cross-examination it only reports, and the brief. `parseRef` is the one definition of `<repo>#<id>`, which is the only unambiguous way to name a functionality across repositories"
  - where: bin/work.mjs
    role: "the binary — the brief with no arguments, one ticket's handoff with an id, `--json` for a machine"
  - where: bin/hook-session.mjs
    role: "the `SessionStart` hook. Silent outside a workspace and silent with nothing open, because a brief that says *nothing* in every unrelated repository teaches the reader to skip the channel"
  - where: bin/check.mjs
    role: validates the project's tickets alongside the repository's records, and prints the contradictions without failing on them
  - where: templates/work.md
    role: the shape a ticket must satisfy, including the four things a handoff carries and no more
  - where: test/work.mjs
    role: "the refusals, the contradictions and the brief — against real git repositories, because a claim about branches cannot be tested against a fake"
  - where: package.json
    role: "exposes `sjak-work` and `sjak-hook-session`, and wires `test:work` into `npm test`"
---

# Work, and the session brief — what is open in this project and where it stands

## Why it exists

A repository holds several tickets at once and each is at a different point —
analysis, change map, implementation, testing. A session that does not know
which exist cannot pick one up, and a session that has to be told every time
pays for it in the same conversation twice.

**The predecessor had this and it was not the part that failed.**
It kept `work/<ID>/` with an index and a stage column, under
the rule *stage is derived from the work's own artifacts, never declared.* It
died of forty unenforced hard rules, of context bloat, and of artifacts it could
not parse back. The tracking was the good part, and it is carried over.

## Core mechanics

**The brief is one line per open ticket, at `SessionStart` only.** Id, stage,
name, repositories — what a choice needs and nothing more. The handoff stays on
disk until a ticket is actually picked up. The predecessor injected rule bodies
in full on every turn, and the review of that is one of the documents this
project started from; the same text on every turn would be that failure
returning.

**Furthest along comes first.** A ticket at `testing` is closest to done, so it
is what a session is most likely to be picking up.

**The stage is declared and then contradicted where it can be.** Full derivation
is the better principle and the predecessor only half-achieved it — its stage
came from files it had written itself, which is a system agreeing with its own
paperwork. Here the frontmatter makes the claim and the check disproves what it
can reach: a ticket at `implementation` or later with no branch matching its id
in any repository it names is contradicted. **Reported, never blocking** — the
line D0005 draws in CI, drawn again here. A record that does not parse is
corruption; a stage ahead of its branch is evidence, and evidence that stops a
session is evidence that gets switched off.

**A repository that cannot be asked is not evidence of anything.** If git is
unavailable or the directory is not a repository, the check says nothing rather
than inventing a problem.

**`done` moves the file.** The brief reads the directory, not the field, so a
record claiming `done` while still in `work/` would make the brief lie — and
that mismatch is one of the things the check refuses on.

**The brief speaks on an empty project, since 27 Aug.** It used to return null
with no ticket open, which is the state every project is in on the day it is
deployed — so the first session of a deployment learned nothing about the store,
the tools or the repositories, and read from the outside as a deployment that had
not worked. What it says then is the one small fixed fact a session cannot
derive: which project this is, what it is built from, and that there is a store
to ask. The member list is capped at eight — on a large project the count
is the fact, and the workspace file is one read away.

## Impacts

The check now fails on a broken ticket as well as a broken record, so a
malformed work file blocks every session in the project until it is fixed. That
is deliberate and it is the same argument as R0001: the brief is read by every
session, so a ticket that does not parse breaks all of them.

`touches` is validated for shape here and for existence in `danglingTouches`,
which loads each named repository's store — the expensive call in this
functionality, and the reason the brief does not make it.
