#!/usr/bin/env node
// The session brief — what is open in this project, once, at the start.
//
//   { "hooks": { "SessionStart": [ { "hooks": [ { "type": "command",
//       "command": "sjak-hook-session" } ] } ] } }
//
// **`SessionStart`, never `UserPromptSubmit`.** This is the one place a boot is
// worth its context: a session that does not know what is open cannot pick
// anything up, and it costs one small block once. The same text on every turn
// would be the predecessor's failure returning — its rules were injected in full
// bodies on every turn, and the reviews of that are what this project started
// from.
//
// **One line per ticket. The handoff stays on disk.** The brief exists to make a
// choice possible, and a choice needs the id, the stage and the name. Everything
// else is read when a ticket is actually picked up — `sjak-work <ID>`.
//
// **Silent outside a workspace. Inside one it always speaks.** A repository not
// in a project is the ordinary case, and a brief that says "nothing" on every
// session in every unrelated repository teaches the reader to skip the channel.
// Inside a project the opposite is true: an
// empty `work/` is the state every project is in on the day it is deployed, so
// staying silent there meant a first session opened knowing nothing
// about the store, the tools, or the repositories — indistinguishable from a
// deployment that had not worked.

import { readHookPayload } from "../lib/hook.mjs";
import { resolveWorkspace, readWorkspace, members, loadWork } from "../lib/workspace.mjs";
import { renderBrief } from "../lib/work.mjs";

async function main() {
  const payload = await readHookPayload();
  const cwd = payload?.cwd ?? process.cwd();

  const root = await resolveWorkspace(cwd);
  if (root === null) return;

  const config = await readWorkspace(root);
  const work = { ...(await loadWork(root)), members: members(config), name: config?.name ?? null };
  const brief = renderBrief(work);
  if (brief === null) return;

  process.stdout.write(brief + "\n");
}

try {
  await main();
} catch {
  // A brief that cannot be built is a session without a brief, never a session
  // that failed to start.
}
process.exit(0);
