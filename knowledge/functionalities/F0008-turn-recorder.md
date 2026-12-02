---
kind: functionality
id: F0008
status: active
name: The turn recorder — when each turn started and ended, and nothing about what it was
coverage:
  state: partial
  date: 2026-08-27
touchpoints:
  - where: bin/hook-record.mjs
    role: "the recorder itself — one JSONL line per hook event, into `.spring-java-agent-kit/telemetry/turns/<session>.jsonl`. Exports `recordLine` and `safeSessionName` as pure functions so the test can assert on them without a clock or a filesystem, and guards its own entry point so importing them does not run the hook"
  - where: lib/hook.mjs
    role: reads the event off stdin under a deadline, shared with both other hooks. Without it the recorder waits on a stdin nobody closes, which is the hang this repository's first hook run found
  - where: lib/store.mjs
    role: "resolves the repository root from the payload's `cwd`, so the log lands in the repo being worked rather than wherever the process started"
  - where: test/record.mjs
    role: "drives the hook the way the harness does — real process, real payload on a real stdin pipe, temporary repository. Asserts the line's exact field set, the silence on stdout, per-session files that append rather than replace, the session id that cannot escape its directory, and the unclosed-stdin deadline"
  - where: package.json
    role: "exposes it as the `sjak-hook-record` bin, which is what a hook command names, and wires `test:record` into `npm test`"
  - where: README.md
    role: lists the recorder and its test in the repository map
---

# The turn recorder — when each turn started and ended, and nothing about what it was

## Why it exists

Two numbers about assistant-assisted work are worth having and neither can be
recovered afterwards: **assistant working time**, the sum of `UserPromptSubmit`
→ `Stop` intervals, and **elapsed span**, first event to last. The developer's
own time sits between the two, and this refuses to guess it. Reporting the two
that are measurable and visibly leaving the third unattributed is what makes the
figures usable rather than flattering.

It ships before any reporting, deliberately. A day that was not logged is not a
day that costs more to recover later — it is a day that cannot be recovered at
all.

## Core mechanics

**It records what happened and when, never what the turn was about.** Five
fields — epoch, ISO timestamp, event name, session id, cwd — and the test
asserts that set exactly, so a field describing the turn cannot be added
quietly. Attribution runs later off the session's commits, which are already
mechanical: a commit names files, and `context_for_path` maps files to
functionalities. A hook labelling its own turn would be a model judgement
wearing a measurement's clothes.

**It never blocks and never speaks.** No `decision`, no stdout at all —
`UserPromptSubmit` stdout is injected into the model's context, so a chatty
recorder taxes every turn of every session. Law 1 cuts the other way here: this
carries no rule, so it owes no refusal. A recorder that cannot write leaves a
gap in the log; a recorder that throws breaks the session. The first is
recoverable, so failure is silent by design.

**One file per session, never one shared file.** Two sessions appending to a
single log race on the append and collide on the rebase; per-session files can
do neither. The session id arrives from the harness and becomes a filename,
which is the one place an unsanitised outside value would matter — it is reduced
to `[A-Za-z0-9_-]`, bounded at 64 characters, and defaults to `unknown`.

**The log is committed, not ignored.** Measurement that stays on one machine
dies with that machine.

## Impacts

Changing the line's field set breaks every reading of the log written before the
change, and the test will refuse it — that assertion is the contract, not a
detail. Changing `lib/hook.mjs`'s deadline changes all three hooks at once.

**Reporting is deliberately unbuilt.** Nothing consumes these files yet.
