---
kind: functionality
id: F0005
status: active
name: The check hook — the store cannot be left broken
coverage:
  state: partial
  date: 2026-08-27
touchpoints:
  - where: bin/hook-check.mjs
    role: "the hook itself — on `Stop`, runs the check over the store and answers `decision: block` with every problem named. Honours `stop_hook_active`, so it forces one correction and never loops a session. Since 27 Aug it first asks where it is standing: at a project root it checks the project, and only below one does it fall back to a single repository"
  - where: lib/project.mjs
    role: what it checks when the session is standing at a project root — every adopted member at once. A session on a client project is opened at the project, so before this the walk up from the cwd passed the whole thing by and the hook guarded nothing exactly where it mattered most"
  - where: lib/hook.mjs
    role: reads the event off stdin under a deadline, shared with the edit hook. A hook that waits on a stdin nobody closes stalls the session it was meant to serve
  - where: lib/validate.mjs
    role: supplies the problems; this functionality decides only when a refusal is owed and how it is worded, never what a valid record is
  - where: test/refusal.mjs
    role: drives the hook the way the harness does — event on stdin, stdin closed — and asserts that it blocks, names R0001, carries the problems, blocks only once, and stays silent on a sound store. Since 27 Aug it also builds a whole project with one broken record in one member and asserts the block arrives from the project root, naming the member
  - where: package.json
    role: exposes it as the `sjak-hook-check` bin, which is what a hook command names
  - where: knowledge/rules/R0001-records-pass-the-check.md
    role: the rule this is the mechanism for — the two are meaningless apart
---

# The check hook — the store cannot be left broken

## Why it exists

R0001 says a record that does not pass the check does not land. Law 1 says a
rule that calls itself hard must have a mechanism that can refuse. Until this,
R0001 had `npm run check` and the hope that somebody would run it — which is
law 1's own definition of documentation wearing a rule's clothes.

## Core mechanics

**It blocks, and the edit hook does not.** That difference is the whole design.
The edit hook carries *knowledge*, which is advisory by nature, and a block an
agent learns to retry through would be advisory dressed as enforcement — the
failure this repository was built to replace. This hook carries a *rule*, so it
owes a refusal.

**`Stop` is where the refusal is honest.** Nothing is taken away mid-write; the
agent is simply told it is not finished. A `PreToolUse` refusal on writes to the
store would be worse on both counts — it cannot validate a record that has not
been written yet, and it would refuse the very edits that fix a broken one.

**It blocks at most once per turn.** The harness sets `stop_hook_active` once it
has already continued a turn because of a stop hook. One forced correction is
the mechanism; blocking again on that pass loops the session against a failure
it may not be able to fix, and a loop is a broken session.

**It blocks on a broken store whether or not this turn broke it.** There is no
state here to say whose fault it was, and a store that does not parse breaks
every tool that reads it. The refusal names each problem — up to twenty, then a
count — so the fix is the obvious next move rather than a search.

## Impacts

**Its refusal is exercised, not asserted — 26 Aug 2026.** `npm test` builds a
store of deliberately broken records in a temporary directory and asserts that
each of sixteen defects is both caught and *named*: missing frontmatter, YAML
that does not parse, empty frontmatter, a missing required field, an unknown
status, a malformed date, a malformed id, a kind in the wrong directory, a
duplicate id, a rule governing nothing, `swept` with no commit, a touchpoint
whose file is gone, a touchpoint with no role, an unknown touchpoint field, a
file claimed twice, and a functionality touching nothing. It also asserts the
sound record is left alone, that `bin/check.mjs` exits 1, and that the hook
blocks, names R0001, and blocks only once. It never touches `knowledge/`: a test
that can damage the thing it tests is not a test.

**The first thing that test found was a defect in the hooks themselves.** Both
read their event off stdin with no deadline, so a stdin nobody closed hung the
process indefinitely — a hook that stalls the session it was meant to serve,
silently, with nothing printed to explain it. `lib/hook.mjs` now bounds the read
three ways and returns nothing on each, and the hang is asserted against so it
cannot come back. That defect was invisible to every hand run, because a hand
run always closes stdin.
