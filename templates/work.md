---
kind: work
id: PROJ-0000
status: open              # open | done — `done` moves the file to work/archive/
stage: solutioning        # solutioning | analysis | change-map | implementation | testing | release
stages_done: []           # stages already finished, in STAGES order — [solutioning] once stage moves to analysis, and so on
name: <the ticket, as a person would say it>
updated: 2026-01-01
repos: [repo-a, repo-b]   # must be repositories the workspace lists
touches: []               # ["repo-a#F0003"] — a functionality, named across repos
# branch: PROJ-0000        # defaults to the id from the implementation stage on
# verdict: pending        # pass | fail | partial | skipped | pending — required from the testing stage on
---

<!--
HOW THIS RECORD IS WORKED — delete this block as you fill the sections.

A stage owns one section. `stage:` may only name a stage whose section, and
every section above it, is written. That is the whole gate: there is no
procedure to load and nothing to route. The steps under each heading below are
what to do; replace them with what you did.

**Moving `stage:` forward means updating `stages_done` in the same edit.**
`stages_done` must always list exactly the stages before the current one, in
order — moving `stage: change-map` to `implementation` also means appending
`change-map` to `stages_done`. That is what lets a session picking this ticket
up mid-way read straight off the frontmatter what is already behind it,
instead of re-parsing every section.

Every section's guidance is a comment like this one, and the check reads a
section with nothing but comments in it as unwritten. So a copy of this
template fails until the sections are actually filled — which is the point.
Delete each block as you replace it.

FIVE RULES THAT HOLD IN EVERY SECTION. They are the difference between a record
that stays true and one that reads well and misleads.

1. An uncited inference is an open question, never a fact. If a claim is not
   backed by something read in the code or confirmed by the developer, it goes in
   `### Open` as a question — it does not go in the prose as a statement.
2. Nothing is silently added or dropped. Anything discovered that is not in the
   agreed scope is raised with the developer. Both silences are failures: quietly widening
   the work, and quietly abandoning part of it.
3. An answer is written into this record the moment it is confirmed, and the
   question it settles is struck from `### Open` in the same edit. Never batched
   to the end of a session — a session does not always get an end.
4. Never guess a baseline. When a branch, a commit or a reference cannot be
   resolved, say which one and why, and stop. A fact assumed here is a whole
   analysis pinned to the wrong code.
5. Cite by symbol and file, not by line number. Line numbers go stale the moment
   a branch moves and they go stale invisibly — a citation that has drifted
   still points at plausible code.
-->

# <the ticket, named>

## Handoff

<!--
What a session holding none of this conversation needs in order to continue.
Four things and nothing else: what is being worked, what is settled, the one
open question, and how the developer asked to be worked with on this. Rewritten whenever
the ticket materially moves — never at the end of a session, because a session
does not always get one.
-->

## Solutioning

<!--
The problem, before any code has been read.

Steps:
1. Read nothing but this record and the store. No code, no grep, no file
   opening. Navigation spent on a misread problem is spent twice.
2. Ask about the problem, the people it is for, the constraints and what would
   count as solved. One question at a time.
3. Say plainly if the work turns out to need no code change. Docs-only or
   analysis-only is a real answer, and the failure it prevents is an empty
   change map that something downstream then tries to implement.
4. **The align gate.** Restate the problem in one paragraph, in the developer's words, and
   ask whether that is right. Nothing below this section starts until they say
   yes. This is the one paragraph that stops them reading a finished plan for a
   problem they did not have.

What belongs here: the problem, who has it, what is out of scope, and their yes.
What does not: any approach, any file, any option. Choosing comes next.
-->

## Analysis

<!--
What the change turns on. Agent-led — no questions here, they are collected
and asked at the end.

Steps:
1. Ask the store first. `context_for_path` on the files you already know about,
   and `touchpoints_propose` to grow outward from them. **Do not re-derive what
   a record already traced** — that is navigation spent twice.
2. **Where the store is thin, search the code freely.** Its reach is
   progressive, most ground is not claimed yet, and a rule that kept you inside
   a sparse store would make you ignorant rather than efficient. The constraint
   is never to search the same ground twice — it was never to avoid searching.
3. **What that search establishes becomes a record**, in the same session. That
   is the only way the store's reach grows, and a functionality record on ground
   nothing claimed is worth more than the ticket you found it on. `unclaimed`
   names that ground when a change has touched it.
4. Tag every file the change would touch: `reuse`, `modify` or `create`.
   Default to reuse.
5. **A `reuse` or `modify` tag carries its evidence.** Read the callers of the
   symbol you mean to extend, here, while nobody is waiting. Extending the wrong
   symbol builds a second path beside one that already ships. If the callers are
   somewhere you cannot reach, that is an open question — never a quiet tag.
6. Rank every claim. Read in the code, or confirmed by the developer, and it is a fact —
   say where it came from. Anything else is an open question.
7. Where the reading genuinely finds more than one reasonable approach, put both
   with their costs. Where it does not, do not manufacture options.
8. Write the open questions with the sentence you will actually ask the developer. Write
   it now, while the evidence is fresh and nobody is waiting — not later under
   the pressure of a live conversation.
9. Present it, then walk the open questions one at a time. When they answer one,
   write the answer into this record and strike the question in the same edit.

Carry the unresolved questions under a `### Open` heading in this section, one
line each, struck as each is answered — that list going empty is what finishes
the stage.
-->

## Change map

<!--
Which repositories, which files, in what order, and what gates what.

Steps:
1. Start from the analysis's citations and tags. Do not re-derive what is
   already traced.
2. **The sweep only this stage can do** — shared configuration, adjacent tests,
   coupled modules, and consumers the analysis did not cover. Anything it finds
   is put to the developer: *"X also calls this — in scope?"* It is never added silently
   and never dropped silently.
3. **Prefer extending what already exists, and decide it here.** A step names
   the existing target it extends before it names a new file, and every new file
   carries one line saying why reuse failed. **This is where that choice is
   actually made** — by the time implementation reads the plan, `create` has
   already been decided, and a law applied there arrives too late to change
   anything. Do not add a helper beside an equivalent that already ships, and do
   not plan the same logic in two places in one map.
4. Write the ordered steps: repository, file, what changes, what it depends on.
5. Name the tests. A step that changes behaviour and names no test is a step
   that cannot be verified.
6. State what is deliberately out of scope, so implementation has a boundary it
   can read.
7. Group the steps into the fewest tasks that each leave the codebase working.
   Split where stopping early would break the build or leave a type changed at
   only some of its call sites; merge where a change and its own tests belong
   together. Size is decided here, once, not at implementation time.
8. If this maps zero code changes, stop and say so rather than confirming an
   empty map.
-->

## Implementation

<!--
What was actually done. Written as it happens, not afterwards.

Steps:
1. Resolve the branch from what is recorded. If nothing records it, say so and
   stop — do not adopt whatever is checked out.
2. Refuse to start on a dirty worktree.
3. Before each step, confirm the files it names still exist and still look like
   the plan. **If they have moved or been refactored, stop and say so** — a plan
   written against code that has since changed is the failure that hides best.
4. Follow the change map and nothing else. Work found mid-flight is raised, not
   absorbed.
5. Hold the reuse decisions the change map made. Extend the symbol it named;
   match the surrounding style; comment only what is not obvious from the code.
   **Reaching for a new file the map did not plan is a scope question**, not a
   judgement call — raise it.
6. **A step that changes behaviour ships its test in the same step.** Not in a
   later pass and not in a separate task: a test written after the fact is
   written against what the code does rather than what it should do, and one
   deferred to its own task is the task that gets dropped.
   - Follow the test style already in that repository rather than introducing a
     second one.
   - **Where the area has no test harness at all, say so and stop to ask.** That
     is a finding worth a record, not a reason to skip quietly — and a change
     that ships untested cannot honestly report `pass`.
7. Mark every step `pending`, `done`, `skipped` or `blocked` as you go. A step
   nobody marked is a step nobody can resume.
8. Commit only if asked. Pushing is never done here.
-->

## Testing

<!--
What was run, and what it said.

Steps:
1. Run the commands the change map named. Do not invent new ones, and do not
   quietly skip the ones it did name.
2. Record the verdict in the frontmatter: `pass`, `fail`, `partial`, `skipped`
   or `pending`. `skipped` carries the reason, in the section. **`pending` and
   `pass` must never look alike** — that is the whole point of the field.
3. On failure, report it and stop. Never retry in a loop, and never describe a
   ticket as done over a failing check.
4. Note what was not covered. A green run over half the change is a `partial`.
-->

## Release

<!--
How this reaches production, and what it collides with.

Steps:
1. State the order things must ship in and what breaks if they ship apart —
   a shared library before its consumers, a migration before the code that
   reads it.
2. Name every environment or manifest that carries a value this change
   introduces. One that is missed fails in exactly one environment, later.
3. Check what else is in flight against the same files. Two branches touching
   one repository is the case worth knowing about before merge, not after.
4. Say what has to be true afterwards for this to be believed shipped.
-->
