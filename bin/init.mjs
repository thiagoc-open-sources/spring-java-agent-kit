#!/usr/bin/env node
// Deploying spring-java-agent-kit — the per-repository manual steps, done once.
//
//   sjak-init                 adopt the repository this is run in
//   sjak-init --workspace     make this folder a project, and adopt every
//                                    repository in it — the whole deployment
//   sjak-init --workspace --repos a,b,c    adopt only these
//   sjak-init --dry-run       say what would change, touch nothing
//   sjak-init --workspace --project-only   the workspace, and no repositories
//
// **`--workspace` adopts the members it finds.** Splitting that into one command
// per repository was a boundary in the code rather than in the work: by the time
// the workspace file is written the members are already known, and a deployment
// that takes four commands on a three-repository project is a deployment done
// wrongly at least once. Everything it writes is printed, `--dry-run` shows it
// first, and `--project-only` is there for the case where the discovered list is
// not the list you want.
//
// **`--repos` narrows the adoption without narrowing the project.** A large project may have
// many repositories and a month of tickets that touch a few. The workspace
// file still names all of them — that is what the project *is*, and a work
// record naming a repository outside the list is a contradiction worth catching
// — but only the named ones get a store and the hooks. Adopting the rest
// would wire six hooks apiece into repositories that will never hold a
// record.
//
// **In a workspace the store is one folder at the root**, partitioned by
// repository, and each member gets a `spring-java-agent-kit.json` pointing at its own
// partition. D0003 amended 27 Aug: the same-pull-request property that put the
// store inside the repository is only available in a repository you can commit
// to, and a client's is not. `lib/workspace.mjs` carries the reasoning.
//
// **Additive only.** It creates directories, and it merges into
// `.claude/settings.json` without removing a key or replacing a value that is
// already there. A settings file is often untracked, so git cannot undo a
// clobber here — the tool that adopts a repository must never be the tool that
// loses its configuration.
//
// It prints every path it wrote. A deployment step that works silently is one
// nobody can check.

import { mkdir, readFile, writeFile, readdir, stat, copyFile } from "node:fs/promises";
import { join, resolve, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { KINDS, CONFIG_FILE, resolveRoot } from "../lib/store.mjs";
import {
  WORKSPACE_FILE,
  WORK_DIR,
  ARCHIVE_DIR,
  PROJECT_DIR,
  KNOWLEDGE_DIR,
  memberStorePath,
  memberStoreDir,
  resolveWorkspace,
} from "../lib/workspace.mjs";

const args = process.argv.slice(2);
const workspaceMode = args.includes("--workspace");
const projectOnly = args.includes("--project-only");
const dryRun = args.includes("--dry-run");

/** `--repos a,b,c` — the members to adopt, or `null` for all of them. */
function reposArg() {
  const at = args.indexOf("--repos");
  if (at === -1) return null;
  const named = (args[at + 1] ?? "")
    .split(",")
    .map((r) => r.trim())
    .filter((r) => r !== "");
  return named.length > 0 ? named : null;
}

const MCP_FILE = ".mcp.json";

/**
 * **The bins are called directly, never through `npx`.** They are on PATH once
 * installed (`npm install -g .`), and `npx` in front of them bought nothing but
 * an npm boot on every launch. At session start that boot ran three times at
 * once — the server and two SessionStart hooks — and on a busy machine the
 * server sometimes missed the client's connection timeout. A server that misses
 * it is marked failed for the whole session; only a new chat brought it back.
 *
 * Windows needs `cmd /c`: npm installs the bin there as a `.cmd` shim, and a
 * stdio server is spawned without a shell, which cannot run one. Hooks do run
 * through a shell, so they need no wrapper on either platform.
 */
const MCP_ENTRY =
  process.platform === "win32"
    ? { command: "cmd", args: ["/c", "sjak-mcp"] }
    : { command: "sjak-mcp", args: [] };

const HOOKS = {
  PostToolUse: [{ matcher: "Write|Edit|NotebookEdit", command: "sjak-hook-edit" }],
  Stop: [{ command: "sjak-hook-check" }, { command: "sjak-hook-record" }],
  SessionStart: [{ command: "sjak-hook-session" }, { command: "sjak-hook-record" }],
  UserPromptSubmit: [{ command: "sjak-hook-record" }],
};

const PROJECT_STORE_LABEL = `${PROJECT_DIR}/${KNOWLEDGE_DIR}`;

/**
 * The record templates, and where an adopted project gets them.
 *
 * **They shipped in this repository and reached nobody.** Until now `init`
 * copied directories, a config, the hooks and the server, and no template — so
 * `templates/work.md`, which is where the six stages and the steps under each
 * of them are actually written, existed only in the `spring-java-agent-kit` source tree.
 * Every session in an adopted project was expected to follow a shape it had no
 * way to read. That is the same failure as the MCP block written where nothing
 * looks: shipped, plausible, and inert.
 *
 * `work.md` is installed **only in a project**, because a repository outside one
 * has nowhere for tickets to live and a template for records that cannot exist
 * is a pointer to nothing.
 *
 * Additive like everything else here: a template already on disk is somebody's
 * edit, and this tool does not get to overwrite it.
 */
const TEMPLATE_SOURCE = fileURLToPath(new URL("../templates/", import.meta.url));
const KNOWLEDGE_TEMPLATES = ["decision.md", "functionality.md", "rule.md"];
const WORK_TEMPLATE = "work.md";
const TEMPLATE_DIR = "templates";

async function installTemplates(dir, files, label) {
  for (const file of files) {
    const target = join(dir, file);
    if (await exists(target)) {
      note(`${label}${file} already exists — left alone`);
      continue;
    }
    if (!dryRun) {
      await mkdir(dir, { recursive: true });
      await copyFile(join(TEMPLATE_SOURCE, file), target);
    }
    note(`${dryRun ? "would install" : "installed"} ${label}${file}`);
  }
}

const done = [];
const note = (what) => done.push(what);

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function ensureDir(path, label) {
  if (await exists(path)) return;
  if (!dryRun) await mkdir(path, { recursive: true });
  note(`${dryRun ? "would create" : "created"} ${label}`);
}

/** Merge the hooks and the server in, without touching anything already there. */
async function wireSettings(root) {
  const dir = join(root, ".claude");
  const file = join(dir, "settings.json");

  let settings = {};
  if (await exists(file)) {
    try {
      settings = JSON.parse(await readFile(file, "utf8")) ?? {};
    } catch {
      note(`!! ${file} is not valid JSON — left alone. Wire it by hand.`);
      return;
    }
  }

  let changed = false;
  settings.hooks ??= {};
  for (const [event, entries] of Object.entries(HOOKS)) {
    settings.hooks[event] ??= [];
    for (const entry of entries) {
      const already = settings.hooks[event].some((group) =>
        (group?.hooks ?? []).some((h) => h?.command === entry.command),
      );
      if (already) continue;
      settings.hooks[event].push({
        ...(entry.matcher ? { matcher: entry.matcher } : {}),
        hooks: [{ type: "command", command: entry.command }],
      });
      changed = true;
      note(`${dryRun ? "would wire" : "wired"} ${entry.command} on ${event}`);
    }
  }

  if (!changed) {
    note("settings.json already carries every hook — nothing to do");
    return;
  }
  if (dryRun) return;
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(settings, null, 2) + "\n", "utf8");
}

/**
 * Register the MCP server where the harness actually looks — `.mcp.json`.
 *
 * **This is the file, and `.claude/settings.json` is not.** Claude Code reads
 * server *definitions* from `.mcp.json` at the project root or from
 * `~/.claude.json`; `settings.json` carries only the keys that toggle servers
 * already defined elsewhere — `enableAllProjectMcpServers` and the two
 * enabled/disabled lists. An `mcpServers` block written into `settings.json` is
 * not an error and not a warning. It is silently ignored.
 *
 * **That is what made this invisible for two days.** `hooks` is a valid
 * `settings.json` key, so all four hooks in the same file loaded and ran — the
 * session brief arrived, the check blocked, the recorder wrote. Ten lines below
 * them the server block was dropped. Every repository `init` had ever adopted
 * carried a working half and a dead half of the same write, and the working half
 * is what made the dead half look installed.
 *
 * Merged like everything else here: an existing `.mcp.json` keeps every server
 * in it, and one already named `spring-java-agent-kit` is somebody's decision, not ours.
 */
async function wireMcp(root) {
  const file = join(root, MCP_FILE);
  let config = {};
  if (await exists(file)) {
    try {
      config = JSON.parse(await readFile(file, "utf8")) ?? {};
    } catch {
      note(`!! ${MCP_FILE} is not valid JSON — left alone. Add the server by hand.`);
      return;
    }
  }
  config.mcpServers ??= {};
  if (config.mcpServers["spring-java-agent-kit"]) {
    note(`${MCP_FILE} already registers spring-java-agent-kit — left alone`);
    return;
  }
  config.mcpServers["spring-java-agent-kit"] = MCP_ENTRY;
  note(`${dryRun ? "would register" : "registered"} the MCP server in ${MCP_FILE}`);
  if (dryRun) return;
  await writeFile(file, JSON.stringify(config, null, 2) + "\n", "utf8");
}

/**
 * Point a member repository at its partition of the project store.
 *
 * Merged, never overwritten, and the same rule as the settings file: a `store`
 * already there is somebody's decision, and this tool does not get to reverse
 * it silently.
 */
async function pointAtProjectStore(root, repo) {
  const file = join(root, CONFIG_FILE);
  let config = {};
  if (await exists(file)) {
    try {
      config = JSON.parse(await readFile(file, "utf8")) ?? {};
    } catch {
      note(`!! ${repo}/${CONFIG_FILE} is not valid JSON — left alone. Point it at the store by hand.`);
      return;
    }
  }
  if (typeof config.store === "string" && config.store !== "") {
    note(`${CONFIG_FILE} already names a store (${config.store}) — left alone`);
    return;
  }
  config.store = memberStorePath(repo);
  note(`${dryRun ? "would point" : "pointed"} ${CONFIG_FILE} at ${config.store}`);
  if (dryRun) return;
  await writeFile(file, JSON.stringify(config, null, 2) + "\n", "utf8");
}

/** A repository's own store and its wiring — the single-repository layout. */
async function adoptRepo(root) {
  for (const spec of Object.values(KINDS)) {
    await ensureDir(join(root, "knowledge", spec.dir), `knowledge/${spec.dir}/`);
  }
  await installTemplates(
    join(root, "knowledge", TEMPLATE_DIR),
    KNOWLEDGE_TEMPLATES,
    `knowledge/${TEMPLATE_DIR}/`,
  );
  await wireSettings(root);
  await wireMcp(root);
}

/** A member of a project: a partition at the root, a pointer, and the wiring. */
async function adoptMember(projectRoot, repo) {
  const store = memberStoreDir(projectRoot, repo);
  for (const spec of Object.values(KINDS)) {
    await ensureDir(join(store, spec.dir), `${PROJECT_STORE_LABEL}/${repo}/${spec.dir}/`);
  }
  await pointAtProjectStore(join(projectRoot, repo), repo);
  await wireSettings(join(projectRoot, repo));
  await wireMcp(join(projectRoot, repo));
}

/**
 * Git repositories inside the project — its members, discovered.
 *
 * **It descends.** A one-level scan is what discovery first used,
 * and it missed repositories nested one folder down — `group/nested-repo`, for
 * example. A workspace that silently omits a member is worse than one that
 * lists too many: `record_write` cannot accept a record for a
 * repository the workspace does not name, so the gap presents as a refusal
 * somewhere else entirely.
 *
 * **It stops at the first repository on each branch.** A `.git` inside a
 * repository is a submodule or a vendored checkout, and neither is a member of
 * this project. Depth is capped so a deep monorepo cannot turn discovery into a
 * filesystem walk, and `node_modules` (a Spring repository may carry a
 * frontend), Maven's `target` and Gradle's `build` are never entered at all.
 *
 * Names are project-relative and slash-separated — `group/nested-repo`
 * — which is the same form every path in a project store already takes.
 */
const MAX_DEPTH = 3;
const SKIP_DIRS = new Set(["node_modules", "target", "build"]);

async function findRepos(root, prefix = "", depth = 0) {
  if (depth >= MAX_DEPTH) return [];
  const found = [];
  let entries;
  try {
    entries = (await readdir(root, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    if (entry.name === PROJECT_DIR) continue; // the project's own store is not a member
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    const dir = join(root, entry.name);
    if (await exists(join(dir, ".git"))) found.push(name);
    else found.push(...(await findRepos(dir, name, depth + 1)));
  }
  return found;
}

const here = resolve(process.cwd());

if (workspaceMode) {
  const file = join(here, WORKSPACE_FILE);
  const repos = await findRepos(here);

  if (await exists(file)) {
    note(`${WORKSPACE_FILE} already exists — left alone`);
  } else {
    const config = { name: basename(here), repos };
    if (!dryRun) await writeFile(file, JSON.stringify(config, null, 2) + "\n", "utf8");
    note(`${dryRun ? "would write" : "wrote"} ${WORKSPACE_FILE} naming ${repos.length} repositor${repos.length === 1 ? "y" : "ies"}: ${repos.join(", ") || "none found"}`);
  }

  await ensureDir(join(here, WORK_DIR), `${WORK_DIR}/`);
  await ensureDir(join(here, WORK_DIR, ARCHIVE_DIR), `${WORK_DIR}/${ARCHIVE_DIR}/`);

  // Once, at the project — not once per member. The store is partitioned by
  // repository but the shape of a record is not, and a copy per member
  // is that many things to keep in step.
  await installTemplates(
    join(here, PROJECT_DIR, TEMPLATE_DIR),
    [...KNOWLEDGE_TEMPLATES, WORK_TEMPLATE],
    `${PROJECT_DIR}/${TEMPLATE_DIR}/`,
  );

  // **The project root gets the wiring too, and this is the one that matters.**
  // A session on a project is opened at the project, so the settings the harness
  // reads are the project's — and wiring only the members left that session with
  // no hooks, no brief and no server at all. It looked like a working
  // deployment: every repository reported adopted, and the session that
  // followed had nothing.
  await wireSettings(here);
  await wireMcp(here);

  // The workspace file names the project; `--repos` names what gets a store.
  // A name that matches no directory is reported rather than silently created:
  // a typo in a deployment flag that quietly adopts nothing is the failure this
  // whole command exists to remove.
  const named = reposArg();
  const unknown = (named ?? []).filter((r) => !repos.includes(r));
  for (const r of unknown) note(`!! --repos names ${r}, which is not a repository here — skipped`);
  const adopting = named === null ? repos : named.filter((r) => repos.includes(r));

  if (!projectOnly) {
    for (const repo of adopting) {
      note(`—— ${repo}`);
      await adoptMember(here, repo);
    }
  }

  console.log(`spring-java-agent-kit: project at ${here}\n`);
  for (const line of done) console.log(`  ${line}`);
  if (projectOnly) {
    console.log(`\n  Next: sjak-init --workspace --repos <names> to give repositories a store and the hooks.`);
  } else if (repos.length === 0) {
    console.log(`\n  No git repositories found beside the workspace file — nothing to adopt yet.`);
  } else {
    const held = repos.length - adopting.length;
    console.log(
      `\n  ${adopting.length} repositor${adopting.length === 1 ? "y" : "ies"} adopted` +
        (held > 0 ? `, ${held} named by the project and left alone` : "") +
        `. The store is ${PROJECT_STORE_LABEL}/ — sjak-check here confirms it.`,
    );
  }
  process.exit(0);
}

const root = await resolveRoot(here);
if (!(await exists(join(root, ".git")))) {
  console.error(
    "spring-java-agent-kit: this is not a git repository. Run it inside one, or " +
      "sjak-init --workspace to make this folder a project.",
  );
  process.exit(2);
}

// Inside a project, a bare `init` adopts this repository **into the project's
// store**, not beside its own code. Doing otherwise would let the two layouts
// exist in one project — a repository whose records the project-level check
// cannot see, which is the single worst outcome available here.
const workspace = await resolveWorkspace(root);
const asMember = workspace !== null && dirname(root) === workspace ? basename(root) : null;

if (asMember === null) await adoptRepo(root);
else await adoptMember(workspace, asMember);

console.log(`spring-java-agent-kit: repository at ${root}\n`);
for (const line of done) console.log(`  ${line}`);
if (workspace === null) {
  console.log(
    `\n  This repository is not inside a project, so tickets have nowhere to live.` +
      `\n  sjak-init --workspace in the folder above adds that.`,
  );
} else if (asMember === null) {
  console.log(
    `\n  Project: ${workspace}` +
      `\n  This repository is nested below the project's members, so it keeps its own store.`,
  );
} else {
  console.log(`\n  Project: ${workspace} — records live in ${PROJECT_STORE_LABEL}/${asMember}/`);
}
