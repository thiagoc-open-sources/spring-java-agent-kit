#!/usr/bin/env node
// Deployment, run as a real process against real repositories.
//
// This is the one piece here that writes into somebody else's project, and the
// two things it must never do are the two things it is hardest to notice: lose
// a setting that was already there, and add a hook twice. Both are asserted.
//
// `--dry-run` is asserted to write nothing at all, because a preview that
// half-applies is worse than no preview.
//
//   npm run test:init

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const here = fileURLToPath(new URL(".", import.meta.url));
const INIT = join(here, "..", "bin", "init.mjs");

let failures = 0;
function assert(ok, what) {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${what}`);
  if (!ok) failures++;
}

const init = (cwd, ...args) => run(process.execPath, [INIT, ...args], { cwd });
const read = async (path) => {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
};
// `read` cannot answer for a directory — readFile throws EISDIR — so anything
// asking about one goes through readdir instead.
const exists = async (path) => (await read(path)) !== null;
const dirExists = async (path) => {
  try {
    await readdir(path);
    return true;
  } catch {
    return false;
  }
};

// The server is launched by its bin, never through `npx`: an npm boot on every
// launch is what made it miss the client's connection timeout at session start.
const launchesDirectly = (config) => {
  const entry = config?.mcpServers?.["spring-java-agent-kit"];
  const line = entry ? [entry.command, ...(entry.args ?? [])] : [];
  return line.includes("sjak-mcp") && !line.includes("npx");
};
const allCommands = (settings) =>
  Object.values(settings.hooks ?? {})
    .flat()
    .flatMap((g) => (g.hooks ?? []).map((h) => h.command));

const root = await mkdtemp(join(tmpdir(), "sjak-init-"));
try {
  const repos = ["repo-a", "repo-b", "repo-c"];
  for (const repo of repos) {
    const cwd = join(root, repo);
    await mkdir(cwd, { recursive: true });
    await run("git", ["init", "-q", "-b", "main", "."], { cwd });
    // A touchpoint has to resolve to a real file, so every repository gets one.
    await writeFile(join(cwd, "README.md"), repo + String.fromCharCode(10), "utf8");
  }
  // A directory that is not a repository, and must not become a member.
  await mkdir(join(root, "notes"), { recursive: true });
  // A repository one folder down. A one-level scan misses these, and
  // a workspace that omits a member refuses its records somewhere else.
  await mkdir(join(root, "group", "nested-repo"), { recursive: true });
  await run("git", ["init", "-q", "-b", "main", "."], { cwd: join(root, "group", "nested-repo") });
  await writeFile(join(root, "group", "nested-repo", "README.md"), "nested\n", "utf8");

  // 1 — the dry run changes nothing.
  const dry = await init(root, "--workspace", "--dry-run");
  assert(dry.stdout.includes("would write spring-java-agent-kit.workspace.json"), "the dry run says what it would write");
  assert(!(await exists(join(root, "spring-java-agent-kit.workspace.json"))), "and writes no workspace file");
  assert(!(await exists(join(root, "repo-a", ".claude", "settings.json"))), "and no settings anywhere");
  assert(!(await exists(join(root, ".claude", "settings.json"))), "not at the project root either");
  assert(!(await exists(join(root, ".mcp.json"))), "and no MCP registration");
  assert(!(await dirExists(join(root, "spring-java-agent-kit"))), "and no project store");
  assert((await readdir(root)).sort().join(",") === "group,notes,repo-a,repo-b,repo-c", "and creates no directories");

  // 2 — one command adopts the project and every repository in it.
  const first = await init(root, "--workspace");
  const config = JSON.parse(await read(join(root, "spring-java-agent-kit.workspace.json")));
  assert(config.repos.join(",") === "group/nested-repo,repo-a,repo-b,repo-c", "every git repository becomes a member, nested ones included");
  assert(!config.repos.includes("notes"), "and a plain directory does not");
  assert(!config.repos.includes("group"), "the folder holding a repository is not itself a member");
  const nestedPointer = JSON.parse(await read(join(root, "group", "nested-repo", "spring-java-agent-kit.json")));
  assert(
    nestedPointer.store === "../../spring-java-agent-kit/knowledge/group/nested-repo",
    "a nested member climbs one level per segment to reach the project store",
  );
  assert(
    await dirExists(join(root, "spring-java-agent-kit", "knowledge", "group", "nested-repo", "rules")),
    "and its partition is nested to match",
  );
  assert(await dirExists(join(root, "spring-java-agent-kit", "work", "archive")), "work/ and its archive exist");

  // The templates. Until 28 Aug they shipped in this repository and reached no
  // adopted project at all — so the six stages and the steps under each of them
  // existed only in the source tree of the tool, and every session was expected
  // to follow a shape it had no way to read.
  const workTemplate = await read(join(root, "spring-java-agent-kit", "templates", "work.md"));
  assert(workTemplate !== null, "the work template reaches the project");
  assert(
    workTemplate.includes("## Solutioning") && workTemplate.includes("## Release"),
    "carrying the six sections the check requires",
  );
  assert(
    await exists(join(root, "spring-java-agent-kit", "templates", "decision.md")),
    "and the record templates land beside it, once at the project rather than once per member",
  );
  assert(
    !(await dirExists(join(root, "repo-a", "templates"))),
    "no member gets its own copy — a copy per member is that many things to keep in step",
  );
  assert(first.stdout.includes("4 repositories adopted"), "and it reports the whole deployment");

  for (const repo of repos) {
    const settings = JSON.parse(await read(join(root, repo, ".claude", "settings.json")));
    const commands = Object.values(settings.hooks)
      .flat()
      .flatMap((g) => g.hooks.map((h) => h.command));
    assert(
      ["hook-edit", "hook-check", "hook-record", "hook-session"].every((h) =>
        commands.some((c) => c.includes(h)),
      ),
      `${repo}: every hook is wired`,
    );
    assert(settings.mcpServers === undefined, `${repo}: settings.json carries no MCP block — nothing reads one there`);
    const mcp = JSON.parse(await read(join(root, repo, ".mcp.json")));
    assert(launchesDirectly(mcp), `${repo}: the MCP server is registered in .mcp.json, launched without npx`);
    assert(
      (await readdir(join(root, "spring-java-agent-kit", "knowledge", repo))).sort().join(",") === "decisions,functionalities,rules",
      `${repo}: its partition of the project store exists`,
    );
    assert(!(await dirExists(join(root, repo, "knowledge"))), `${repo}: and nothing is written beside its code`);
    const pointer = JSON.parse(await read(join(root, repo, "spring-java-agent-kit.json")));
    assert(pointer.store === `../spring-java-agent-kit/knowledge/${repo}`, `${repo}: its config points at that partition`);
  }

  // 2a — the project root is wired. The session the user actually opens is the
  // one at the project root, so settings only in the members is a deployment
  // that reports success and delivers nothing.
  const rootSettings = JSON.parse(await read(join(root, ".claude", "settings.json")));
  const rootCommands = Object.values(rootSettings.hooks)
    .flat()
    .flatMap((g) => g.hooks.map((h) => h.command));
  assert(
    ["hook-edit", "hook-check", "hook-record", "hook-session"].every((h) => rootCommands.some((c) => c.includes(h))),
    "the project root carries every hook",
  );
  const rootMcp = JSON.parse(await read(join(root, ".mcp.json")));
  assert(launchesDirectly(rootMcp), "and the MCP server, in .mcp.json where the harness reads it");
  assert(rootSettings.mcpServers === undefined, "and not in settings.json, where it was silently ignored");

  // 2b — the partition is what the tools read. A record written into one member's
  // partition is that member's record and no other's, which is the whole of what
  // survives from D0003 and the reason the folder could move at all.
  await writeFile(
    join(root, "spring-java-agent-kit", "knowledge", "repo-a", "functionalities", "F0001.md"),
    "---\nkind: functionality\nid: F0001\nstatus: active\nname: Only repo-a has this\n" +
      "coverage:\n  state: partial\n  date: 2026-08-27\n" +
      "touchpoints:\n  - where: README.md\n    role: the one file this repository has\n---\n\nbody\n",
    "utf8",
  );
  const scoped = await run(process.execPath, [join(here, "..", "bin", "check.mjs")], { cwd: join(root, "repo-a") });
  assert(scoped.stdout.includes("1 record ok"), "a member reads its own partition through its config");
  const other = await run(process.execPath, [join(here, "..", "bin", "check.mjs")], { cwd: join(root, "repo-b") });
  assert(other.stdout.includes("0 records ok"), "and not its neighbour's");

  // 2c — the project root is where the user runs it; it used to say nothing was
  // adopted. It now answers for every member at once.
  const project = await run(process.execPath, [join(here, "..", "bin", "check.mjs")], { cwd: root });
  assert(!project.stdout.includes("has not adopted"), "the project root no longer calls itself an unadopted repository");
  assert(project.stdout.includes("1 record ok across 4 of 4 repositories"), "it reports across the whole project");

  // 3 — idempotence. The second run must add nothing.
  const before = await read(join(root, "repo-a", ".claude", "settings.json"));
  const second = await init(root, "--workspace");
  const after = await read(join(root, "repo-a", ".claude", "settings.json"));
  assert(before === after, "a second run changes nothing");
  assert(second.stdout.includes("already carries every hook"), "and says so rather than working silently");
  assert(second.stdout.includes("spring-java-agent-kit.workspace.json already exists"), "the workspace file is left alone");

  // 4 — it never loses what was already there.
  const custom = { permissions: { allow: ["Bash(ls:*)"] }, hooks: { Stop: [{ hooks: [{ type: "command", command: "echo mine" }] }] } };
  await mkdir(join(root, "repo-b", ".claude"), { recursive: true });
  await writeFile(join(root, "repo-b", ".claude", "settings.json"), JSON.stringify(custom), "utf8");
  await init(join(root, "repo-b"));
  const merged = JSON.parse(await read(join(root, "repo-b", ".claude", "settings.json")));
  assert(merged.permissions.allow[0] === "Bash(ls:*)", "an unrelated key survives");
  assert(
    merged.hooks.Stop.some((g) => g.hooks.some((h) => h.command === "echo mine")),
    "and so does somebody else's hook on the same event",
  );
  assert(
    merged.hooks.Stop.some((g) => g.hooks.some((h) => h.command.includes("hook-check"))),
    "while ours is added beside it",
  );

  // 5 — a settings file that cannot be parsed is reported, never rewritten.
  await writeFile(join(root, "repo-c", ".claude", "settings.json"), "{ not json", "utf8");
  const broken = await init(join(root, "repo-c"));
  assert(broken.stdout.includes("is not valid JSON"), "an unparseable settings file is reported");
  assert((await read(join(root, "repo-c", ".claude", "settings.json"))) === "{ not json", "and left exactly as it was");

  // 6 — --repos narrows what is adopted without narrowing the project. A large project
  // names many repositories and a month of work touches a few; the rest
  // should not get six hooks apiece and an empty store.
  const narrow = await mkdtemp(join(tmpdir(), "sjak-init-narrow-"));
  for (const repo of ["wanted", "unwanted"]) {
    await mkdir(join(narrow, repo), { recursive: true });
    await run("git", ["init", "-q", "-b", "main", "."], { cwd: join(narrow, repo) });
  }
  // Build output and a frontend's dependencies are never searched for members,
  // even when something inside them carries a .git.
  for (const skipped of ["target/stray", "build/stray", "node_modules/stray"]) {
    await mkdir(join(narrow, skipped), { recursive: true });
    await run("git", ["init", "-q", "."], { cwd: join(narrow, skipped) });
  }
  const picked = await init(narrow, "--workspace", "--repos", "wanted,typo");
  const narrowConfig = JSON.parse(await read(join(narrow, "spring-java-agent-kit.workspace.json")));
  assert(narrowConfig.repos.join(",") === "unwanted,wanted", "the project still names every repository it found, and none under target, build or node_modules");
  assert(await dirExists(join(narrow, "spring-java-agent-kit", "knowledge", "wanted")), "the named repository is adopted");
  assert(!(await dirExists(join(narrow, "spring-java-agent-kit", "knowledge", "unwanted"))), "and the others are left alone");
  assert(!(await exists(join(narrow, "unwanted", ".claude", "settings.json"))), "including their settings");
  assert(picked.stdout.includes("--repos names typo, which is not a repository here"), "a typo in --repos is reported, not silently ignored");
  assert(picked.stdout.includes("1 named by the project and left alone"), "and the count it held back is stated");
  const narrowCheck = await run(process.execPath, [join(here, "..", "bin", "check.mjs")], { cwd: narrow });
  assert(narrowCheck.stdout.includes("1 of 2 repositories"), "the check says how much of the project has adopted");
  await rm(narrow, { recursive: true, force: true });

  // 6a — no hook is launched through npx.
  assert(
    !allCommands(JSON.parse(await read(join(root, "repo-a", ".claude", "settings.json")))).some((c) => c.startsWith("npx ")),
    "no hook is launched through npx",
  );

  // 6b — an entry already in .mcp.json under our name is somebody's decision
  // and stays, while another server in the same file is untouched.
  const handWritten = await mkdtemp(join(tmpdir(), "sjak-init-hand-"));
  await run("git", ["init", "-q", "."], { cwd: handWritten });
  const custom2 = { mcpServers: { "spring-java-agent-kit": { command: "node", args: ["/somewhere/mcp.mjs"] }, other: { command: "other-mcp", args: [] } } };
  await writeFile(join(handWritten, ".mcp.json"), JSON.stringify(custom2), "utf8");
  const kept = await init(handWritten);
  const keptMcp = JSON.parse(await read(join(handWritten, ".mcp.json")));
  assert(keptMcp.mcpServers["spring-java-agent-kit"].command === "node", "a hand-written spring-java-agent-kit entry is somebody's decision and stays");
  assert(keptMcp.mcpServers.other.command === "other-mcp", "and another server in the same file is untouched");
  assert(kept.stdout.includes("already registers spring-java-agent-kit"), "and it says so");
  await rm(handWritten, { recursive: true, force: true });

  // 7 — --project-only stops at the project.
  const bare = await mkdtemp(join(tmpdir(), "sjak-init-bare-"));
  await mkdir(join(bare, "repo-x"), { recursive: true });
  await run("git", ["init", "-q", "."], { cwd: join(bare, "repo-x") });
  await init(bare, "--workspace", "--project-only");
  assert(await exists(join(bare, "spring-java-agent-kit.workspace.json")), "--project-only still writes the workspace");
  assert(!(await exists(join(bare, "repo-x", ".claude", "settings.json"))), "and adopts nothing");
  await rm(bare, { recursive: true, force: true });
} finally {
  await rm(root, { recursive: true, force: true });
}

console.log(failures === 0 ? "\ninit holds.\n" : `\n${failures} assertions failed.\n`);
process.exit(failures === 0 ? 0 : 1);
