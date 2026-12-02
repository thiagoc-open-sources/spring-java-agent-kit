---
kind: functionality
id: F0000
status: active
name: <short name, as a person would say it>
coverage:
  state: partial            # partial | swept
  date: 2026-01-01          # when that last became true
  # commit: <sha>           # required when swept: where the proposer was run
touchpoints:
  - where: path/to/file.ext
    role: <what this place does for this functionality>
  - where: "POST /v1/example"
    owner: other-repo
    role: <what it does; owned elsewhere, recorded at the seam>
---

# <the functionality, named>

## Why it exists

<The product concept. What problem it solves and for whom. This is the half that
stops it being relearned every session.>

## Core mechanics

<How it actually works, in prose. Enough that someone deciding a change knows
what they are changing.>

## Impacts

<What breaks or shifts when this changes. What depends on it.>
