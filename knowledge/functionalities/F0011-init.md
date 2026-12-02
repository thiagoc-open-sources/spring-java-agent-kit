---
kind: functionality
id: F0011
status: active
name: init — adopting a repository, and making a folder a project
coverage:
  state: partial
  date: 2026-08-27
touchpoints:
  - where: bin/init.mjs
    role: "the whole of it — `adoptRepo` creates a repository's own store, merges the hooks into `.claude/settings.json` and registers the MCP server in `.mcp.json`, without removing anything — an existing `spring-java-agent-kit` entry in `.mcp.json` is left alone; `adoptMember` does the project layout instead, creating the repository's partition of the store at the project root and pointing its `spring-java-agent-kit.json` at it. `--workspace` writes the workspace file with the git repositories it finds beside it and adopts them, `--repos` narrows which, `--dry-run` says what would change and touches nothing, `--project-only` stops at the workspace"
  - where: lib/store.mjs
    role: supplies the kinds, so the directories it creates are the directories the loader reads. One definition, not two lists that drift
  - where: lib/workspace.mjs
    role: supplies the workspace filename, the project directory and the work directories, and computes where a member's partition of the store lives — both the absolute path to create and the relative one written into the member's config
  - where: package.json
    role: "exposes it as the `sjak-init` bin"
  - where: test/init.mjs
    role: "drives it as a real process against real repositories — the dry run that writes nothing, the one command that adopts three repos, idempotence, an existing settings file whose keys and whose other hooks survive, and an unparseable one that is reported rather than rewritten. Since 27 Aug it also asserts the project layout end to end: each member's partition and pointer, that nothing is written beside the member's code, that a record in one partition is read by that member and not its neighbour, that the project root reports across every member, and that `--repos` narrows adoption without narrowing the project"
  - where: README.md
    role: the install steps, which are now one command rather than a paragraph someone follows by hand
  - where: knowledge/decisions/D0003-knowledge-lives-in-its-repo.md
    role: the decision this implements, and the amendment of 27 Aug that gave it a second layout to implement
---

# init — adopting a repository, and making a folder a project

## Why it exists

Adoption was a `mkdir`, a settings block pasted by hand, and a workspace file
written from memory — repeated once per repository. A real project can be
many repositories. A deployment step that is done by hand many times is done wrongly at
least once, and the failure is silent: a missing hook is a tool that simply never
speaks.

## Core mechanics

**Additive only, and it says everything it did.** It creates directories and
merges into `.claude/settings.json` without removing a key or replacing a value.
A settings file is often untracked, so git cannot undo a clobber here — the tool
that adopts a repository must never be the tool that loses its configuration. A
settings file that is not valid JSON is left alone and reported, never rewritten.

**It is idempotent.** A hook already present is not added twice; an existing
workspace file is left alone. Running it again is how a repository picks up a
hook added since.

**`--workspace` discovers members rather than asking.** Every subdirectory
holding a `.git` is a member, except under `node_modules`, `target` or `build`,
which are never entered. That is a guess, and it is written into a file the
user can read and edit, which is the right place for a guess to live.

**And it adopts what it discovered.** Splitting the project from its repositories
was a boundary in the code rather than in the work — by the time the workspace
file is written the members are known, and a deployment that takes four commands
on a three-repository project is a deployment done wrongly at least once. What
protects the case where the guess is wrong is not a second command: it is that
everything is printed, `--dry-run` shows it first, and `--project-only` exists
for the list you want to write yourself.

**`init` inside a repository that is not in a project says so**, because a ticket
would otherwise have nowhere to live. Inside one, a bare `init` adopts the
repository **into the project's store** rather than beside its own code — letting
both layouts exist in one project would produce a repository whose records the
project-level check cannot see, which is the worst outcome available here.

**Two layouts, and D0003 amended 27 Aug decides between them.** A repository on
its own keeps `knowledge/` inside it and keeps the record changing in the same
pull request as the code. A project keeps one store at its root, partitioned by
repository, because that property is only available in a repository you can
commit to and a client's is not. The `store` key in `spring-java-agent-kit.json` is what
selects, and it was built on 25 Aug as a cheap-now hook against exactly this —
which is why this was a day's change rather than a migration.

**`--repos` narrows adoption without narrowing the project.** A large project names
many repositories; a month of tickets touches a few. The workspace file still
lists all of them — that is what the project *is*, and it is what makes a work
record naming a repository outside the list a contradiction worth catching — but
only the named ones get a store and the hooks. A name in `--repos` that matches
no directory is reported: a typo in a deployment flag that quietly adopts nothing
is precisely the silent failure this command exists to remove.

**It wires the project root, and that is the one that matters.** A session on a
project is opened at the project, so the settings the harness reads are the
project's. Wiring only the members left that session with no hooks, no brief and
no server — while the command reported every repository adopted. A
deployment that reports success and delivers nothing is the exact failure this
command exists to remove, and it shipped inside it for one evening.

## Impacts

The hook set it writes is the deployment contract: adding a hook to this project
means adding it here, or every repository adopted before that day is missing it
and nothing will say so. That is the one thing in this file that will rot
quietly.
