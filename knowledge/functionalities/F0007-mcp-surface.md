---
kind: functionality
id: F0007
status: active
name: The MCP surface — how an agent reaches any of this
coverage:
  state: partial
  date: 2026-08-27
touchpoints:
  - where: bin/mcp.mjs
    role: the server — six tools over stdio, the repo root fixed once at startup, every call loading the store fresh. Holds no logic of its own; each tool is a wrapper over a library function already built and scored
  - where: lib/write.mjs
    role: validated write and plain read — validates a candidate record against a copy of the store it would join before anything touches disk, so a refusal is a refusal rather than a record that lands and breaks the next tool
  - where: lib/propose.mjs
    symbol: resolveSeeds
    role: turns paths and functionality ids into seeds and exclusions, shared with the CLI so the two cannot drift on what a functionality already claims
  - where: test/mcp.mjs
    role: drives the surface with a real client over a real pipe against a temporary store — the tools are listed, take the arguments they advertise, and the write refuses on the way in
  - where: knowledge/decisions/D0002-mcp-not-shell.md
    role: the decision this exists to satisfy
  - where: package.json
    role: exposes it as the `sjak-mcp` bin, and carries the SDK and zod
  - where: lib/project.mjs
    role: the fan-out — reads the project as one store with every touchpoint, rule glob and record path rewritten project-relative, and `loadHere` picks between that and a single repository by whether a workspace file is there. It is what lets the surface answer at a project root without any tool growing a routing argument
  - where: test/project-surface.mjs
    role: drives the surface against a real two-member project over a real stdio pipe — that no read tool grew a `repo` argument, that a path selects its member, that the sweep crosses repositories, and that a record written into one member is read back under it
---

# The MCP surface — how an agent reaches any of this

## Why it exists

Everything before this was binaries and hooks: useful to a person at a terminal
and to a harness that runs shell commands, and unreachable by an agent in the
way D0002 requires. An agent calls tools; it does not compose a command string
for a shell to parse.

D0002 carries the full argument. The short form: every one of the predecessor's
most expensive and most persistent bugs lived in the gap between the agent and
the function — quote stripping, a BOM in the payload file, `/c/...` paths against
Windows roots, an allow-list matching the first word of a command line. None of
them were bugs in the product's logic. A tool call carries typed arguments over
a pipe, so that gap does not exist.

## Core mechanics

**Six tools.** `record_read` and `record_write` with kind as a parameter rather
than a tool each; `context_for_path`; `touchpoints_propose`; `unclaimed`; and
`check`. Reading a record's *prose* is deliberately not a tool — the body is for
a person, and the surface carries only what a plain file read cannot do.

**Stateless.** Every call loads the store from disk. At a few hundred records
that is a frontmatter scan measured in milliseconds, and it buys the one thing a
cached index cannot: no second source of truth to go stale. If it ever becomes
slow it is memoised behind these same tools with no shape change — a
deliberate choice.

**One repo per server process**, with the root fixed at startup. A tool taking a
path to any repository is a tool an agent can point at the wrong one, and D0003
keeps a repo's knowledge in that repo.

**`record_write` validates before it writes, not after.** The candidate is
spliced into a copy of the loaded store and validated there, so an id collision,
a touchpoint naming a file that does not exist, or `swept` without a commit are
all refusals with nothing on disk. The comparison is against the store's
*existing* problems rather than against zero — a store already failing for an
unrelated reason must not make every write impossible, and a write must not be
blamed for a problem it did not introduce.

**An existing id updates its own file.** A second file for one id would be two
records the loader reads as a duplicate, refused on the next check.

**At a project root it reads the project, and no read tool takes a repository.**
An optional `repo` argument on every tool was rejected: with
many members there is no sensible default, so *optional* is a fiction — it
is a required routing parameter the agent must choose correctly on every call,
which is the hazard the fixed-root rule was written against in the first place.
Instead the repository is **derived from the path**. Every touchpoint, rule glob
and record path is rewritten project-relative — `orders-api/src/X.java` — so the
member falls out of the path, and `context_for_path`, `unclaimed` and
`touchpoints_propose` are unchanged code reading a differently-shaped store.

**`record_write` is the exception, and it is not a workaround.** Reading fans
out; writing cannot, because a record has exactly one home. Its `repo` argument
names what the record *belongs to* — the same kind of fact `where` carries for a
touchpoint — and it only appears when the root is a project.

**`check` is the other exception, in the other direction.** It does not read the
project as one store: a touchpoint's existence, an id's uniqueness and a store's
missing directories are facts about one repository, so each member is judged as
itself and the findings gathered afterwards, each naming its repo.

## Impacts

**Driven by a real client over a real pipe — `npm run test:mcp`.** Seventeen
assertions against a store in a temporary directory: the six tools are listed;
`record_read` returns by id and carries the body unparsed; `context_for_path`
surfaces the sibling and the coverage; `unclaimed` reports the stray file and
stays silent on the claimed one; `record_write` refuses a touchpoint whose file
is gone, says why, **leaves nothing on disk**, and updates an existing id in its
own file rather than creating a second.

**This is the first piece of v1 that depends on something outside the
repository** — `@modelcontextprotocol/sdk` and `zod`. Everything else here was
written rather than depended on, the glob matcher included, and that one was
hand-written specifically to avoid a dependency.

**Measured, 26 Aug: 92 packages, 28 MB.** The SDK pulls `express`, `hono`,
`cors`, `jose`, `pkce-challenge` and `ajv` — an HTTP server stack and an OAuth
implementation, for remote MCP transports a stdio server never touches.

**What makes it acceptable is that the install is per machine, not per repo.**
The hooks and the server are all reached as globally installed
`sjak-...` bins (directly, not through `npx` — 2 Dec 2026), so a repo
adopting this carries `knowledge/` and nothing else; the 92 packages live once
where the tool is installed. Had this shipped as a dependency each repo declared,
the same number would have been an argument against it.

**What remains is supply-chain surface** — 92 packages nobody here chose, inside
a process with write access to a knowledge store. It is bounded by the fact that
`record_write` refuses on validation rather than trusting its caller, so the
failure that would matter most is not a dependency's to cause.

The protocol itself stays a dependency on purpose: a hand-written implementation
of someone else's wire format, while that format is still moving, is a
compatibility surface rather than a saving. Trimming the unused HTTP and OAuth
weight is an optimisation, not a decision, and belongs to whoever finds the 28 MB
in the way.
