#!/usr/bin/env node
// Propose where else a functionality might live.
//
//   sjak-propose <path|F0001> [more...] [--json] [--root <dir>] [--limit n] [--ignore <glob>]
//
// A functionality id seeds from every path it already claims and excludes them
// from the answer, which is the normal way to ask: "what did I miss?"
//
// Proposes only. Confirming a candidate and giving it a role is a person's
// judgement and a separate write.

import { load } from "../lib/store.mjs";
import { loadHere } from "../lib/project.mjs";
import { propose, render, resolveSeeds } from "../lib/propose.mjs";

const args = process.argv.slice(2);
let json = false;
let root = null;
let limit = 40;
const extraIgnore = [];
const targets = [];

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--json") json = true;
  else if (args[i] === "--root") root = args[++i];
  else if (args[i] === "--limit") limit = Number(args[++i]);
  else if (args[i] === "--ignore") extraIgnore.push(args[++i]);
  else targets.push(args[i]);
}

if (targets.length === 0) {
  console.error("usage: sjak-propose <path|F0001> [...] [--json] [--root <dir>] [--limit n] [--ignore <glob>]");
  process.exit(2);
}

const store = await loadHere(root);

const { seeds, known, missing } = resolveSeeds(store, targets);
if (missing.length > 0) {
  console.error(`spring-java-agent-kit: no functionality ${missing.join(", ")} in ${store.repo}`);
  process.exit(2);
}

// Repo-wide ignores live in spring-java-agent-kit.json; --ignore is the per-run override,
// which is what you want when trying the sweep on a repo you are not configuring.
const ignore = [...(store.config?.ignore ?? []), ...extraIgnore];
const result = await propose(store, { seeds, known, ignore, limit });

if (json) console.log(JSON.stringify(result, null, 2));
else console.log(render(result));
