---
kind: rule
id: R0001
status: active
name: A record that does not pass the check does not land
applies_to:
  - "knowledge/**/*.md"
---

# A record that does not pass the check does not land

Every file under `knowledge/` must parse, carry the required fields for its
kind, and use a status its kind allows.

## Why

This repository's first law is that a rule calling itself hard must have a
mechanism that can refuse. The rule applies to this repository before it applies
to anything else — a knowledge store that permits records its own reader cannot
read has failed at the only job it has.

## How it is enforced

`bin/check.mjs`. It exits non-zero and names every problem it found. A hook
blocks on it and CI fails on it. It is not advisory.
