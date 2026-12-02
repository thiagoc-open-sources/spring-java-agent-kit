#!/usr/bin/env node
// What the store knows about one path: the functionalities claiming it, every
// other place those functionalities live, and the rules governing it.
//
// This exists as a binary as well as an MCP tool because a hook is a shell
// command. D0002 sends an agent through MCP rather than a shell; it does not
// stop a hook, which has no other way in.
//
//   sjak-context <path> [--json] [--root <dir>]
//
// Exit code is 0 whether or not anything claims the path: a path nobody has
// recorded yet is the normal case in a store that accumulates, and a hook that
// failed on it would fire on almost every edit.

import { load } from "../lib/store.mjs";
import { loadHere } from "../lib/project.mjs";
import { contextForPath, render } from "../lib/context.mjs";

const args = process.argv.slice(2);
let json = false;
let root = null;
const paths = [];

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--json") json = true;
  else if (args[i] === "--root") root = args[++i];
  else paths.push(args[i]);
}

if (paths.length === 0) {
  console.error("usage: sjak-context <path> [more paths...] [--json] [--root <dir>]");
  process.exit(2);
}

const store = await loadHere(root);
const results = paths.map((p) => contextForPath(store, p));

if (json) {
  console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
} else {
  console.log(results.map(render).join("\n\n"));
}
