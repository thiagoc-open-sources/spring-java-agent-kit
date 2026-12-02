#!/usr/bin/env node
// The MCP surface at a project root — the fan-out, driven the way an agent
// drives it.
//
// The claim under test is that **the repository is derived from the path**. No
// tool takes a `repo` argument to read with; `orders-api/src/Thing.java` says which
// member it belongs to, and the store answers across all of them. `record_write`
// is the one exception, and it names the repository the record *belongs to*.
//
// Two members, each with its own store, its own git history and a file the other
// does not have — so an answer that came from the wrong member is visible rather
// than plausible.
//
//   npm run test:project

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const run = promisify(execFile);
const here = fileURLToPath(new URL(".", import.meta.url));

let failures = 0;
function assert(ok, what) {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${what}`);
  if (!ok) failures++;
}

const fn = (id, name, touchpoints) =>
  `---\nkind: functionality\nid: ${id}\nstatus: active\nname: ${name}\n` +
  `coverage:\n  state: partial\n  date: 2026-08-27\ntouchpoints:\n${touchpoints}---\n\n# ${name}\n`;

const root = await mkdtemp(join(tmpdir(), "spring-java-agent-kit-project-surface-"));
let client;
try {
  // Two members. `alpha` holds a functionality across two of its files; `beta`
  // holds a different one, and a file nothing claims.
  for (const repo of ["alpha", "beta"]) {
    await mkdir(join(root, repo, "src"), { recursive: true });
    await run("git", ["init", "-q", "-b", "main", "."], { cwd: join(root, repo) });
  }
  await writeFile(join(root, "alpha", "src", "Thing.java"), "public class Thing {\n  public int sharedThing() { return 1; }\n}\n");
  await writeFile(join(root, "alpha", "src", "Other.java"), "class Other {\n  int x = new Thing().sharedThing();\n}\n");
  await writeFile(join(root, "beta", "src", "Gate.java"), "public class Gate {}\n");
  await writeFile(join(root, "beta", "src", "Consumer.java"), "class Consumer {\n  int y = client.sharedThing();\n}\n");
  await writeFile(join(root, "beta", "src", "Stray.java"), "// nothing claims this\n");
  for (const repo of ["alpha", "beta"]) {
    const cwd = join(root, repo);
    await run("git", ["add", "-A"], { cwd });
    await run("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qm", "one"], { cwd });
  }

  await run(process.execPath, [join(here, "..", "bin", "init.mjs"), "--workspace"], { cwd: root });

  const store = (repo) => join(root, "spring-java-agent-kit", "knowledge", repo);
  await writeFile(
    join(store("alpha"), "functionalities", "F0001-the-thing.md"),
    fn("F0001", "The thing", "  - where: src/Thing.java\n    role: the thing itself\n  - where: src/Other.java\n    role: its only consumer\n"),
  );
  await writeFile(
    join(store("beta"), "functionalities", "F0001-the-gate.md"),
    fn("F0001", "The gate", "  - where: src/Gate.java\n    role: the gate\n"),
  );

  client = new Client({ name: "spring-java-agent-kit-test", version: "0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(here, "..", "bin", "mcp.mjs"), "--root", root],
    }),
  );

  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    return { text: r.content?.[0]?.text ?? "", data: r.structuredContent };
  };

  // No read tool grew an argument. The surface is the same six.
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  assert(
    JSON.stringify(names) ===
      JSON.stringify(["check", "context_for_path", "record_read", "record_write", "touchpoints_propose", "unclaimed"]),
    "the surface at a project is the same six tools",
  );
  const args = (n) => Object.keys(tools.find((t) => t.name === n)?.inputSchema?.properties ?? {});
  assert(!args("context_for_path").includes("repo"), "context_for_path takes no repo argument");
  assert(!args("unclaimed").includes("repo"), "unclaimed takes no repo argument");
  assert(!args("record_read").includes("repo"), "record_read takes no repo argument");
  assert(args("record_write").includes("repo"), "record_write does — a record belongs to one repository");

  // Both members use the id F0001. That is legal, and it is exactly what a
  // repo-argument design would have had to disambiguate by hand.
  const read = await call("record_read", { kind: "functionality" });
  const got = (read.data?.records ?? []).map((r) => r.name).sort();
  assert(JSON.stringify(got) === JSON.stringify(["The gate", "The thing"]), "record_read reads across every member");
  assert(
    (read.data?.records ?? []).every((r) => typeof r.repo === "string"),
    "and every record says which repository it came from",
  );

  // The path is what selects the member. Same filename shape, different repo.
  const ctx = await call("context_for_path", { paths: ["alpha/src/Thing.java"] });
  assert(ctx.text.includes("The thing"), "context_for_path finds the functionality from a project-relative path");
  assert(ctx.text.includes("alpha/src/Other.java"), "and its sibling, project-relative");
  assert(!ctx.text.includes("The gate"), "and does not answer with the other member's record");

  const wrong = await call("context_for_path", { paths: ["beta/src/Thing.java"] });
  assert(!wrong.text.includes("The thing"), "a path in the wrong member does not match by filename alone");

  const un = await call("unclaimed", { paths: ["beta/src/Gate.java", "beta/src/Stray.java"] });
  assert(un.data?.reported?.includes("beta/src/Stray.java"), "unclaimed reports across the project");
  assert(!un.data?.reported?.includes("beta/src/Gate.java"), "and stays silent on what beta's own record claims");

  // The sweep enumerates and greps every member. `sharedThing()` is a public
  // method declared in alpha and called in beta, which is the cross-repo find a
  // per-repo sweep cannot make at all.
  const prop = await call("touchpoints_propose", { targets: ["alpha/src/Thing.java"], limit: 20 });
  assert(
    prop.text.includes("beta/src/Consumer.java") ||
      (prop.data?.candidates ?? []).some((c) => c.path === "beta/src/Consumer.java"),
    "the sweep crosses repositories — a candidate in beta, seeded from alpha",
  );

  // Writing states the repository, and lands in that member's partition.
  const written = await call("record_write", {
    kind: "decision",
    repo: "beta",
    data: { id: "D0001", status: "locked", name: "Decided in beta", date: "2026-08-27" },
    body: "# Decided in beta\n\nBecause.\n",
  });
  assert(written.data?.written === true, "record_write lands a record in the repository it names");
  assert(
    String(written.data?.path ?? "").includes("decisions"),
    "into that repository's partition of the project store",
  );
  const back = await call("record_read", { kind: "decision", id: "D0001" });
  assert(back.data?.records?.[0]?.repo === "beta", "and the project read finds it under beta");

  const checked = await call("check", {});
  assert(checked.data?.ok === true, "check validates every member and passes");
} finally {
  try {
    await client?.close();
  } catch {}
  await rm(root, { recursive: true, force: true });
}

console.log(failures === 0 ? "\nthe project surface holds.\n" : `\n${failures} assertions failed.\n`);
process.exit(failures === 0 ? 0 : 1);
