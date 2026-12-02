---
kind: functionality
id: F0006
status: active
name: The unclaimed-code check — what a change touched that nothing claims
coverage:
  state: partial
  date: 2026-08-26
touchpoints:
  - where: lib/unclaimed.mjs
    role: the check itself — the covered-directory set, the claim test, and the two-list rendering. Reports `claimed` and `inReach` separately on every path, so the reason a file sits in one list rather than the other is visible rather than inferred
  - where: bin/unclaimed.mjs
    role: the binary. Takes paths, a `--base` ref, or a list on stdin. Always exits 0
  - where: lib/git.mjs
    role: resolves `--base` to the files a change touched, and reads the stdin list. Shared with the pull-request review so the two cannot disagree about what a change is
  - where: lib/context.mjs
    role: shares the containment rule for whether a touchpoint covers a path — one definition of "this file belongs to that idea"
  - where: lib/store.mjs
    role: supplies the repo root and the loaded records
  - where: package.json
    role: exposes it as the `sjak-unclaimed` bin
---

# The unclaimed-code check — what a change touched that nothing claims

## Why it exists

The edit hook asks *what claims this file?*, once per file, forwards. This asks
*what does nothing claim?*, once per change, backwards. A file a change touched
that no functionality claims means one of two things, and both are worth
catching: the functionality has a record and this piece never got added to it,
or the functionality has no record at all.

## Core mechanics

**It reports and never blocks.** Unclaimed is the ordinary state of a store that
accumulates. A gate here would fire on nearly every change and be switched off
inside a week — law 1's failure from the other side, since enforcement that gets
disabled was never enforcement.

**Its reach grows with coverage.** It speaks only about directories where a
functionality already has a touchpoint. Without that rule it has an inverted
cold-start problem: on a mature repository with coverage at zero it shouts about
every file for months, loudest exactly where it is useless.

**Reach is the file's own directory, and only that** — and since 26 Aug it
**ranks** the answer rather than deciding what is said. The output is
two lists: unclaimed files on ground where a functionality has already been
worked, where the likeliest explanation is that a record is incomplete; and
unclaimed files on ground nobody has worked yet, **named rather than counted**.

An *any-ancestor* widening was written, measured and deleted the same day — see
below.

Deleted files are excluded from the change set. A file that is gone cannot be an
unrecorded touchpoint, and a record still claiming it is caught by the
path-existence rule in the check.

## Impacts

**Measured against a real Java change whose change map had known misses.** The
record was built from the change map alone, so it held the *planned* scope as it
stood before anyone knew what had been missed; the check then ran over the
*actual* file set.

- **No false positives across the planned files.** The check does not cry wolf
  on a change whose map was right.
- **A miss whose real path was known was reported.**
- **The others turned entirely on the reach rule.** Each was caught if it
  happened to sit in a mapped directory and silenced if it sat in a sibling
  package. That is the check catching a miss only when the miss is near where
  somebody already looked, which is backwards from where misses come from.

**The ancestor-reach variant is not a middle setting and was deleted.** Covered
directories are leaves, so ancestor-reach adds nothing — until one root-level
file is claimed, which is nearly always (`pom.xml`, `package.json`), and then
the entire repository is in reach at once. Measured both ways on the same store:
with `pom.xml` claimed it reported every file in the repo; with it removed it
reported none of the misses. A setting whose behaviour is decided by whether the
build manifest happens to be a touchpoint is not a setting.

**Two lists carry every miss, which neither single rule did.** Measured on the
same change at cold start, with one functionality recorded:

- **Reach as a filter, tight:** a short list holding only some of the misses.
  The rest were inside *"N further unclaimed files"* — a count, which is what a
  real miss hides in.
- **Reach as a filter, wide:** every miss, in a list where most lines said
  something the reader already knew. The cost is not ink; it is that a reader
  who learns to skim the list skims it on the change where it mattered.
- **Reach as a ranking:** every miss visible, ordered, and the count that was
  hiding some of them becomes filenames.

The second list is capped at forty and says so when it cuts. A truncated list
that does not announce its truncation reads as the whole answer, which is the
failure `coverage` exists to prevent.
