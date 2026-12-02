#!/usr/bin/env node
// The edit hook — what the store knows about a file, delivered to the agent
// that just wrote it.
//
//   { "hooks": { "PostToolUse": [ { "matcher": "Write|Edit|NotebookEdit",
//       "hooks": [ { "type": "command",
//                    "command": "sjak-hook-edit" } ] } ] } }
//
// **It fires after the write, because it cannot fire before it.** The installed
// Claude Code hook schema gives `PreToolUse` no channel that reaches the model
// without stopping the call — only `deny`, `ask`, or exit 2, all of which
// refuse the edit. `additionalContext`, the advisory channel, exists on
// `PostToolUse`, `PostToolBatch` and `Stop` alone.
//
// The design asked for a catch "while scope is being decided rather than at
// review". Most of that survives the move: an agent that has just written its
// first file has not finished the change, nothing is committed, and the
// siblings still arrive while the scope is live. What is lost is the strong
// form — the catch before the wrong file is opened at all. The alternative was
// a `deny` on every first edit to a claimed file, which is advisory dressed as
// enforcement, and law 1 says that is the failure this project replaces.
//
// It never blocks and it never fails the session. Every path that is not an
// answer is silence, and any error at all is silence: a knowledge tool that can
// break a write is worse than no knowledge tool.

import { dirname } from "node:path";
import { readHookPayload } from "../lib/hook.mjs";
import { load, resolveRoot } from "../lib/store.mjs";
import { contextForPath, renderForHook } from "../lib/context.mjs";

const EDITED = ["file_path", "notebook_path"];

function editedPath(payload) {
  const input = payload?.tool_input;
  if (input === null || typeof input !== "object") return null;
  for (const key of EDITED) {
    if (typeof input[key] === "string" && input[key] !== "") return input[key];
  }
  return null;
}

async function main() {
  const payload = await readHookPayload();
  if (payload === null) return;

  const path = editedPath(payload);
  if (!path) return;

  // The root is resolved from the file, not from the session's cwd: a session
  // routinely edits a repository it is not sitting in, and the store that
  // answers for a file is the one in that file's own repository.
  const root = await resolveRoot(dirname(path));
  const store = await load(root);
  const text = renderForHook(contextForPath(store, path));
  if (text === null) return;

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext: text,
      },
    }) + "\n",
  );
}

try {
  await main();
} catch {
  // Silence. See the header: this hook has no failure mode that is allowed to
  // reach the session.
}
process.exit(0);
