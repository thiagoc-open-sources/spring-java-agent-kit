# spring-java-agent-kit

The product knowledge a Java Spring Boot codebase carries: what was decided, and
what the code must do. Committed to the repo it describes, readable without any tooling, and
enforced by mechanisms rather than by instructions.

Built for Claude Code, for Java Spring Boot projects built with Maven or Gradle.
Nothing here is a prompt asking an agent to be careful.

---

## The two laws

These are first because they are the two failures this replaces.

**1. A rule that calls itself hard must have a mechanism that can refuse.**
Otherwise it is documentation, and it must say so. A predecessor to this project
accumulated roughly forty statements labelled *hard rule*, *mandatory* and
*always a hard line*, behind two hooks that could actually stop anything. The
gap between those numbers is the whole reason this exists. Advisory text is
welcome here — it just may not dress as enforcement.

**2. Never write an artifact in a format you must then parse with a regex your
own templates can defeat.** The same predecessor could not reliably read the
documents it had just written: strikethrough, bold table cells and
non-canonical headings each defeated a reader. Hence the format below.

---

## The format

One file per record. **Frontmatter is the data. The body is the reasoning.**

The machine reads frontmatter through a YAML parser and never touches the prose.
A person reads the prose and never has to parse anything. Neither side can break
the other, and no amount of formatting in the body can confuse a reader.

Three kinds of record.

### `decision` — what was chosen

```yaml
---
kind: decision
id: D0001
status: locked        # open | locked | superseded
name: Frontmatter is the data; the body is the reasoning
date: 2026-08-25
supersedes: []
---
```

The body carries the reasoning. That is the point of keeping it: a decision
recorded without why it was made cannot be revisited honestly, only re-argued
from scratch.

### `functionality` — what the application does, and why

```yaml
---
kind: functionality
id: F0001
status: active        # active | retired
name: Record validation
coverage:
  state: partial      # partial | swept
  date: 2026-08-26
  # commit: <sha>     # required when swept
touchpoints:
  - where: bin/check.mjs
    role: the whole check
  - where: "POST /v1/refunds"
    owner: billing-service
    role: performs the refund; owned elsewhere
---
```

The unit that matters. An application is functionalities and the product
concepts behind them, and a functionality's pieces are scattered across files,
modules and sometimes other repositories. No tool can derive which scattered
pieces belong to one idea — that is a judgement, which is why this is recorded
rather than generated.

**Every functionality carries `coverage`.** `partial` means touchpoints were
added as they were encountered and nobody went looking for the rest. `swept`
means every candidate was reviewed at a named commit. It is deliberately stored
rather than computed — no tool can tell a swept record from a lucky one — and it
is what stops a four-touchpoint record reading as the whole answer. It is
returned on every read.

**Every touchpoint carries a `role`.** A touchpoint without one is a file list,
which is what grep already gives you. The role is what makes the record worth
more than a search.

**A touchpoint with an `owner` is a seam** — an endpoint or an external API held
in another repository. It is recorded as an indication and never resolved
against this filesystem, because this repository does not hold that code. A
touchpoint *without* an owner must name a path that exists, and the check
enforces it: move a file and every functionality claiming it fails loudly.

The body carries why it exists, its core mechanics and its impacts — so a
decision can come from facts already confirmed rather than relearned every
session.

**Records accumulate, and a store may be started rather than grown from zero.**
A functionality gets a record the first time it is worked on, and every piece
that gets missed and caught in review becomes a permanent touchpoint — that is
how the map deepens, and most of it is built by the failures it exists to
prevent.

*Earlier this said the codebase is **never** mapped upfront. That went further
than the reasoning behind it and further than anyone had agreed: what is
expensive is a cold map treated as **complete**, not a cold map. A store that is
empty on day one answers nothing on day one, and the first weeks of work pay for
a bootstrap they do not benefit from. An opening pass that lays down the
functionalities a codebase obviously has, marked `coverage: partial`, is a
legitimate way to start — and `partial` is exactly the field that keeps it
honest, since it says outright that nobody swept for the rest. Progressive reach
carries on from there.*

### `rule` — what the code must do

```yaml
---
kind: rule
id: R0001
status: active        # active | retired
name: A record that does not pass the check does not land
applies_to:
  - "src/main/java/com/acme/api/**/*.java"
---
```

`applies_to` is what makes the gate mechanical. An edit to a matching path
surfaces the rules governing it — no parsing, only the path. It is the difference between a rule that is enforced and a rule that is
merely written down.

The body carries the rule in prose, for a person.

---

## Installing it

**There is nothing to start.** No daemon, no session, no boot. Every piece is a
process that runs, answers and exits — the hooks are commands the harness
invokes, the MCP server is spawned per session by Claude Code, and nothing holds
a parsed copy of the store between calls. "Running" it means the store exists and
the wiring is in place.

**Once per machine.** The 92 packages live here and nowhere else — nothing an
adopting repository carries is code.

```bash
git clone https://github.com/OWNER/spring-java-agent-kit.git
cd spring-java-agent-kit
npm install
npm install -g .        # the twelve sjak-* bins onto PATH; `npm link` does the same job
```

**Once per project.** A project is a folder holding the repositories it is built
from. Work lives here — a ticket spans repositories by nature, so it has no one
repository to live in (D0006).

```bash
cd acme/
sjak-init --workspace                    # every repository it finds
sjak-init --workspace --repos orders-api,shared-lib   # or only these
```

One command is the whole deployment: it finds the git repositories beside it,
writes `spring-java-agent-kit.workspace.json` naming them, creates the project's store, and
then gives each adopted repository its partition of that store, its hooks and the
MCP server. Everything it writes is printed.

```bash
sjak-check                # here, at the project root: "0 records ok across 2 of 5 repositories"
```

**The workspace file names the project; `--repos` names what gets adopted.** A
project of many repositories where a month of tickets touches a few should
not wire six hooks apiece into the rest. The workspace still lists all
of them — that is what the project *is*, and it is what makes a ticket naming
a repository outside the list a contradiction the check can catch.

`--dry-run` shows all of that without touching anything. `--project-only` stops
at the workspace when the discovered list is not the list you want, and
`sjak-init` inside a single repository adopts just that one — which is
also how a repository picks up a hook added later.

`init` is additive and idempotent: it never removes a key from
`.claude/settings.json`, never replaces a value already there, and adding a hook
later is another run.

**Where the store goes, and it depends on whether you can commit to the code**
(D0003, amended 27 Aug 2026). A repository on its own keeps `knowledge/` inside
it, so the record changes in the same pull request as the code. **A project keeps
one store at its root, partitioned by repository**, because that property is only
available in a repository you can commit to and a client's is not. A record still
belongs to exactly one repository either way — that is what the tools read, and
it is what lets the store move back into the repositories, a directory at a time,
the day it can. Pieces that cross between repositories are recorded as seams with
an `owner`. `spring-java-agent-kit.json`'s `store` key is what selects, and `init` writes
it. **A store's root still has to be a git repository**: the proposer enumerates
tracked files with `git ls-files` and searches with `git grep`.

The layout that produces:

```
acme/
  spring-java-agent-kit.workspace.json   the project, and the repositories it is built from
  spring-java-agent-kit/
    knowledge/orders-api/                functionalities, decisions, rules — one partition per repo
    knowledge/shared-lib/
    work/PROJ-101.md                     one ticket: stage, the repos it touches, its handoff
    work/archive/                        the same records, once done
  orders-api/spring-java-agent-kit.json  { "store": "../spring-java-agent-kit/knowledge/orders-api" }
  shared-lib/spring-java-agent-kit.json
```

A repository adopted on its own is the simpler shape, and unchanged:

```
orders-api/
  knowledge/decisions/  knowledge/rules/  knowledge/functionalities/
```

**What `init` writes** — the four hooks into that repository's
`.claude/settings.json`, and the MCP server into `.mcp.json` at its root, each
documented in its own section below. Nothing stops you writing them by hand.

**The bins are called directly, never through `npx`.** `npx` boots npm on every
launch; at session start that happened three times at once, and on a busy machine
the server sometimes missed Claude Code's connection timeout and stayed failed for
the whole session.

`.claude/settings.json`:

```json
{
  "hooks": {
    "PostToolUse":      [ { "matcher": "Write|Edit|NotebookEdit",
                            "hooks": [ { "type": "command", "command": "sjak-hook-edit" } ] } ],
    "Stop":             [ { "hooks": [ { "type": "command", "command": "sjak-hook-check" },
                                       { "type": "command", "command": "sjak-hook-record" } ] } ],
    "SessionStart":     [ { "hooks": [ { "type": "command", "command": "sjak-hook-session" },
                                       { "type": "command", "command": "sjak-hook-record" } ] } ],
    "UserPromptSubmit": [ { "hooks": [ { "type": "command", "command": "sjak-hook-record" } ] } ]
  }
}
```

`.mcp.json` — on macOS and Linux:

```json
{ "mcpServers": { "spring-java-agent-kit": { "command": "sjak-mcp", "args": [] } } }
```

On Windows, where npm installs the bin as a `.cmd` shim that a stdio server
cannot be spawned from without a shell:

```json
{ "mcpServers": { "spring-java-agent-kit": { "command": "cmd", "args": ["/c", "sjak-mcp"] } } }
```

Opening Claude Code in that repository is the whole of starting it. The edit hook
speaks on the first write to a claimed file; the check hook refuses at `Stop` if
a record is broken; the recorder appends from the first event.

**To see it answer before any of that**, from inside the repo:

```bash
sjak-context path/to/a/file.java     # what claims this file, and where else it lives
sjak-propose F0001                   # where else this functionality might live
sjak-unclaimed --base origin/main    # what this change touched that nothing claims
sjak-work                            # the open tickets in this project
sjak-work PROJ-101                   # one ticket's handoff
```

**A repository that has not adopted this is left alone.** No store at all is not
a broken store: the check says so and exits 0, and the `Stop` hook stays silent
rather than blocking a repository that never asked for any of it.

## Layout

```
knowledge/decisions/        one file per decision
knowledge/functionalities/  one file per functionality
knowledge/rules/            one file per rule
templates/                  copy these — decision, functionality, rule, work
lib/store.mjs               reads the store; the only place frontmatter is parsed
lib/validate.mjs            what a valid record is
lib/context.mjs             the reverse lookup, from a path to what claims it
lib/propose.mjs             the seeded sweep: where else might this live?
lib/glob.mjs                applies_to globs, compiled
bin/check.mjs               validates every record; exits non-zero on a bad one
bin/context.mjs             what the store knows about one path
bin/propose.mjs             candidate touchpoints for a functionality
bin/hook-edit.mjs           the edit hook: context on the file just written
bin/hook-check.mjs          the check hook: the store cannot be left broken
bin/unclaimed.mjs           what a change touched that no functionality claims
bin/mcp.mjs                 the MCP server: how an agent reaches all of it
bin/hook-record.mjs         the turn recorder: when each turn started and ended
bin/review.mjs              the pull-request review: unclaimed, and partly touched
bin/init.mjs                adopting a repository, and making a folder a project
bin/work.mjs                the open tickets, and one ticket's handoff
bin/hook-session.mjs        the session brief: open tickets, and the working contract
lib/write.mjs               validated write — nothing lands that cannot be read back
lib/unclaimed.mjs           the check, and the reach rule that bounds it
lib/hook.mjs                reads a hook event off stdin, under a deadline
lib/review.mjs              the two catches a diff makes possible, as a comment
lib/git.mjs                 the one place this repository asks git a question
lib/workspace.mjs           the project, its member repositories, and its work
lib/work.mjs                the work kind: stages, the cross-examination, the brief
.github/workflows/          the check in CI, and the comment on every pull request
test/refusal.mjs            the check's refusal path, exercised
test/record.mjs             the recorder: its line, its silence, its deadline
test/review.mjs             the review: what it flags, and what it stays quiet about
test/work.mjs               work: what the check refuses, what it only notes
```

**In a project, every path is project-relative.** `context_for_path`,
`unclaimed` and `touchpoints_propose` take `orders-api/src/X.java`, and the
repository is derived from the path rather than named in an argument — the tools
are the same six at either scale. `record_read` reads across every member, each
record carrying the repository it came from; `record_write` names the repository
the record belongs to, because a record has one home and reading is the only
half that can fan out. `git ls-files` and `git grep` run once per member, so a
sweep seeded in one repository proposes candidates in another.

The store directory is `knowledge/` unless `spring-java-agent-kit.json` names another —
which is what a project member's does, pointing up at its partition of the
project store —
and `ignore` keeps the sweep out of generated output and archived prose:

```json
{ "store": "docs/knowledge", "ignore": ["history/**", "generated/**"] }
```

## The check

`npm run check` is the enforcement. It validates that every record parses,
carries its required fields, uses a known status, and — for functionalities —
that every touchpoint without an `owner` names a path that exists. It exits
non-zero on failure, so a hook can block on it and CI can fail on it.

A record that does not pass the check does not land. That is law 1 applied to
this repository itself.

**Its refusal is exercised, not asserted — 26 Aug 2026.** `npm test` builds a
store of deliberately broken records in a temporary directory and asserts that
each of sixteen defects is both caught and *named*: missing frontmatter, YAML
that does not parse, a missing required field, an unknown status, a malformed
date or id, a kind in the wrong directory, a duplicate id, `swept` with no
commit, a touchpoint whose file is gone, a touchpoint with no role, a file
claimed twice, and more. It never touches `knowledge/` — a test that can damage
the thing it tests is not a test.

## Path context

```
npm run context -- lib/glob.mjs
```

Given a file, it answers which functionalities claim it, **where else those
functionalities live**, and which rules govern the path. The siblings are the
point: they surface the rest of an idea while scope is being decided, rather
than at review. `--json` for a machine, `--root <dir>` to ask about another
repository.

Loading and validating are separate, and everything reads through the same
loader — which is what stops a record passing the check and then breaking a
tool.

## Proposing touchpoints

```
npm run propose -- F0001
npm run propose -- src/main/java/com/acme/payment/PaymentService.java --ignore 'history/**'
```

Given somewhere a functionality already lives, it proposes where else. Two
signals: every distinctive identifier the seeds declare — Java and Kotlin
classes, interfaces, enums and records, public and protected methods, Kotlin
`fun`s and UPPER_CASE constants — searched across tracked files; and resolved
edges, weighted far above any textual score. Already-recorded paths are
excluded, so the answer is what is missing.

Candidates, never touchpoints. A person confirms each one and gives it a role.

**The edges are Java and Spring Boot's** (`lib/java.mjs`), two kinds, each
weighted as an import:

- `import com.acme.payment.PaymentClient;` resolves to the tracked file ending in
  `com/acme/payment/PaymentClient.java` (or `.kt`), in any module. A static
  import resolves to its class; a wildcard import makes no edge.
- `@Value("${acme.payment.timeout}")` and `@ConfigurationProperties(prefix =
  "acme.payment")` resolve to the `application*.yml` / `.properties` files that
  define the key, under Spring's relaxed binding.

Maven and Gradle output (`target/`, `build/`, up to two modules down) and the
wrappers are never searched, and neither are `.jar` and `.class` files.

**Measured, 26 Aug 2026,** against a hand-built twelve-touchpoint record in a
580-file repository: recall 12/12 from one seed, 10 of them in the top 20. From
three seeds recall held at 10/10 but only 7 made the top 20 — more seeds widen
the vocabulary and flatten the ranking, so the sweep is sharpest from few.

## The edit hook

What the store knows about a file, delivered to the agent that just wrote it —
so the catch does not depend on anyone remembering to ask.

```json
{ "hooks": { "PostToolUse": [ { "matcher": "Write|Edit|NotebookEdit",
    "hooks": [ { "type": "command", "command": "sjak-hook-edit" } ] } ] } }
```

**It fires after the write because it cannot fire before it.** Claude Code's
`PreToolUse` hook has no channel that reaches the model without stopping the
call — `deny`, `ask` and exit 2 all refuse the edit. `additionalContext`, the
advisory channel, exists on `PostToolUse` and later events only. Most of the
catch survives that: an agent that has just written its first file has not
finished the change, nothing is committed, and the siblings still arrive while
the scope is live. The alternative — refusing every first edit to a claimed file
— is advisory dressed as enforcement, which is the failure law 1 names.

Three bounds, because this output is spent out of the agent's context on every
write whether it was needed or not. **Silence when nothing claims the path**, so
the channel does not train the agent to skip it. **Roles cut to their opening
clause**, marked, with the full role one `sjak-context` away — dropping
roles entirely does not save context, it converts cheap context into expensive
file reads. **Siblings only when one or two functionalities claim the file** — a
file that four claim is infrastructure, and its siblings are most of the
repository rather than one scattered idea.

Measured here, 26 Aug 2026: `package.json`, claimed by all three
functionalities, went from 2,221 characters to 670. A file claimed by one keeps
its full answer at ~760.

It never blocks and it never fails the session. Every path that is not an answer
is silence, errors included.

## The check hook

```json
{ "hooks": { "Stop": [ { "hooks": [ { "type": "command",
    "command": "sjak-hook-check" } ] } ] } }
```

**This one blocks, and the edit hook does not.** That difference is law 1. The
edit hook carries knowledge, which is advisory by nature, and a block an agent
learns to retry through is advisory dressed as enforcement. This carries R0001 —
a record that does not pass the check does not land — which is a rule calling
itself hard, so it owes a mechanism that can refuse.

`Stop` is where the refusal is honest: nothing is taken away mid-write, the
agent is simply not finished. It blocks at most once per turn, because one
forced correction is the mechanism and a loop is a broken session. And it blocks
on a broken store whether or not that turn broke it — a store that does not
parse breaks every tool that reads it.

## The unclaimed-code check

```
npm run unclaimed -- --base origin/main
git diff --name-only origin/main | npm run unclaimed -- -
```

The edit hook asks *what claims this file?*, forwards, once per file. This asks
*what does nothing claim?*, backwards, once per change. A touched file nothing
claims means either a record is missing this touchpoint, or the functionality
has no record at all.

**It reports and never blocks** — unclaimed is the ordinary state of a store
that accumulates, and a gate here would be switched off inside a week.

**Two lists, ranked by coverage.** Unclaimed files on ground where a
functionality has already been worked come first — there, the likeliest
explanation is that a record is incomplete. Unclaimed files on ground nobody has
worked yet follow, **named rather than counted**, because a count is what a real
miss hides in.

Reach ranks the answer; it does not decide what is said. Measured against a real
Java change with documented change-map misses: reach as a *filter* either
caught some and hid the rest in a number, or caught every one inside a
list where most lines said nothing new. Ranking carries every miss and keeps the
order. No false positives on the files the change map got right.

## The turn recorder

```json
{ "hooks": {
    "SessionStart":     [ { "hooks": [ { "type": "command", "command": "sjak-hook-record" } ] } ],
    "UserPromptSubmit": [ { "hooks": [ { "type": "command", "command": "sjak-hook-record" } ] } ],
    "Stop":             [ { "hooks": [ { "type": "command", "command": "sjak-hook-record" } ] } ] } }
```

Appends one line per event to `.spring-java-agent-kit/telemetry/turns/{session}.jsonl`.
One file per session, because two sessions appending to one log race on the
append and collide on the rebase — which is also what makes the directory safe
to commit from more than one machine.

**Commit it.** A log that stays on the machine that wrote it is measurement that
dies with the machine, and unlike everything else here it cannot be
reconstructed from the repository afterwards.

**Two numbers come out of it, and both are measured.** Assistant working time is
the sum of `UserPromptSubmit` → `Stop` intervals; elapsed span is first event to
last. The developer's own time sits between the two and is **never inferred** —
reporting both and refusing the third is the point.

**It records when, never what.** Attribution is a separate question and it runs
off the session's commits: a commit names files, and `context_for_path` maps
files to functionalities. A hook labelling its own turn would be a model
judgement wearing a measurement's clothes, which is the failure this repository
exists to avoid. A session whose commits attribute to nothing stays
unattributed, reported as its own line rather than spread across the others —
`coverage` again, applied to time.

**It never blocks and never speaks.** Law 1 cuts the other way here: it carries
no rule, so it owes no refusal. Silence is not politeness — `UserPromptSubmit`
stdout is injected into the model's context, so a chatty recorder is a tax on
every turn of every session.

**The reporting is deliberately not built yet**, and will be designed against
real data rather than in advance. The recorder is the half with a deadline: a
day that was not logged is not a day that costs more to recover later, it is a
day that cannot be recovered at all.

## The MCP server

```json
{ "mcpServers": { "spring-java-agent-kit": { "command": "sjak-mcp", "args": [] } } }
```

(`"cmd", ["/c", "sjak-mcp"]` on Windows — see *Installing it*.)

The agent-facing surface — D0002. An agent calls tools; it does not compose a
command string for a shell to parse.

**Six tools.** `record_read` and `record_write` with kind as a parameter rather
than a tool each, `context_for_path`, `touchpoints_propose`, `unclaimed`, and
`check`. Reading a record's prose stays a plain file read: the body is for a
person, and the surface carries only what a file read cannot do.

**Stateless** — every call loads the store from disk, so there is no second
source of truth to go stale. **One repo per process**, root fixed at startup.

**`record_write` validates before it writes.** The candidate is checked against
the store it would join, so an id collision or a touchpoint naming a missing
file is a refusal with nothing on disk.

---

## What this does not do

Stated here so nothing is assumed.

- **No navigation at query time.** The reverse lookup answers from records only;
  it never searches source. The proposer does search, on demand and seeded — but
  nothing here indexes a codebase or answers a question by scanning it.
- **No completeness claim.** A functionality's record is as good as its
  touchpoints, and nothing here proves any of them whole.
- **No staleness detection on rules.** A rule whose code has since changed is
  not yet flagged. That needs symbol-level anchoring and comes next.
- **No automatic seam resolution.** A cross-repo query works — at a project root
  every member is read as one store and the sweep greps all of them — but a seam
  is still an indication rather than a mapped point, and nothing follows one into
  the other repository's internals.
- **No prescribed workflows.** It does not tell an agent how to plan, implement
  or verify anything.

## In CI

`.github/workflows/spring-java-agent-kit.yml` runs the same binaries GitHub cannot see
being skipped. A local hook covers one machine; this covers every push and every
pull request, from any machine and any agent.

**One hard gate and one report.** `npm run check` fails the build — R0001 is the
store's integrity, and law 1 says a rule that calls itself hard needs a mechanism
that can refuse. `sjak-review` never fails it: it posts one comment,
edited in place on each push, naming the files this change touched that nothing
claims and the functionalities it reached through some of their places but not
all. Unclaimed code is the ordinary state of a store that accumulates, and a gate
there would be switched off inside a week.

Another repository copies that workflow and changes nothing in it — every
decision lives in `bin/`, so the answers in CI are the answers on the laptop.

```
sjak-review --base origin/main
```
