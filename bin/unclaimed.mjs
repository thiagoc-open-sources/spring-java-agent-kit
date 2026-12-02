#!/usr/bin/env node
// Files a change touched that no functionality claims.
//
//   sjak-unclaimed --base origin/main [--root <dir>] [--json]
//   sjak-unclaimed path/one.js path/two.js
//   git diff --name-only origin/main | sjak-unclaimed -
//
// Exit code is always 0. This reports; it never blocks. See lib/unclaimed.mjs.

import { load, resolveRoot } from "../lib/store.mjs";
import { loadHere } from "../lib/project.mjs";
import { changedFiles, pathsFromStdin } from "../lib/git.mjs";
import { unclaimed, render } from "../lib/unclaimed.mjs";

const args = process.argv.slice(2);

let json = false;
let root = null;
let base = null;
let fromStdin = false;
const paths = [];

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--json") json = true;
  else if (args[i] === "--root") root = args[++i];
  else if (args[i] === "--base") base = args[++i];
  else if (args[i] === "-") fromStdin = true;
  else paths.push(args[i]);
}

if (fromStdin) paths.push(...(await pathsFromStdin()));

const repo = root ?? (await resolveRoot());

// Only what the change actually touched, and why those git arguments: lib/git.mjs.
if (base) paths.push(...(await changedFiles(repo, base)));

if (paths.length === 0) {
  console.error(
    "usage: sjak-unclaimed [--base <ref>] [--root <dir>] [--json] [paths... | -]",
  );
  process.exit(2);
}

const store = await loadHere(repo);
const result = unclaimed(store, paths);

console.log(json ? JSON.stringify(result, null, 2) : render(result));
