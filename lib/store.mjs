// Loading the record store.
//
// One place reads records off disk, and everything else — the check, the tools,
// the hooks — reads this. Duplicating the parse is how a validator and a reader
// drift until a record passes one and breaks the other.
//
// Law 2: frontmatter goes through a real YAML parser, and the body is never
// parsed at all. It is carried as an opaque string for whoever wants to show it
// to a person.

import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { parse } from "yaml";

/**
 * The three kinds, and what each one owes.
 *
 * `name` is required on all three so that a tool can identify a record without
 * reading its body — law 2 forbids the alternative, since a fenced block in
 * prose can carry anything that looks like a heading. See D0004.
 */
export const KINDS = {
  decision: {
    dir: "decisions",
    required: ["kind", "id", "status", "name", "date"],
    statuses: ["open", "locked", "superseded"],
    idPattern: /^D\d{4,}$/,
  },
  rule: {
    dir: "rules",
    required: ["kind", "id", "status", "name", "applies_to"],
    statuses: ["active", "retired"],
    idPattern: /^R\d{4,}$/,
  },
  functionality: {
    dir: "functionalities",
    required: ["kind", "id", "status", "name", "coverage", "touchpoints"],
    statuses: ["active", "retired"],
    idPattern: /^F\d{4,}$/,
  },
};

export const COVERAGE_STATES = ["partial", "swept"];

/**
 * What a claim rests on. Optional on every kind, and **read by nothing.**
 *
 * `code-derived` was read out of the code; `confirmed` came from a person;
 * `unverified` is an inference nobody has checked. `at:` carries the commit the
 * reading was done at.
 *
 * It is here today because retrofitting it is not the same size of job as
 * adding it. A store of two hundred records gains provenance only by someone
 * re-verifying two hundred records; a store that has carried the field since
 * its first record gains it by a checker learning to read it. So v1 accepts it,
 * refuses a value outside the vocabulary, and stops there — the anchor checker
 * that makes it pay is a later wave and needs a reference-branch concept this
 * tool does not have.
 *
 * **It is not a feature and is not described as one.** A field nothing reads,
 * announced, is a field people fill in for a benefit that does not exist yet.
 */
export const BASIS = ["code-derived", "confirmed", "unverified"];

export const CONFIG_FILE = "spring-java-agent-kit.json";

/** What `store` reads as when the store is a whole project rather than a repo. */
export const PROJECT_LABEL = "the project";

// Duplicated from lib/workspace.mjs, which imports from here — the alternative is
// an import cycle for one string constant.
const WORKSPACE_FILE = "spring-java-agent-kit.workspace.json";
const DEFAULT_STORE = "knowledge";

/**
 * Find the root this store belongs to, walking up from `start`.
 *
 * `spring-java-agent-kit.json` wins over `.git` so a repo can put its store somewhere
 * other than `knowledge/` without anything else being told. That config file is
 * one of v1's cheap-now hooks: it costs nothing today and is what a second store
 * layout would otherwise be a migration for.
 *
 * **A workspace file stops the walk too**, and that is not a nicety. A project
 * root is not a git repository and holds no `spring-java-agent-kit.json` of its own, so
 * without this the walk climbed straight past the project and out to the
 * filesystem root — and a session on a client project is opened at exactly that
 * directory. Everything resolving a root from the working directory, the turn
 * recorder included, was landing outside the project entirely.
 */
export async function resolveRoot(start = process.cwd()) {
  let dir = resolve(start);
  for (;;) {
    if (await exists(join(dir, CONFIG_FILE))) return dir;
    if (await exists(join(dir, ".git"))) return dir;
    if (await exists(join(dir, WORKSPACE_FILE))) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(start);
    dir = up;
  }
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
 * A repo's `spring-java-agent-kit.json`, or an empty object.
 *
 * Never throws. A malformed config is caught by the check; loading must not
 * fail on the path that only wants to read records.
 */
export async function readConfig(root) {
  try {
    const config = JSON.parse(await readFile(join(root, CONFIG_FILE), "utf8"));
    return config !== null && typeof config === "object" ? config : {};
  } catch {
    return {};
  }
}

/** The store directory for a repo, from its config or the default. */
export function storeDir(config) {
  const named = config?.store;
  return typeof named === "string" && named !== "" ? named : DEFAULT_STORE;
}

/**
 * Has this repository adopted spring-java-agent-kit at all?
 *
 * *Not adopted* and *adopted and broken* deserve opposite answers, and until
 * this they were the same answer: `validate` reports each missing store
 * directory as a problem, so a repository that had never heard of this tool
 * failed the check with three problems and — with the hooks wired at user level
 * rather than per project — had its every turn blocked by the `Stop` hook.
 *
 * A store with no directories at all is a repository that has not adopted. One
 * with some is a repository that has, and has lost something.
 */
export function isAdopted(store) {
  if (store.records.length > 0 || store.unreadable.length > 0) return true;
  return store.missingDirs.length < Object.keys(KINDS).length;
}

/** A record as everything downstream sees it. */
function record(kind, path, data, body) {
  return { kind, path, data, body, id: data?.id, name: data?.name };
}

/**
 * Read every record under the store.
 *
 * Returns records that parsed and `unreadable` entries for those that did not.
 * Nothing is validated here beyond what parsing forces: a reader wants whatever
 * is there, and refusing is the check's job, not the loader's.
 */
export async function load(root = null) {
  const repo = root ?? (await resolveRoot());
  const config = await readConfig(repo);
  const store = storeDir(config);

  const records = [];
  const unreadable = [];
  const missingDirs = [];

  for (const [kind, spec] of Object.entries(KINDS)) {
    const dir = join(repo, store, spec.dir);
    let files;
    try {
      files = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
    } catch {
      missingDirs.push(posix(relative(repo, dir)));
      continue;
    }

    for (const file of files) {
      const path = posix(relative(repo, join(dir, file)));
      const raw = await readFile(join(dir, file), "utf8");
      const split = splitFrontmatter(raw);

      if (split === null) {
        unreadable.push({ path, kind, why: "no frontmatter — a record opens with --- on line 1" });
        continue;
      }
      let data;
      try {
        data = parse(split.frontmatter);
      } catch (err) {
        const first = err.message.split("\n")[0];
        unreadable.push({ path, kind, why: `frontmatter is not valid YAML — ${first}` });
        continue;
      }
      if (data === null || typeof data !== "object" || Array.isArray(data)) {
        unreadable.push({ path, kind, why: "frontmatter is empty" });
        continue;
      }
      records.push(record(kind, path, data, split.body));
    }
  }

  // One git root, named the same way a project's several are. Everything that
  // enumerates or greps tracked files reads this, so the single-repository case
  // and the project case are one code path with a list of length one.
  return { repo, store, config, records, unreadable, missingDirs, gitRoots: [{ prefix: "", dir: repo }] };
}

/**
 * Split a record at its frontmatter fence. The body is carried, never parsed.
 *
 * **Any line ending, and no byte-order mark.** Git on Windows checks text out
 * with CRLF by default, and some Windows editors open a UTF-8 file with a BOM.
 * Until 2 Dec 2026 either one made a valid record read as *no frontmatter* —
 * every record in a Windows clone failed the check — and the body handed on
 * carried `\r` into every line-based reader after this one. The second law,
 * applied to line endings: a format the reader can be defeated by is not the
 * format. Normalised here, once, so every caller receives `\n` only.
 */
export function splitFrontmatter(raw) {
  const text = String(raw).replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (!text.startsWith("---\n")) return null;
  const end = text.indexOf("\n---", 3);
  if (end === -1) return null;
  const after = text.indexOf("\n", end + 1);
  return {
    frontmatter: text.slice(4, end + 1),
    body: after === -1 ? "" : text.slice(after + 1),
  };
}

/** Records of one kind, in id order. */
export function ofKind(store, kind) {
  return store.records.filter((r) => r.kind === kind);
}

/** Normalise a filesystem path to the repo-relative, forward-slash form records use. */
export function posix(path) {
  return path.split(sep).join("/");
}

/**
 * Put an arbitrary path into the form touchpoints are written in: repo-relative,
 * forward slashes, no leading `./`. Absolute paths inside the repo are made
 * relative; anything outside it is returned unchanged, and simply matches
 * nothing.
 */
export function toRepoPath(repo, path) {
  const p = posix(path);
  if (p.startsWith("/")) {
    const rel = posix(relative(repo, p));
    return rel.startsWith("..") ? p : rel;
  }
  return p.replace(/^\.\//, "");
}
