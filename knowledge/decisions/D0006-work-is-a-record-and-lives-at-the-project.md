---
kind: decision
id: D0006
status: locked
name: Work is a record kind, it lives at the project, and it leaves when it is done
date: 2026-08-27
supersedes: []
---

# Work is a record kind, it lives at the project, and it leaves when it is done

## The decision

A ticket is a `work` record: the same frontmatter-and-body format as the other
three kinds, validated by the same check. It lives in the **workspace** —
`work/<ID>.md` beside the repositories, not inside any one of them — and moves
to `work/archive/` when its status becomes `done`.

## Why it is a record at all

This reverses a call taken 25 Aug: *a release deliberately gets no record kind —
it is a transient set of branches, an input to a query, not knowledge about the
codebase.* Work is transient in that same sense, and the reversal needs its
reason stated.

**A release is read once; a ticket is written to across weeks.** That is the
whole difference. A thing that accumulates state over time needs somewhere for
that state to live, and the handoff — what a session holding none of the
conversation needs in order to continue — is exactly such a state. A release
has no equivalent.

**And a work record can name functionalities.** `touches: ["repo-a#F0003"]`
makes the change map and the functionality map hold each other up: the check
reports a ticket that names a functionality its repository does not have. The
predecessor's work items could not do this, because it had no functionality map
to point at.

The transience objection is real and is answered by the archive, not by refusal:
`done` moves the file, so the live set stays the size of a brief.

## Why the project rather than the repository

D0003 puts knowledge in the repository it describes, so the record changes in
the same pull request as the code. **A ticket has no such repository.**
A ticket's change map can name several codebases in its header and its task plan lists
codebases per task; filing it under one of them would be a choice with no reason
behind it, and a copy in each would be several records that drift.

So the split is by nature, not by convenience: `functionality`, `decision` and
`rule` are per repository, `work` is per project. The workspace file names the
members, which is what lets a work record be contradicted when it claims a
repository the project does not have.

## What it rules out

The store at the wrapper. Nothing about a functionality moves up to the project
— that would put the record in a different repository from the code it describes
and break D0003 by the back door. Cross-repository *query* is
served by the project store (D0003).
