---
kind: functionality
id: F0009
status: active
name: The pull-request review — the check in CI, and the coverage feedback beside it
coverage:
  state: partial
  date: 2026-08-27
touchpoints:
  - where: .github/workflows/spring-java-agent-kit.yml
    role: "the caller — checkout at full depth so the base ref exists, `npm run check` as the one failing step, `npm test`, then the review posted as a single comment edited in place on each push. No decision of its own: every answer comes from a binary that runs the same way on a laptop"
  - where: lib/review.mjs
    role: "the two catches over one diff — the unclaimed check imported whole, and `partiallyTouched`, which exists only here because it needs a change rather than a file. Also the Markdown body, including the seam rule and the empty state"
  - where: bin/review.mjs
    role: "the binary. `--base <ref>`, explicit paths, or a list on stdin; `--json` for a machine. Always exits 0. One renderer for both consumers — the comment and the terminal"
  - where: lib/git.mjs
    role: "the one place this repository asks git a question — `base...HEAD` with deletions excluded, shared with the unclaimed binary so the two cannot disagree about what a change touched"
  - where: lib/context.mjs
    role: "supplies `covers`, the containment rule for whether a touchpoint is reached by a path, and `gist`, the cut to a role's opening clause. Both were made exports for this; the definitions did not change"
  - where: lib/unclaimed.mjs
    role: the first of the two catches, used unmodified. The review adds the second and the rendering, never a second opinion about what is claimed
  - where: test/review.mjs
    role: "sixteen assertions against a hand-built store — the fully-touched case that must stay quiet, the partly-touched case, the seam that never flags on its own, the shared file that counts in neither direction, the retired record, the role cut, and the empty state that still renders"
  - where: package.json
    role: "exposes it as the `sjak-review` bin and wires `test:review` into `npm test`"
  - where: README.md
    role: the workflow another repository copies, and the statement of what fails the build and what does not
---

# The pull-request review — the check in CI, and the coverage feedback beside it

## Why it exists

A local hook runs on one machine and can be skipped. It says nothing about a
commit pushed from another laptop, from a cloud session, or by an agent
configured without it. CI is the only place the check covers everything, and it
runs **the same binary** — nothing GitHub-specific in the logic, so there is no
second implementation to drift from the first.

The second half is what a pull request makes possible and nothing else does: a
diff is a change rather than a file, and two questions can only be asked of a
change. Which files did it touch that nothing claims, and **which
functionalities did it reach through some of their places but not others.** The
second is the sibling catch from the edit hook, moved to where review actually
happens — the hook speaks to the agent mid-write, this speaks to the reviewer
once the change is whole.

## Core mechanics

**One hard gate, one report.** `npm run check` fails the build, on R0001 alone —
a record that does not parse, does not validate, or claims a path that is not
there. Everything about coverage is reported and never blocks. See D0005.

**A shared file counts in neither direction.** A file more than two
functionalities claim is infrastructure — a manifest, a router, an index — so
touching it is not evidence the change is about that idea, and leaving it alone
is not evidence something was forgotten. Both halves follow from the same fact,
and the threshold is the edit hook's. *Its absence is what the first real run
showed: nine functionalities flagged on one change, eight of them reached
through nothing but `package.json`, and the one real entry buried underneath.*

**A seam never puts a functionality on the list, and is always shown once it is
there.** A touchpoint with an `owner` lives in another repository, so this diff
cannot touch it however complete the change is; counting it as a miss would put
every cross-repo functionality on the list on every pull request forever. That
is the reach rule's reasoning again — a catch that is loud where it cannot be
acted on stops being read where it can. Once a local miss has earned the entry,
the seam is named beside it.

**One comment per pull request, edited in place.** A new comment on every push
buries the diff under the tool's own history. The body is found again by a
leading `<!-- spring-java-agent-kit -->` marker and patched; it is also written to the job
summary, which needs no token and survives a comment that could not post.

**It says so when it has nothing to say.** A comment that disappears on a clean
change is indistinguishable from one that failed to post, and a reviewer cannot
tell those apart — which would make every silence unreadable.

**Retired records are excluded from both catches**, as everywhere else.

## Impacts

`lib/git.mjs` is now shared with the unclaimed binary: changing the diff
arguments there changes both tools at once, which is the point of it existing.
`covers` and `gist` became exports of `lib/context.mjs` — a change to either now
moves the edit hook, the unclaimed check and this together.

**Exercised end to end, 27 Aug 2026.** A throwaway pull request (closed
unmerged) with one unclaimed file and one deliberately one-sided change: CI ran
green, the comment posted as `github-actions[bot]` with a body identical to the
local run, and a second push **patched the same comment id** rather than adding
a second. The token permission, the marker lookup and the `gh api` patch are
known rather than asserted.

*What that run also showed: the workflow's `GITHUB_TOKEN` can write a comment
but cannot delete a branch — `DELETE /git/refs` answers 403. Branch cleanup is
git's job, not this workflow's.*
