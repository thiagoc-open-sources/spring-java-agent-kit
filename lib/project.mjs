// The project as one thing — every member repository's records, read together.
//
// **This is what the workspace root was missing.** Standing at the root of a
// project that had just adopted its repositories, the check answered
// *no store in this directory — this repository has not adopted spring-java-agent-kit*.
// Both halves of that were true and the pair was still wrong: the root is not a
// repository, and the check only knew how to look for one. Now the project's
// store is at the root, so the directory the user is in is exactly the one
// that can answer, and this is the loader that answers from it.
//
// **A member that has not adopted is skipped, not reported.** A project can name
// many repositories where a few carry work, and calling the rest
// broken would be the tool taxing repositories it was never invited into — the
// same line `isAdopted` draws for a single repository, drawn once more here.

import { stat } from "node:fs/promises";
import { join } from "node:path";
import { load, isAdopted, resolveRoot, PROJECT_LABEL } from "./store.mjs";
import { validate } from "./validate.mjs";
import { WORKSPACE_FILE, readWorkspace, members, loadWork } from "./workspace.mjs";
import { validateWork, contradictWork, danglingTouches } from "./work.mjs";

/**
 * Every adopted member's store, plus the project's tickets.
 *
 * `named` is what the workspace file lists; `stores` is the subset that has
 * actually adopted. The difference between the two is a fact worth printing —
 * a project that names many repositories and has given a few of them a
 * store is a deployment working as intended, and the check should say so rather
 * than leave the rest looking like an oversight.
 */
export async function loadProject(root) {
  const config = await readWorkspace(root);
  const named = members(config);

  const stores = [];
  for (const name of named) {
    const store = await load(join(root, name));
    if (isAdopted(store)) stores.push({ name, store });
  }

  return { root, config, named, stores, work: await loadWork(root) };
}

/**
 * Everything wrong across the project, as sentences.
 *
 * Same contract as `validate` and `validateWork` — a flat list, empty when
 * sound — so the check binary and the Stop hook refuse on the same evidence at
 * the project level that they already do at the repository level.
 *
 * Each problem carries the member it came from. A store partitioned by
 * repository has the same `F0001` in several of them by design, and a bare
 * filename would leave the reader guessing which one failed.
 */
export async function validateProject(project) {
  const problems = [];
  for (const { name, store } of project.stores) {
    for (const p of await validate(store)) problems.push(`${name}: ${p}`);
  }

  const workspace = { root: project.root, members: project.named };
  problems.push(...validateWork(workspace, project.work));
  return problems;
}

/** The non-blocking half — evidence, never a refusal. D0005's line. */
export async function noteProject(project) {
  const workspace = { root: project.root, members: project.named };
  return [
    ...(await contradictWork(workspace, project.work)),
    ...(await danglingTouches(workspace, project.work)),
  ];
}

/** How many records the project holds, across every adopted member. */
export function recordCount(project) {
  return project.stores.reduce((n, m) => n + m.store.records.length, 0);
}

/**
 * The project as **one store**, which is what the fan-out actually is.
 *
 * A `repo` argument on every tool is a required routing
 * parameter dressed as an optional one, and a parameter an agent chooses is a
 * parameter an agent gets wrong. The answer is to stop asking. A record's
 * repository is **derived from the path** — every touchpoint, every rule glob
 * and every record path is rewritten project-relative, `orders-api/src/X.java`,
 * so the member falls out of the path itself.
 *
 * What that buys is that nothing downstream changes. `contextForPath`,
 * `coveredDirs`, `unclaimed` and `propose` all read `store.repo` and
 * `store.records` and nothing else, so a store-shaped object with
 * project-relative paths is one they already know how to read. The fan-out is a
 * loader, not six new code paths.
 *
 * **Seams are left alone.** A touchpoint with an `owner` names something in
 * another repository and never matches a local path; prefixing it would make it
 * look like a mapped point, which is the exact distinction D0003's seam
 * amendment exists to hold.
 *
 * **Validation does not run through here.** `validateProject` reads each member
 * as its own store, because a touchpoint's existence, a record's id uniqueness
 * and a store's missing directories are all facts about one repository. This is
 * the read model; that is the judgement.
 */
export async function loadProjectStore(root) {
  const config = await readWorkspace(root);
  const named = members(config);

  const records = [];
  const unreadable = [];
  const gitRoots = [];
  const adopted = [];

  for (const name of named) {
    const dir = join(root, name);
    const store = await load(dir);
    if (!isAdopted(store)) continue;
    adopted.push(name);
    gitRoots.push({ prefix: `${name}/`, dir });

    for (const rec of store.records) records.push(prefixRecord(rec, name));
    for (const u of store.unreadable) unreadable.push({ ...u, path: `${name}/${u.path}`, repo: name });
  }

  return {
    repo: root,
    project: true,
    store: PROJECT_LABEL,
    config: {},
    members: adopted,
    named,
    gitRoots,
    records,
    unreadable,
    missingDirs: [],
  };
}

/** One record, rewritten so every path it carries is project-relative. */
function prefixRecord(rec, repo) {
  const data = { ...rec.data };

  if (Array.isArray(data.touchpoints)) {
    data.touchpoints = data.touchpoints.map((tp) => {
      if (tp === null || typeof tp !== "object") return tp;
      if (tp.owner) return tp; // a seam names another repository; it is not a local path
      return typeof tp.where === "string" ? { ...tp, where: `${repo}/${tp.where}` } : tp;
    });
  }

  if (Array.isArray(data.applies_to)) {
    data.applies_to = data.applies_to.map((g) => (typeof g === "string" ? `${repo}/${g}` : g));
  }

  return { ...rec, data, repo, path: `${repo}/${rec.path}` };
}

/**
 * The store for wherever you are standing — a repository, or a project read as
 * one store.
 *
 * Every path-shaped entry point goes through this, so *the tool answers for
 * where you ran it* is one rule with one implementation rather than a check each
 * binary remembers to make. Forgetting it is not a crash: it is a store with no
 * records, answering "nothing claims this file" to every question.
 */
export async function loadHere(root = null) {
  const here = root ?? (await resolveRoot());
  return (await exists(join(here, WORKSPACE_FILE))) ? loadProjectStore(here) : load(here);
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
