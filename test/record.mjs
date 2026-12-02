#!/usr/bin/env node
// The turn recorder, driven the way the harness drives it.
//
// A real process, a real payload on a real stdin pipe, against a temporary
// repository. Three things are asserted, and each has a known answer written
// before the run:
//
//   1. The line it writes is exactly the fields the reporting will need, and
//      nothing that would let it interpret the turn.
//   2. It stays silent. `UserPromptSubmit` stdout is injected into the model's
//      context, so a single stray byte here is a tax on every turn.
//   3. It does not hang on a stdin nobody closes. That failure hung both of
//      this repository's other hooks on their first run and was invisible to
//      every hand test, so it is asserted here rather than assumed.
//
//   npm run test:record

import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { recordLine, safeSessionName } from "../bin/hook-record.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const HOOK = join(here, "..", "bin", "hook-record.mjs");
const HANG_BUDGET_MS = 15000;

let failures = 0;
function assert(ok, what) {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${what}`);
  if (!ok) failures++;
}

/**
 * Runs the hook against a payload. `holdStdin` leaves the pipe open, which is
 * the hang case.
 */
function run(payload, { cwd, holdStdin = false } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK], { cwd, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const started = Date.now();
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ code, out, err, ms: Date.now() - started }));

    child.stdin.write(JSON.stringify(payload));
    if (!holdStdin) child.stdin.end();
  });
}

const root = await mkdtemp(join(tmpdir(), "spring-java-agent-kit-record-"));
try {
  await mkdir(join(root, ".git"), { recursive: true });

  // 1 — the shape of the line, against a fixed clock.
  const line = recordLine(
    { hook_event_name: "UserPromptSubmit", session_id: "abc-123", cwd: "/somewhere" },
    Date.UTC(2026, 7, 27, 10, 30, 0),
  );
  const parsed = JSON.parse(line);
  assert(parsed.epoch === 1787826600, "epoch is the second the event happened");
  assert(parsed.utc === "2026-08-27T10:30:00.000Z", "and the same instant in readable form");
  assert(parsed.event === "UserPromptSubmit", "the event is named");
  assert(parsed.session === "abc-123" && parsed.cwd === "/somewhere", "the session and the directory are carried");
  assert(
    Object.keys(parsed).sort().join(",") === "cwd,epoch,event,session,utc",
    "and nothing else is — the recorder cannot describe the turn",
  );
  assert(line.endsWith("\n") && !line.slice(0, -1).includes("\n"), "one line, newline-terminated");

  // A payload missing everything still produces a parseable line rather than
  // throwing, because a gap in the log must never be a broken session.
  const bare = JSON.parse(recordLine({}, 0));
  assert(bare.event === "unknown" && bare.session === "unknown", "a bare payload records as unknown, not as a crash");

  // 2 — a session id is a filename, and must not be able to leave its directory.
  const escaped = safeSessionName("../../etc/passwd");
  assert(escaped === "______etc_passwd", "path separators and dots do not survive");
  assert(!/[/.]/.test(escaped), "and the result cannot address a parent directory at all");
  assert(safeSessionName("a; rm -rf /") === "a__rm_-rf__", "nor does shell punctuation");
  assert(safeSessionName("") === "unknown" && safeSessionName(null) === "unknown", "and a missing id has a name");
  assert(safeSessionName("x".repeat(200)).length === 64, "a long id is bounded");

  // 3 — the real process: it writes where it says, and says nothing.
  const res = await run(
    { hook_event_name: "Stop", session_id: "sess-1", cwd: root },
    { cwd: root },
  );
  assert(res.code === 0, "the hook exits clean");
  assert(res.out === "", "and writes nothing to stdout — UserPromptSubmit stdout reaches the model");

  const dir = join(root, ".spring-java-agent-kit", "telemetry", "turns");
  const files = await readdir(dir);
  assert(files.join(",") === "sess-1.jsonl", "one file, named for the session");

  await run({ hook_event_name: "UserPromptSubmit", session_id: "sess-1", cwd: root }, { cwd: root });
  await run({ hook_event_name: "Stop", session_id: "sess-2", cwd: root }, { cwd: root });

  const first = (await readFile(join(dir, "sess-1.jsonl"), "utf8")).trim().split("\n");
  assert(first.length === 2, "a second event on the same session appends rather than replaces");
  assert(JSON.parse(first[0]).event === "Stop" && JSON.parse(first[1]).event === "UserPromptSubmit", "in order");
  assert((await readdir(dir)).sort().join(",") === "sess-1.jsonl,sess-2.jsonl", "a second session gets its own file");

  // 4 — the hang. lib/hook.mjs abandons stdin after its deadline; this asserts
  // the recorder actually inherits that rather than waiting forever.
  const held = await run({ hook_event_name: "Stop", session_id: "sess-3", cwd: root }, { cwd: root, holdStdin: true });
  assert(held.code === 0 && held.ms < HANG_BUDGET_MS, `an unclosed stdin is abandoned, not waited on (${held.ms}ms)`);
} finally {
  await rm(root, { recursive: true, force: true });
}

console.log(failures === 0 ? "\nthe recorder holds.\n" : `\n${failures} assertions failed.\n`);
process.exit(failures === 0 ? 0 : 1);
