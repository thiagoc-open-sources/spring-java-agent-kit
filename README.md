# spring-java-agent-kit

Hey 👋 This is a small toolkit that helps Claude Code (and you) remember what a
Java Spring Boot project is *supposed* to do, keeps that memory honest with a
check that can fail, and gives every ticket a structure to follow.

In short, it:

- **keeps a written memory of your codebase** (decisions, what each feature does
  and where it lives, and the rules the code must follow) next to the code, in
  plain Markdown;
- **gives every change a work file** that walks the agent from "what's the actual
  problem?" through analysis, planning, implementation and testing, with you
  confirming the important steps;
- **speaks up while the agent works**, reminding it which other files belong to
  the feature it just edited;
- **learns the codebase as you go**, so each ticket leaves the next one better
  informed;
- **checks itself** at the end of every turn and in CI, and archives finished
  tickets so you can look back at what was done and why.

It's mostly aimed at junior and mid-level devs working in codebases they didn't
write, but if you're a senior and any of this sounds useful, you're welcome too.

This kit is a work in progress, but it has been used and tested consistently in
VS Code and IntelliJ terminals, inside big Spring Boot projects with multiple
codebases. You're welcome to change it so it fits your projects better!

---

## The problem

You've probably seen this. You ask an AI agent to change something in a
service. It does a great job on the file you pointed at, and quietly misses the
config entry, the other endpoint that depends on it, and the test that encoded
the old behaviour. Nothing is wrong with the agent, really. It just doesn't know
that those five files are all one idea, because that knowledge lives in
people's heads (and in a Slack thread from last year).

Humans have the same problem, by the way. It's just slower to notice.

## What this does

It gives your repo a small, boring, written-down memory of three things:

- **Decisions**: what you chose, and *why*. So nobody re-argues it from zero.
- **Functionalities**: what the app does, and every place in the code that idea
  lives (controller, config key, SQL, test, whatever).
- **Rules**: things the code must always do, tied to the paths they apply to.

And on top of those, a fourth kind that I think is the most useful one:

- **Work files**: one per ticket, a structured record of a change, an
  implementation or a bugfix, from "what's the actual problem?" to "how does this
  ship?". The agent works through it in order, and you steer it along the way.

They're plain Markdown files with a bit of YAML on top, committed next to your
code. You can read them without any tooling. The tooling just makes sure
they're valid and puts the right ones in front of the agent at the right
moment, for example right after it edits a file that a functionality claims:
"heads up, this is part of *Refund flow*, and these three other files are too."

## How we got here

I started with the obvious approach: write a big pile of instructions telling
the agent to be careful. Lots of "ALWAYS do X", "this is a hard rule", "never
skip Y".

What I learned is that **a rule that says it's hard, but has nothing that can
actually refuse, is just a suggestion with a loud voice.** I had dozens of
"hard rules" and only a couple of hooks that could really stop anything. The
agent followed them when it felt like it.

The second thing I learned: if your tool writes a file and then has to parse it
back with a regex, sooner or later your own template will break your own
parser. Bold text in a table cell, a strikethrough, a slightly different
heading, and the reader falls over.

So this project is built on two laws that fix exactly that:

1. **If a rule calls itself hard, there has to be a mechanism that can refuse.**
   Otherwise it's documentation, and it should say so. Advice is fine here, it
   just doesn't get to pretend to be enforcement.
2. **Frontmatter is the data, the body is the reasoning.** Machines read the
   YAML with a real parser and never touch the prose. People read the prose and
   never parse anything. Neither can break the other.

## What a record looks like

One file per record. Here's a functionality:

```yaml
---
kind: functionality
id: F0001
status: active          # active | retired
name: Refund flow
coverage:
  state: partial        # partial | swept
  date: 2026-08-26
touchpoints:
  - where: src/main/java/com/acme/refund/RefundService.java
    role: decides whether a refund is allowed
  - where: src/main/resources/application.yml
    role: the refund window, in days
  - where: "POST /v1/payments/charge"
    owner: billing-service
    role: performs the actual money movement; owned by another team
---

Why this exists, how it works, and what breaks if you change it.
Written for humans.
```

A few things worth knowing:

- **Every touchpoint has a `role`.** Without one it's just a file list, and
  `grep` already gives you that. The role is what makes it worth reading.
- **`coverage` is honest.** `partial` means "we added files as we ran into
  them, nobody went looking for the rest". `swept` means someone reviewed every
  candidate at a specific commit. It's stored, not computed, so a short record
  never pretends to be the whole answer.
- **A touchpoint with an `owner` is a seam.** It's an endpoint or API owned by
  another repo. We note it, but we don't try to resolve it on your disk.
- **A touchpoint without an `owner` must point at a real path**, and the check
  verifies it. Rename a file and every record claiming it fails loudly.

Decisions and rules are the same idea: YAML for the machine, prose for you.
Copy the starters from `templates/`.

## The work file: how a ticket gets worked

This is the part I'd look at first. Instead of "here's a ticket, go", every
change gets a work file (`work/PROJ-101.md`) that the agent fills in as it goes.
It lives at the project level, beside your repos, because a real ticket often
spans more than one of them. When the ticket is done it moves to `work/archive/`,
so the open list stays short.

The file has a fixed ladder of stages, and each stage owns one section:

1. **Solutioning**: the problem, before any code is read. The agent only reads
   the file and the records, then asks you about the problem, who it's for and
   what "solved" means, one question at a time. It ends with an *align gate*: it
   restates the problem in one paragraph, in your words, and nothing else starts
   until you say "yes, that's it". (It's also allowed to conclude that no code
   change is needed. That's a real answer.)
2. **Analysis**: what the change turns on. It asks the knowledge store first
   instead of re-reading code that's already been traced, tags each file as
   `reuse`, `modify` or `create`, and has to back a `reuse`/`modify` tag by
   reading the callers. Anything it can't confirm becomes an open question, not
   a statement of fact.
3. **Change map**: which repos, which files, in what order, with which tests.
   This is where "extend what exists" gets decided, so a new helper doesn't
   appear next to an equivalent that already ships. Anything extra it
   stumbles on gets put to you ("X also calls this, in scope?"), never added or
   dropped silently.
4. **Implementation**: it follows the map and nothing else. A step that changes
   behaviour ships its test in the same step. If the area has no tests at all,
   it stops and tells you.
5. **Testing**: it runs the commands the map named and records a verdict
   (`pass`, `fail`, `partial`, `skipped` or `pending`). A pending run can never
   be mistaken for a pass.
6. **Release**: ship order, which environments carry new values, and what else
   is in flight against the same files.

A few details that make it work in practice:

- **The handoff.** Every file has a short "what a fresh session needs" section:
  what's being worked, what's settled, the one open question, and how you like
  to work on this. Close the laptop mid-ticket, open a new session next week,
  and it picks up from there.
- **Answers are written down the moment you give them**, not at the end of the
  session. Sessions don't always get an end.
- **Cited by symbol, not line number**, because line numbers go stale quietly.
- **A session brief.** When a session starts in a project, one line per open
  ticket (id, stage, name, repos) shows up, furthest-along first. The full
  handoff stays on disk until you pick that ticket.

Copy `templates/work.md` to start one. `sjak-work` lists what's open and
`sjak-work PROJ-101` prints one ticket's handoff.

### Done tickets get archived, and the archive is a memory

When a ticket is finished, its status becomes `done` and the file moves from
`work/` to `work/archive/`. You don't have to remember to do it, and neither does
the agent, because the check won't let a `done` ticket sit in the live folder. At
the end of the turn the hook tells the agent "this is done, so move it to the
archive", and it can't call the turn finished until it has. The reverse is
caught too: an `open` ticket sitting in the archive is flagged.

(There's no background job doing this. It's the same end-of-turn check described
below, doing what it does for everything else.)

Why bother? Two reasons:

- **The live list stays small.** The session brief only shows open tickets, so
  what you see at the start of a session is what's actually in flight, not a year
  of history.
- **You get a searchable record of what was done and why.** Archived tickets keep
  everything: the problem as you agreed it, the analysis and the evidence behind
  it, the change map, what was implemented, the test verdict, and the release
  notes. So "what did we do on PROJ-101?" or "why did we touch that module?"
  has an answer, in plain Markdown, in the repo. `sjak-work PROJ-101` prints the
  handoff for any ticket, open or archived, and a plain `grep` over `work/archive/`
  does the rest.

Archived tickets are still checked for structure and for a test verdict, so the
history stays readable. They're not held to every section being filled in, so
nobody ever has to rewrite finished work just to keep the build green.

## What actually stops the agent (and what only nudges it)

I'll be straight about this, because it's the whole reason the project exists:
there are things that are *enforced* and things that are *advice*, and the kit
keeps them apart.

**Enforced:**

- **A broken record or work file blocks the end of the turn.** The `Stop` hook
  runs `sjak-check`, and if anything doesn't parse, is missing a required field,
  or points at a file that no longer exists, the agent is told it isn't finished
  and has to fix it. It blocks once per turn, so it can never loop a session.
- **The work file's order is checked, not hoped for.** A ticket can't claim a
  stage unless that stage's section and every section above it are really
  written. Template guidance left in as comments counts as unwritten, so an
  unfilled copy of the template fails. `stages_done` has to match the stage
  exactly, a `done` ticket has to live in the archive, and a ticket can't name a
  repo or a functionality your project doesn't have.
- **CI runs the same check**, from any machine and any agent.

**Reported, never blocking:**

- A ticket sitting at `implementation` with no matching branch in any of its
  repos gets flagged as a contradiction.
- Files your change touched that no record claims, and functionalities you only
  half-touched. These show up in the PR comment.

**Advice only (and labelled that way):**

- The edit hook whispers "this file belongs to *Refund flow*, and here's where
  the rest of it lives". It can't block, because Claude Code's pre-edit hooks
  can only allow or refuse, not advise.
- The rules inside the work template, like "don't push", "refuse a dirty
  worktree", "stop and ask if there are no tests", are instructions to the agent.
  Nothing here intercepts a push or a destructive command. If you want hard
  blocks on specific operations, Claude Code's own permission settings are the
  place for that, and I'd recommend using them alongside this.

## How it learns your codebase as it works

Nobody wants to document a whole codebase up front, and a map built cold tends
to be wrong in ways you can't see. So the kit grows its knowledge the way you
do, by working:

1. **First time a feature is touched, it gets a record.** The analysis stage
   asks the store what's known, and where the store is thin, the agent searches
   the code freely. Whatever that search establishes gets written down as a
   functionality record in the same session. That's the only way the store's
   reach grows.
2. **Every miss becomes a permanent touchpoint.** Something caught late in
   review gets added to the record, so the next change to that feature sees it
   up front.
3. **`sjak-propose` does the legwork** of finding other candidate files (see
   below). You confirm each one and write its role.
4. **`sjak-unclaimed` points at the gaps.** After a change, it lists what you
   touched that nothing claims, ranked so ground that's already half-mapped comes
   first.
5. **It's honest about how complete it is.** Every functionality carries
   `coverage: partial` or `swept`, so a short record never passes for the
   whole answer.

If you'd rather not start from zero, an opening pass that records the
obvious functionalities, all marked `partial`, is a perfectly good way to begin.
The records are committed with your code, so what one person's session learns,
the next person's session gets.

## What's in the box

You get twelve small commands (`sjak-*`). None of them is a daemon. Each one
runs, answers, and exits.

**Things that enforce**

| Command | What it does |
| --- | --- |
| `sjak-check` | Validates every record. Exits non-zero if one is broken. |
| `sjak-hook-check` | Runs the check when Claude tries to finish a turn, and blocks once if the store is broken. |

**Things that inform** (advice, on purpose, and they never block)

| Command | What it does |
| --- | --- |
| `sjak-hook-edit` | After the agent edits a file, tells it which functionalities and rules claim that file, and where else those live. |
| `sjak-context <file>` | The same answer, on demand. |
| `sjak-propose <F0001>` | Suggests where else a functionality might live (details below). |
| `sjak-unclaimed --base origin/main` | Lists the files your change touched that nothing claims. |
| `sjak-review` | Posts that as one pull request comment, edited in place on every push. |
| `sjak-mcp` | An MCP server, so the agent can read and write records through tools instead of shell commands. |

**Housekeeping**

| Command | What it does |
| --- | --- |
| `sjak-init` | Wires a repo (or a whole folder of repos) up. |
| `sjak-work` | Lists open tickets, or one ticket's handoff. |
| `sjak-hook-session` | Gives the agent a short brief when a session starts. |
| `sjak-hook-record` | Logs when each turn started and ended. Times only, never content. |

Why does the edit hook speak *after* the write and not before? Because Claude
Code's pre-edit hooks can only allow or block, they can't whisper context.
So it speaks right after the first write, while the agent is still working out
the scope of the change. That's still early enough to matter.

## Getting started

You'll need a recent Node and Git. It's built for **Claude Code** and for **Maven or
Gradle** Spring Boot projects.

**Once per machine:**

```bash
git clone https://github.com/thiagoc-open-sources/spring-java-agent-kit.git
cd spring-java-agent-kit
npm install
npm install -g .      # puts the sjak-* commands on your PATH
```

**Once per project.** Go to the folder that holds your repo (or repos) and run:

```bash
cd acme/
sjak-init --workspace
```

That finds the git repositories next to each other, writes a small workspace
file, creates the store, and adds the hooks and the MCP server to each repo's
`.claude/settings.json` and `.mcp.json`. It prints everything it writes. Want
to peek first? Add `--dry-run`. Only want some repos? Add
`--repos orders-api,shared-lib`.

`init` is safe to re-run. It never removes anything you already have in your
settings.

Then:

```bash
sjak-check
```

and open Claude Code in the repo. That's it. There's nothing to start or keep
running. A repo that hasn't adopted this is left completely alone.

### One repo, or many?

- **A single repo** keeps its records in `knowledge/` right inside it, so they
  change in the same pull request as the code.
- **A project of several repos** keeps one store at the project root, split by
  repository. That's handy when you can't commit to some of those repos (a
  client's, say). Every record still belongs to exactly one repo, so you can
  move them back later.

Either way the store's root must be a git repository, because the tools use
`git ls-files` and `git grep`.

### Windows note

npm installs bins as `.cmd` shims, which a stdio MCP server can't be launched
from directly. In `.mcp.json` use:

```json
{ "mcpServers": { "spring-java-agent-kit": { "command": "cmd", "args": ["/c", "sjak-mcp"] } } }
```

(`init` does this for you.) And no, we don't call anything through `npx`: it
boots npm on every launch, and at session start that was enough to blow past
Claude Code's connection timeout.

## Try it before wiring anything

From inside a repo that has a `knowledge/` folder:

```bash
sjak-context path/to/SomeFile.java   # what claims this file, and where else it lives
sjak-propose F0001                   # where else might this functionality live?
sjak-unclaimed --base origin/main    # what did my change touch that nothing claims?
```

## The proposer, for the curious

Writing records by hand is the part people skip, so `sjak-propose` helps. You
give it a functionality (or a file) and it suggests other files that probably
belong, using two signals:

- **Names.** Classes, interfaces, enums, records, public and protected methods,
  and `UPPER_CASE` constants from your seed files, searched across tracked files
  with `git grep`. Private methods are skipped on purpose.
- **Edges.** Resolved `import`s, and Spring `@Value("${a.b}")` or
  `@ConfigurationProperties(prefix = "a.b")` keys matched to the
  `application*.yml` / `.properties` that define them (with Spring's relaxed
  binding). Edges count far more than a text match.

It only ever proposes *candidates*. A person confirms each one and writes the
role. It doesn't search `target/`, `build/`, wrappers, `.jar` or `.class` files,
and it crosses file types on purpose, because the pieces people forget are
exactly the config entry, the template and the SQL file.

One honest caveat: we haven't yet measured its recall on a real Spring Boot
repository, so treat the ranking as helpful, not gospel. Seeding from one or
two files tends to give a sharper list than seeding from many.

## In CI

`.github/workflows/spring-java-agent-kit.yml` runs the same binaries, so what
you see locally is what the pull request sees.

- `sjak-check` is a **hard gate**: a broken store fails the build.
- `sjak-review` is a **report**: it comments on the PR with files nothing
  claims, and functionalities that were only partly touched. It never fails the
  build, because unclaimed code is the normal state of a growing store, and a
  gate there would get switched off within a week.

Copy the workflow into another repo as-is. All the logic lives in `bin/`.

## What it doesn't do

So nobody's surprised:

- It doesn't index or navigate your codebase at query time. Lookups answer from
  the records. (The proposer does search, but only on request.)
- It can't prove a record is complete. A record is as good as its touchpoints.
- It doesn't flag rules whose code has since changed. That needs symbol-level
  anchoring and it's next on the list.
- It doesn't follow a seam into another repo's internals.
- It doesn't tell an agent how to plan, implement or test anything.

## For people who want to poke around

```
knowledge/    this project's own records (it uses itself, yes)
templates/    starters for decision, functionality, rule and work
lib/          the store, validation, glob matching, the proposer, Java edges
bin/          the sjak-* commands
test/         the check's refusal path, the hooks, init, the MCP surface, Java edges
```

```bash
npm test      # runs everything, including a deliberately broken store
npm run check
```

The tests build broken stores in a temp folder and assert that each defect is
both caught and *named*. They never touch `knowledge/`: a test that can damage
the thing it tests isn't much of a test.

The deeper reasoning behind each piece (why a hook fires when it does, why the
MCP server has six tools, why the recorder never infers anything) lives in the
`knowledge/` folder, one record per piece. They're written for humans, so
they're a decent place to start if you want to contribute.

## License

Apache-2.0. See [LICENSE](LICENSE).

If something in here is confusing, wrong, or just annoying, open an issue. I'd
rather know.
