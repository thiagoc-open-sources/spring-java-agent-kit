---
kind: decision
id: D0003
status: locked
name: Knowledge belongs to the repository it describes, and lives with it where that is possible
date: 2026-08-25
supersedes: []
---

# Knowledge lives entirely in the repo it describes

Each repository is self-contained. There is no central store. Reading across
several repositories is a fan-out query, never a second copy.

## Why

A repository stays complete and portable: handing it to someone hands them its
knowledge, and there is nothing to clone alongside it or keep in step.

The alternative fails in a way already observed. In the predecessor, one body of
knowledge was kept in two places and expected to be synchronised by a written
rule. The two drifted for a week undetected, ending at 49,965 bytes against
1,016 — one side holding 2% of the other's content and untouched for a fortnight.
The repair was to delete the second copy. One fact, one home.

## Amended 2026-08-25 — what crosses the boundary

A functionality can span repositories. That does not make it homeless: it has
one owning repository, and the touchpoints it has elsewhere are recorded **as
indications at the seam** — an endpoint, a contract, a named external API — never
as mapped points inside another repository's code.

The distinction is deliberate. Recording *"billing-service owns POST
/v1/refunds"* costs one line and stays true. Mapping billing-service's internals
from here means unifying every repository, which is a large piece of work whose
output goes stale the moment the other team ships. The seam is the honest place
to stop.

## What was chosen against

**A central knowledge store** that code repositories point at. Cross-cutting
rules would have one home and cross-repo reporting would be trivial. Rejected
because a repository stops being self-contained, and a central store that drifts
from the code is a stale map one level up.

**Per-repo by default with a small shared store for what genuinely spans.**
Rejected because two homes means deciding, for every record, which one — and
that decision is where the predecessor's contradictions accumulated.

## What would make this wrong

Repositories coupled tightly enough that most rules span them. Then this is
duplication under another name, and the hybrid is the honest answer.

## Amended 2026-08-27 — a project keeps one store, partitioned by repository

**What this bought was one thing: the record changing in the same pull request
as the code.** History, blame, review, and CI checking both halves of a change
together. **That property is only available in a repository you can commit to.**
Across a client project it is not — there is no branch to open, no Action to
install, and often no permission to add a directory at all. Paying for it there
buys a store per repository, scattered through somebody else's code and nothing else.
In practice `--workspace` is mostly run on exactly such projects, where
none of the repositories is one the user can commit
to.

**So a project keeps one store at its root**, `spring-java-agent-kit/knowledge/<repo>/`,
and each member's `spring-java-agent-kit.json` points at its own partition. A repository on
its own is unchanged and is still the default: `spring-java-agent-kit` itself keeps
`knowledge/` inside it, and keeps the same-pull-request property and the CI
Action that depends on it.

**Belonging is what survives, and it is the load-bearing half.** A record still
belongs to exactly one repository. `context_for_path`, the edit hook and the
unclaimed check all read that attribution and none of them ever read the record's
location — which is why the folder could move without touching any of the three.
The **seam** amendment above is untouched for the same reason: it is a statement
about which repository owns a fact, not about which directory holds a file.

**And *one fact, one home* survives intact.** This decision was written against a
predecessor that kept one body of knowledge in two places and expected a written
rule to synchronise them — they drifted to 49,965 bytes against 1,016. A single
partitioned store is not a second copy; it is the same one home, moved.

**What is genuinely given up**, and it is not nothing: a member repository is no
longer self-contained. Handing someone `orders-api` alone now hands them code
without its records. That is a real loss, accepted because in a repository you do
not own the alternative was never on offer.

**Reversible on purpose.** Keeping the partition means the store can move back
into the repositories a directory at a time, mechanically, the day committing
into them becomes possible. Flattening knowledge into one undifferentiated pile
would have been the version that could not be undone — and it is what *a central
knowledge store* above was rightly rejected for. This is not that: that proposal
dissolved which repository a record belonged to, and this one keeps it.

**What would make this wrong in turn:** deployments where every repository is one
you own. There the same-pull-request property is free, and paying for a central
store with a repository's self-containedness would be the bad trade run
backwards.
