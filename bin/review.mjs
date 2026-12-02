#!/usr/bin/env node
// The pull-request review — what a change touched that nothing claims, and what
// it touched only part of.
//
//   sjak-review --base origin/main [--root <dir>] [--json]
//   sjak-review path/one.js path/two.js
//   git diff --name-only origin/main | sjak-review -
//
// Exit code is always 0. This reports; it never blocks — `sjak-check` is
// what blocks in CI, and it blocks on R0001 alone. See lib/review.mjs.
//
// One renderer, two consumers: the output is Markdown, because the Action posts
// it as a comment and Markdown reads perfectly well in a terminal. A second
// plain-text renderer would be a second thing to keep in step for no reader.

import { load, resolveRoot } from "../lib/store.mjs";
import { changedFiles, pathsFromStdin } from "../lib/git.mjs";
import { review, renderMarkdown } from "../lib/review.mjs";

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
if (base) paths.push(...(await changedFiles(repo, base)));

if (paths.length === 0) {
  console.error("usage: sjak-review [--base <ref>] [--root <dir>] [--json] [paths... | -]");
  process.exit(2);
}

const store = await load(repo);
const result = review(store, paths);

console.log(json ? JSON.stringify(result, null, 2) : renderMarkdown(result));
