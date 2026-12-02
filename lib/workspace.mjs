// The workspace — a project, and the repositories it is built from.
//
// A ticket has no single home. Its change map can name several codebases in its
// header; its task plan lists codebases per task. Filing that under one of them
// would be a choice with no reason behind it, and filing a copy under each would
// be several records that drift. So work lives at the project.
//
// **Knowledge lives there too, since 27 Aug 2026 — D0003 amended.** The store
// used to sit inside each repository it described, which bought one thing: the
// record changing in the same pull request as the code. That property is only
// available in a repository you can commit to. Across a client project it is
// not, and paying for it there buys a store per repository, scattered through someone
// else's code and nothing else. So a project keeps **one** store, partitioned by
// the repository each record belongs to:
//
//   acme/
//     spring-java-agent-kit.workspace.json          { "name": "acme", "repos": [...] }
//     spring-java-agent-kit/
//       knowledge/orders-api/                functionalities, decisions, rules
//       knowledge/shared-lib/
//       work/                             one record per ticket
//       work/archive/                     the same records, once done
//     orders-api/spring-java-agent-kit.json            { "store": "../spring-java-agent-kit/knowledge/orders-api" }
//     shared-lib/spring-java-agent-kit.json
//
// **The partition is the part that matters, not the folder.** A record still
// belongs to exactly one repository, and `context_for_path`, the edit hook and
// the unclaimed check all read that attribution rather than the record's
// location. Keeping it means the store can move back into the repositories, a
// directory at a time, the day that becomes possible. Flattening it into one
// undifferentiated pile is the version that could not be undone.
//
// **Single-repository layout is unchanged and is still the default.** A repo
// you own keeps `knowledge/` inside it and keeps the same-pull-request property
// — `spring-java-agent-kit` itself is deployed that way, which is where the CI Action goes
// on earning its place. The `store` key in `spring-java-agent-kit.json` is what selects
// between the two, and it was built on 25 Aug as a cheap-now hook against
// exactly this.

import { readFile, readdir } from "node:fs/promises";
import { stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parse } from "yaml";
import { splitFrontmatter, posix } from "./store.mjs";

export const WORKSPACE_FILE = "spring-java-agent-kit.workspace.json";

/** The one folder a project keeps everything in. */
export const PROJECT_DIR = "spring-java-agent-kit";
export const KNOWLEDGE_DIR = "knowledge";
export const WORK_DIR = `${PROJECT_DIR}/work`;
export const ARCHIVE_DIR = "archive";

/**
 * Where a member repository's records live, as the member's own config states
 * it — relative, POSIX, and pointing back up out of the repository.
 *
 * Relative rather than absolute because a project gets cloned to a different
 * path on every machine, and an absolute store path would make
 * `spring-java-agent-kit.json` a file that only works on the laptop that wrote it.
 */
export function memberStorePath(repo) {
  // One `..` per path segment of the member's name. A member nested a folder
  // down — `group/nested-repo` — sits two levels below the project,
  // so a single `..` would point its store at a directory that does not exist
  // and the repository would read as never adopted.
  const up = "../".repeat(repo.split("/").length);
  return `${up}${PROJECT_DIR}/${KNOWLEDGE_DIR}/${repo}`;
}

/** The same partition, absolute, from the workspace root. */
export function memberStoreDir(root, repo) {
  return join(root, PROJECT_DIR, KNOWLEDGE_DIR, repo);
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * The workspace this directory belongs to, or `null`.
 *
 * Walks up, like the repository root does, so every tool works from anywhere
 * inside a member repository without being told where the project is. `null` is
 * an ordinary answer: a repository not inside a workspace is the normal case,
 * and everything except work still functions there.
 */
export async function resolveWorkspace(start = process.cwd()) {
  let dir = resolve(start);
  for (;;) {
    if (await exists(join(dir, WORKSPACE_FILE))) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** The workspace config, or an empty object. Never throws — the check reports. */
export async function readWorkspace(root) {
  try {
    const config = JSON.parse(await readFile(join(root, WORKSPACE_FILE), "utf8"));
    return config !== null && typeof config === "object" ? config : {};
  } catch {
    return {};
  }
}

/** Member repository names, in the order the workspace lists them. */
export function members(config) {
  const repos = config?.repos;
  return Array.isArray(repos) ? repos.filter((r) => typeof r === "string" && r !== "") : [];
}

/**
 * Every work record in the workspace.
 *
 * `archived` is loaded too, and separately: a brief is about what is live, but a
 * question about a ticket does not stop mattering the day it ships.
 */
export async function loadWork(root) {
  const open = await readDir(root, join(root, WORK_DIR), false);
  const archived = await readDir(root, join(root, WORK_DIR, ARCHIVE_DIR), true);
  return { root, open: open.records, archived: archived.records, unreadable: [...open.unreadable, ...archived.unreadable] };
}

async function readDir(root, dir, archived) {
  const records = [];
  const unreadable = [];
  let files;
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
  } catch {
    return { records, unreadable };
  }

  for (const file of files) {
    const path = posix(join(dir, file).slice(root.length + 1));
    const raw = await readFile(join(dir, file), "utf8");
    const split = splitFrontmatter(raw);
    if (split === null) {
      unreadable.push({ path, why: "no frontmatter — a record opens with --- on line 1" });
      continue;
    }
    let data;
    try {
      data = parse(split.frontmatter);
    } catch (err) {
      unreadable.push({ path, why: `frontmatter is not valid YAML — ${err.message.split("\n")[0]}` });
      continue;
    }
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      unreadable.push({ path, why: "frontmatter is empty" });
      continue;
    }
    records.push({ kind: "work", path, data, body: split.body, id: data?.id, name: data?.name, archived });
  }

  return { records, unreadable };
}
