---
kind: functionality
id: F0003
status: active
name: Touchpoint proposer — where else a functionality might live
coverage:
  state: partial
  date: 2026-08-26
touchpoints:
  - where: lib/propose.mjs
    symbol: propose
    role: the sweep itself — extracts identifiers from the seed files (Java and Kotlin types, public and protected methods, Kotlin funs, UPPER_CASE constants), takes its edges from lib/java.mjs, searches every tracked file for the identifiers, scores and ranks candidates. Also renders the result
  - where: lib/java.mjs
    role: the only edges the sweep has — Java and Kotlin imports resolved to their files across modules, and @Value / @ConfigurationProperties keys resolved to the application.yml or .properties that defines them. Only runs when a seed is a JVM file
  - where: test/java.mjs
    role: the sweep on a two-module Spring Boot fixture — imports, static and wildcard imports, config keys under relaxed binding, build output and wrappers kept out, public and protected methods seeded while private ones are not, and a JavaScript import producing no edge
  - where: bin/propose.mjs
    role: the binary. Accepts paths or a functionality id, and excludes every already-recorded path so the answer is what is missing
  - where: lib/store.mjs
    role: supplies the repo root, the config and the loaded records; the proposer never resolves those itself
  - where: package.json
    role: exposes it as the `sjak-propose` bin
---

# Touchpoint proposer

## Why it exists

Records only work if they are cheap to write. Left to a person, a functionality
record gets the two or three files that were open at the time, and the pieces
that get missed are the ones that caused the pain in the first place.

The proposer is the affordability half of *records accumulate*. It does not
decide anything — it produces ranked candidates, and a person confirms each one
and gives it a role.

*The rule it used to name was "never map upfront", retired
because what is expensive is a cold map treated as complete, not a cold
map. An opening pass marked `coverage: partial` is a legitimate way to start a
store, and the proposer is what deepens it from there rather than what excuses
never having one.*

## Core mechanics

Two signals, deliberately combined.

**Identifiers.** Every distinctive name a seed file declares — Java and Kotlin
classes, interfaces, enums and records, public and protected methods, Kotlin
`fun`s, and UPPER_CASE constants — is searched for across every tracked file
with `git grep -w`. A private method is not seeded: its name stays inside its
class. A candidate scores
one per distinct identifier it matched. Distinctive means a case boundary, an
underscore or a hyphen; a plain lowercase word must be eight characters before
it earns a search, because `data` matches half a repository.

**Edges.** Java and Kotlin imports, and Spring `@Value` /
`@ConfigurationProperties` keys, are resolved against the tracked file list by
`lib/java.mjs` and weighted at ten, far above any plausible textual score. A
file the seed actually imports outranks any amount of shared vocabulary. Nothing
else makes an edge: a JavaScript import is not resolved.

`git ls-files` supplies the search set, so `.gitignore` is respected for free.
The store directory is always excluded — records name paths, and would otherwise
match everything.

**Why a sweep rather than a language server:** it crosses file types. The pieces
that get missed are the config entry, the generated template, the fixture, the
SQL — none of which a type-aware reference finder sees, and one is not available
in every repository anyway. A precision tier can be added on top, per repo,
later. It is never a dependency.

**It sweeps every repository in a project, since 27 Aug.** `git ls-files` and
`git grep` run once per member and return paths prefixed by it, so a
functionality seeded in one repository can propose candidates in another — which
a per-repository sweep could not do at all, and which is the case a ticket
spanning several codebases is made of. A member whose checkout is broken is skipped
rather than fatal; only a store where every root fails is *not a git repository*.

## Impacts

**Measured against a known answer, 26 August 2026.** Target: a predecessor
repo, 580 searchable files after ignores, against a twelve-touchpoint record
built by hand for its generated hook policy — a functionality with a documented
incident behind it, where a hook template drifted from the manifest schema and
the confirm patterns silently stopped being read.

- **From one seed file: recall 12/12, with 10 in the top 20.** Including the
  template that drifted, at rank 5. It also surfaced a test file the hand-built
  record had missed.
- **From three seed files: recall 10/10, but only 7 in the top 20.** More seeds
  widen the vocabulary and flatten the ranking. **The sweep is sharpest from few
  seeds**, which is worth knowing before reading a long candidate list as though
  its order meant less than it does.

Two failures found by that run and fixed in it: seeding from declarations alone
found four identifiers and missed every consumer of the seed, and discarding
import edges buried a directly-imported file past rank 200 as soon as more seeds
were added.

That run predates the proposer becoming Java-only: the patterns it measured
included ones since removed, and it has not been repeated on a Spring Boot
repository.

**Generated and installed copies rank high** — `generated/`,
`.claude/hooks/` — because they genuinely contain the vocabulary. They are build
outputs, not touchpoints, and belong in a repo's `ignore` list rather than in a
record.
