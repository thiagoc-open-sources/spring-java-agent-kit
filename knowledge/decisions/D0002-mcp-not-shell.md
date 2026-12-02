---
kind: decision
id: D0002
status: locked
name: The agent-facing surface is an MCP server, never a CLI reached through a shell
date: 2026-08-25
supersedes: []
---

# The agent-facing surface is an MCP server, never a CLI reached through a shell

Agents call tools. A small CLI over the same core stays for a person at a
terminal.

## Why

In the predecessor, the agent reached the product by composing a command string
that a shell parsed before any of the product's code ran. Every one of its most
expensive and most persistent bugs lived in that gap, over a fortnight and three
rebuilds: PowerShell 5.1 stripping inner double quotes so payloads failed to
parse; the `@path` layer built to fix that shipping a BOM that broke the parse
identically; Git Bash writing `/c/...` paths against Windows roots; a terminal
allow-list matching on the first word of a command line, so `cd . && git push`
walked through a deny pattern anchored on `^git`.

None of those are bugs in the product's logic. They are the cost of a shell
sitting between the caller and the function. An MCP tool call carries typed
arguments over a pipe and returns structured data. The gap does not exist, so
the bugs cannot.

A second gain: tools are individually addressable in permission config and in
hook matchers. A gate that names a function cannot be defeated by rephrasing a
command.

## What was chosen against

**Keeping the CLI as the agent surface** and continuing to harden the quoting
and allow-list layers. Portable to any harness today, which an MCP server is
not quite. Rejected because it means maintaining the shell-compatibility layer
indefinitely, and it had already consumed a full day of real work in a single
fortnight.

## What would make this wrong

Needing this usable outside an MCP client sooner than expected. MCP is portable
in principle; a CLI is portable today.

## What it does not buy

An agent still has to choose to call a tool. Enforcement is hooks and failing
checks, never the existence of a well-designed tool. See R0001.
