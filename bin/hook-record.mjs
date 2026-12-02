#!/usr/bin/env node
// The turn recorder — one line per hook event, and no interpretation of any of
// them.
//
//   { "hooks": {
//       "SessionStart":     [ { "hooks": [ { "type": "command", "command": "sjak-hook-record" } ] } ],
//       "UserPromptSubmit": [ { "hooks": [ { "type": "command", "command": "sjak-hook-record" } ] } ],
//       "Stop":             [ { "hooks": [ { "type": "command", "command": "sjak-hook-record" } ] } ] } }
//
// The two numbers this exists to make real are **assistant working time** — the
// sum of `UserPromptSubmit` → `Stop` intervals — and **elapsed span**, first
// event to last. Both are computed later, from this log. The developer's own
// time sits between the two and is never inferred; reporting both numbers and
// refusing the third is the honesty of the whole thing.
//
// **It records what happened and when, never what the turn was about.**
// Attribution runs off the session's commits, which are already mechanical: a
// commit names files, and `context_for_path` maps files to functionalities. A
// hook labelling its own turn would be a model judgement wearing a
// measurement's clothes, which is the failure mode this repository exists to
// avoid.
//
// **It never blocks and never speaks.** No `decision`, no stdout at all —
// `UserPromptSubmit` stdout is injected into the model's context, so a chatty
// recorder would tax every turn of every session. Law 1 cuts the other way
// here: this carries no rule, so it owes no refusal.
//
// **One file per session, never one shared file.** Two sessions appending to a
// single log race on the append and collide on the rebase; per-session files
// cannot do either.
//
// The recorder ships before any reporting, deliberately. A day that was not
// logged is not a day that costs more to recover later — it is a day that
// cannot be recovered at all.

import { appendFile, mkdir } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readHookPayload } from "../lib/hook.mjs";
import { resolveRoot } from "../lib/store.mjs";

const TELEMETRY_DIR = join(".spring-java-agent-kit", "telemetry", "turns");

/**
 * A session id, reduced to something that cannot escape its directory.
 *
 * The id arrives from the harness and is used as a filename, which is the one
 * place an unsanitised value from outside would matter.
 */
export function safeSessionName(sessionId) {
  const raw = typeof sessionId === "string" ? sessionId : "";
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
  return cleaned.length > 0 ? cleaned : "unknown";
}

/**
 * The line written for one event. Pure, so the test can assert on it without
 * touching a filesystem or a clock.
 */
export function recordLine(payload, now) {
  return (
    JSON.stringify({
      epoch: Math.floor(now / 1000),
      utc: new Date(now).toISOString(),
      event: typeof payload?.hook_event_name === "string" ? payload.hook_event_name : "unknown",
      session: typeof payload?.session_id === "string" ? payload.session_id : "unknown",
      cwd: typeof payload?.cwd === "string" ? payload.cwd : "",
    }) + "\n"
  );
}

async function main() {
  const payload = await readHookPayload();
  if (payload === null) return;

  const root = await resolveRoot(payload?.cwd ?? process.cwd());
  const dir = join(root, TELEMETRY_DIR);
  await mkdir(dir, { recursive: true });

  const file = join(dir, `${safeSessionName(payload?.session_id)}.jsonl`);
  await appendFile(file, recordLine(payload, Date.now()), "utf8");
}

/**
 * True only when this file is what node was asked to run.
 *
 * The guard is not ceremony: without it, importing `recordLine` for a test runs
 * the hook and then calls `process.exit(0)` on the importer. `test/record.mjs`
 * died before its first assertion and exited 0 — a test that could never fail,
 * which is worse than no test. Found on the suite's first run, 27 Aug 2026.
 *
 * Both sides are resolved through `realpath` because an npm `bin` reaches this
 * file through a symlink, and the raw paths would not match.
 */
function isEntryPoint() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  try {
    await main();
  } catch {
    // A clean stop. A recorder that cannot write is a gap in the log; a recorder
    // that throws is a broken session. The first is recoverable and the second
    // is not, so this fails silently by design.
  }
  process.exit(0);
}
