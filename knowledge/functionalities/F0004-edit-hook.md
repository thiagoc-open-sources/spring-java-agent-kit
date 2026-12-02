---
kind: functionality
id: F0004
status: active
name: The edit hook — what the store knows, delivered on the write
coverage:
  state: partial
  date: 2026-08-26
touchpoints:
  - where: bin/hook-edit.mjs
    role: the hook itself — reads the Claude Code hook payload on stdin, takes the edited path out of `tool_input`, resolves that file's own repository, and emits `additionalContext`. Silent on every path that is not an answer, and silent on every error
  - where: lib/context.mjs
    symbol: renderForHook
    role: the rendering, on the hook's budget rather than a person's — cut roles, no record paths, no retired counts, and `null` rather than a line when nothing claims the path
  - where: lib/context.mjs
    symbol: gist
    role: cuts a role to its opening clause and marks the cut, so a role written as a paragraph cannot spend the agent's context on every write
  - where: lib/hook.mjs
    role: reads the event off stdin under a deadline, shared with the check hook. A hook that waits on a stdin nobody closes stalls the session it was meant to serve
  - where: package.json
    role: exposes it as the `sjak-hook-edit` bin, which is what a hook command names
  - where: README.md
    role: the wiring a repository copies into its own settings, and the statement that the hook fires after the write and why
---

# The edit hook — what the store knows, delivered on the write

## Why it exists

`context_for_path` answers the question; this is what makes the answer arrive
without anyone asking. An agent that has to remember to ask a knowledge tool
will not ask it on the write that mattered, which is law 1 restated: a catch
that depends on someone choosing to run it is documentation.

## Core mechanics

**It fires on `PostToolUse`, because `PreToolUse` cannot advise.** Read out of
the installed Claude Code binary's own hook-output schema, 26 Aug 2026:
`PreToolUse` carries `permissionDecision`, `permissionDecisionReason` and
`updatedInput` — every one of which stops the call. `additionalContext`, the
channel that reaches the model without refusing anything, exists on
`PostToolUse`, `PostToolBatch`, `UserPromptSubmit` and `Stop` alone.

The design asked for a catch "while scope is being decided rather than at
review", and most of that survives the move. An agent that has just written its
first file has not finished the change, nothing is committed, and the siblings
still arrive while the scope is live. What is lost is the strong form: the catch
before the wrong file is opened at all. The alternative was a `deny` on every
first edit to a claimed file — advisory dressed as enforcement, and a block an
agent learns to retry through, which law 1 names as the failure this repository
replaces.

**The repository is resolved from the edited file, not from the session's
working directory.** A session routinely edits a repo it is not sitting in, and
the store that answers for a file is the one in that file's own repo.

**Three things bound what it prints**, because this output is spent out of the
agent's context on every write whether or not it was needed:

- **Silence when nothing active claims the path.** In a store that accumulates,
  unclaimed is the ordinary case. A "nothing recorded" line on every write is
  noise that teaches the agent to skip the channel — which would cost it the
  writes that *do* carry an answer. The bulk form of that question belongs to
  the unclaimed-code check, which asks it once per change instead of once per
  file.
- **Roles cut to their opening clause**, marked, with the full role one
  `sjak-context` away. Roles are kept rather than dropped: an agent told
  only *where* the rest of a functionality lives opens those files to find out
  what they do, so dropping roles does not save context, it converts cheap
  context into expensive reads.
- **Siblings only when one or two functionalities claim the file.** Siblings are
  the catch, and they are worth least exactly where they cost most: a file one
  functionality claims is part of one idea; a file four claim is infrastructure,
  and its siblings are most of the repository rather than a scattered idea.

Measured on this repository, 26 Aug 2026: `package.json`, claimed by all three
functionalities, rendered **2,221 characters** before these bounds and **670**
after. A file claimed by one keeps its full catch at ~760.

**It never blocks and it never fails the session.** Every path that is not an
answer is silence, and any error at all is silence. A knowledge tool that can
break a write is worse than no knowledge tool.

## Impacts

The hook is the first piece of v1 whose value is not in what it computes but in
*when it arrives*, so its cost is charged to every write in a session rather
than to the moment someone asks. That is why the bounds above are part of the
functionality rather than a tuning detail — the rendering is the design here.

The two-functionality threshold is a judgement with no measurement behind the
number. Real use is where it gets one.

Everything it prints comes from `context_for_path`, so record quality is the
whole ceiling: a missing touchpoint is a missing sibling, and the hook will
state the shortened answer with exactly the same confidence as a complete one.
`coverage` on every line is the only thing standing against that.
