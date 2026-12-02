#!/usr/bin/env node
// The check hook — the store cannot be left broken at the end of a turn.
//
//   { "hooks": { "Stop": [ { "hooks": [ { "type": "command",
//       "command": "sjak-hook-check" } ] } ] } }
//
// **This one blocks, and the edit hook does not.** The difference is law 1. The
// edit hook carries knowledge — advisory by nature, and a block an agent learns
// to retry through would be advisory dressed as enforcement. This carries R0001,
// which says a record that does not pass the check does not land. That is a
// rule calling itself hard, so it owes a mechanism that can refuse, and `Stop`
// is where a refusal is honest: nothing is being taken away mid-write, the
// agent is simply not finished.
//
// **It blocks at most once per turn.** The harness sets `stop_hook_active` when
// it has already continued a turn because of a stop hook. Blocking again on
// that pass loops the session against a failure it may not be able to fix, and
// one forced correction is the mechanism — a loop is a broken session.
//
// It blocks on a broken store whether or not this turn broke it. A store that
// does not parse breaks every tool that reads it, and there is no state here to
// tell whose fault it was. The refusal names each problem, so the fix is the
// obvious next move rather than a search.
//
// Its refusal path is exercised by `npm test`, not asserted. See test/refusal.mjs.

import { stat } from "node:fs/promises";
import { join } from "node:path";
import { readHookPayload } from "../lib/hook.mjs";
import { load, resolveRoot, isAdopted } from "../lib/store.mjs";
import { validate } from "../lib/validate.mjs";
import { WORKSPACE_FILE } from "../lib/workspace.mjs";
import { loadProject, validateProject } from "../lib/project.mjs";

const MAX_PROBLEMS = 20;

/**
 * Where the store is, from where the session is standing.
 *
 * A session on a client project is opened at the project root, not inside one of
 * its repositories — which, before the store moved up here, meant `resolveRoot`
 * walked past the whole project and this hook silently guarded nothing. The one
 * place the check was most needed was the one place it never ran.
 */
async function scope(cwd) {
  let atProjectRoot = false;
  try {
    await stat(join(cwd, WORKSPACE_FILE));
    atProjectRoot = true;
  } catch {
    // Not a project root. Only the probe is caught here — a project that fails
    // to load must reach the outer handler, not be quietly downgraded into a
    // repository check that would pass for the wrong reason.
  }

  if (atProjectRoot) {
    const project = await loadProject(cwd);
    return { problems: await validateProject(project), where: `${project.config?.name ?? cwd}/` };
  }

  const root = await resolveRoot(cwd);
  const store = await load(root);

  // A repository that has not adopted spring-java-agent-kit is not a repository with a
  // broken store, and blocking its turns would be this tool taxing work it was
  // never invited to. See `isAdopted`.
  if (!isAdopted(store)) return null;
  return { problems: await validate(store), where: `${store.store}/` };
}

async function main() {
  const payload = await readHookPayload();
  if (payload === null) return;

  if (payload?.stop_hook_active) return;

  const found = await scope(payload?.cwd ?? process.cwd());
  if (found === null) return;

  const { problems, where } = found;
  if (problems.length === 0) return;

  const shown = problems.slice(0, MAX_PROBLEMS);
  const over = problems.length - shown.length;

  const reason = [
    `spring-java-agent-kit: ${problems.length} record problem${problems.length === 1 ? "" : "s"} in ${where}`,
    "",
    shown.map((p) => `  ${p}`).join("\n"),
    ...(over > 0 ? ["", `  ... and ${over} more — run the check to see them all.`] : []),
    "",
    "R0001: a record that does not pass the check does not land. Every tool " +
      "here reads through the same loader, so a record that fails this is a " +
      "record no tool can use. Fix them, then `npm run check` to confirm.",
  ].join("\n");

  process.stdout.write(JSON.stringify({ decision: "block", reason }) + "\n");
}

try {
  await main();
} catch {
  // A clean stop. A broken hook must never take the session with it, and this
  // one cannot fail open into anything worse than the check not having run.
}
process.exit(0);
