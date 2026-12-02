#!/usr/bin/env node
// Validates every record in the store, and the project's tickets if there are
// any. Exits non-zero when any fails, so a hook can block on it and CI can fail
// on it.
//
// Thin by design: loading lives in lib/store.mjs and lib/workspace.mjs, the
// rules live in lib/validate.mjs and lib/work.mjs, so the tools and this check
// can never disagree about what a valid record is.
//
// **Two classes of finding, and only one of them fails.** A record that does not
// parse is corruption — every reader is broken by it, so it exits non-zero. A
// ticket whose stage has run ahead of its branch is evidence, printed and never
// blocking. That is D0005's line, drawn in the same place here as in CI.
//
// **Run at a project root it checks the project.** The directory holding
// `spring-java-agent-kit.workspace.json` is not a repository and never had a store of its
// own to find, which is why it used to answer *this repository has not adopted
// spring-java-agent-kit* immediately after adopting all of them. It now reads every
// member.

import { stat } from "node:fs/promises";
import { join } from "node:path";
import { load, resolveRoot, isAdopted } from "../lib/store.mjs";
import { validate } from "../lib/validate.mjs";
import { WORKSPACE_FILE, resolveWorkspace, readWorkspace, members, loadWork } from "../lib/workspace.mjs";
import { validateWork, contradictWork, danglingTouches } from "../lib/work.mjs";
import { loadProject, validateProject, noteProject, recordCount } from "../lib/project.mjs";

const root = process.argv[2] ?? null;
const here = root ?? process.cwd();

async function isProjectRoot(dir) {
  try {
    await stat(join(dir, WORKSPACE_FILE));
    return true;
  } catch {
    return false;
  }
}

function report(problems, headline, notes) {
  if (problems.length > 0) {
    console.error("spring-java-agent-kit: records did not pass\n");
    for (const p of problems) console.error(`  ${p}`);
    console.error(`\n${problems.length} problem${problems.length === 1 ? "" : "s"}.`);
    process.exit(1);
  }
  console.log(headline);
  if (notes.length > 0) {
    console.log("");
    for (const note of notes) console.log(`  note: ${note}`);
  }
}

if (await isProjectRoot(here)) {
  const project = await loadProject(here);
  const problems = await validateProject(project);
  const notes = await noteProject(project);

  const n = recordCount(project);
  const adopted = project.stores.length;
  const open = project.work.open.length;
  const idle = project.named.length - adopted;

  report(
    problems,
    `spring-java-agent-kit: ${project.config?.name ?? here} — ${n} record${n === 1 ? "" : "s"} ok across ` +
      `${adopted} of ${project.named.length} repositor${project.named.length === 1 ? "y" : "ies"}, ` +
      `${open} open ticket${open === 1 ? "" : "s"}`,
    [
      ...(idle > 0
        ? [
            `${idle} of the repositories this project names ${idle === 1 ? "has" : "have"} not adopted — ` +
              `sjak-init --workspace --repos <names> gives them a store.`,
          ]
        : []),
      ...notes,
    ],
  );
  process.exit(0);
}

const repo = root ?? (await resolveRoot());
const store = await load(repo);

if (!isAdopted(store)) {
  console.log(
    `spring-java-agent-kit: no store in ${repo} — this repository has not adopted spring-java-agent-kit. ` +
      `sjak-init creates one.`,
  );
  process.exit(0);
}

const problems = await validate(store);

const workspaceRoot = await resolveWorkspace(repo);
let workProblems = [];
let notes = [];
let openTickets = null;
if (workspaceRoot !== null) {
  const config = await readWorkspace(workspaceRoot);
  const workspace = { root: workspaceRoot, members: members(config) };
  const work = await loadWork(workspaceRoot);
  workProblems = validateWork(workspace, work);
  notes = [...(await contradictWork(workspace, work)), ...(await danglingTouches(workspace, work))];
  openTickets = work.open.length;
}

const n = store.records.length;
const w = openTickets === null ? "" : `, ${openTickets} open ticket${openTickets === 1 ? "" : "s"}`;
report([...problems, ...workProblems], `spring-java-agent-kit: ${n} record${n === 1 ? "" : "s"} ok${w}`, notes);
