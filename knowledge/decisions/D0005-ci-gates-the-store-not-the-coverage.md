---
kind: decision
id: D0005
status: locked
name: CI gates the store's integrity, and never its coverage
date: 2026-08-27
supersedes: []
---

# CI gates the store's integrity, and never its coverage

## The decision

The pull-request workflow fails the build on exactly one thing: a record that
does not pass `npm run check`. Unclaimed files and partly-touched
functionalities are posted as a comment and never affect the build's result.

## Why

The two are different kinds of fact. A broken record is **wrong** — it does not
parse, or it claims a file that is not there — and it stays wrong for everyone
who reads the store afterwards. R0001 already says such a record does not land,
and law 1 says a rule calling itself hard needs a mechanism that can refuse.
CI is that mechanism where a local hook cannot reach.

Unclaimed code is **not wrong**. It is the ordinary state of a store that
accumulates: coverage grows where work happens, deliberately, and on a repo of
any age most files are unclaimed and should be. A gate there would fire on
nearly every pull request, and a gate that fires on nearly every pull request is
switched off inside a week — which is law 1's failure from the other side, since
enforcement that gets disabled was never enforcement. The same argument covers
partly-touched functionalities: most changes are meant to be local, so most
entries on that list are correct as they stand.

## What it rules out

A `--strict` mode, a coverage threshold, or a required-check configuration that
makes either report blocking. If one of those is ever wanted, the argument to
beat is not "unclaimed code matters" — it does — but "this list is right often
enough that a person stopped by it will not learn to route around it."
