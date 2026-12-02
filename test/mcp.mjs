#!/usr/bin/env node
// The MCP surface, driven the way an agent drives it.
//
// A real client over a real stdio pipe, against a store built in a temporary
// directory. The point is not that the library functions work — `npm test`
// covers those — but that the *surface* does: the tools are listed, they take
// the arguments they advertise, and `record_write` refuses on the way in rather
// than landing a record the reader cannot read back.
//
//   npm run test:mcp

import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = fileURLToPath(new URL(".", import.meta.url));

let failures = 0;
function assert(ok, what) {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${what}`);
  if (!ok) failures++;
}

const root = await mkdtemp(join(tmpdir(), "sjak-mcp-"));
let client;
try {
  for (const dir of ["decisions", "rules", "functionalities"]) {
    await mkdir(join(root, "knowledge", dir), { recursive: true });
  }
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, "src", "Thing.java"), "public class Thing {}\n");
  await writeFile(join(root, "src", "Other.java"), "class Other {\n  private final Thing thing = new Thing();\n}\n");
  await writeFile(join(root, "src", "Stray.java"), "// nothing claims this\n");
  await writeFile(
    join(root, "knowledge", "functionalities", "F0001-the-thing.md"),
    `---
kind: functionality
id: F0001
status: active
name: The thing
coverage:
  state: partial
  date: 2026-08-26
touchpoints:
  - where: src/Thing.java
    role: the thing itself
  - where: src/Other.java
    role: its only consumer
---

# The thing
`,
  );

  client = new Client({ name: "spring-java-agent-kit-test", version: "0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(here, "..", "bin", "mcp.mjs"), "--root", root],
    }),
  );

  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  assert(
    JSON.stringify(names) ===
      JSON.stringify(["check", "context_for_path", "record_read", "record_write", "touchpoints_propose", "unclaimed"]),
    `the surface is the six tools, not one per kind — ${names.join(", ")}`,
  );

  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    return { text: r.content?.[0]?.text ?? "", data: r.structuredContent };
  };

  const read = await call("record_read", { kind: "functionality", id: "F0001" });
  assert(read.data?.records?.[0]?.name === "The thing", "record_read returns the record by id");
  assert(read.data?.records?.[0]?.body?.includes("# The thing"), "record_read carries the body unparsed");

  const ctx = await call("context_for_path", { paths: ["src/Thing.java"] });
  assert(ctx.text.includes("src/Other.java"), "context_for_path surfaces the sibling");
  assert(ctx.text.includes("coverage partial"), "context_for_path carries coverage");

  const un = await call("unclaimed", { paths: ["src/Thing.java", "src/Stray.java"] });
  assert(un.data?.reported?.includes("src/Stray.java"), "unclaimed reports the unrecorded file");
  assert(!un.data?.reported?.includes("src/Thing.java"), "unclaimed stays silent on the claimed file");

  const chk = await call("check", {});
  assert(chk.data?.ok === true, "check passes on a sound store");

  // The refusal that matters: a touchpoint naming a file that does not exist
  // must never reach disk.
  const bad = await call("record_write", {
    kind: "functionality",
    data: {
      id: "F0002",
      status: "active",
      name: "Claims a ghost",
      coverage: { state: "partial", date: "2026-08-26" },
      touchpoints: [{ where: "src/Ghost.java", role: "not there" }],
    },
    body: "# Claims a ghost\n",
  });
  assert(bad.data?.written === false, "record_write refuses a touchpoint whose file is gone");
  assert(bad.text.includes("does not exist"), "record_write says why it refused");
  const ghost = await readFile(
    join(root, "knowledge", "functionalities", "F0002-claims-a-ghost.md"),
    "utf8",
  ).then(() => true).catch(() => false);
  assert(ghost === false, "and the refused record is not on disk at all");
  const stillOne = (await call("record_read", { kind: "functionality" })).data.records.length;
  assert(stillOne === 1, "and the store still holds exactly the one functionality it had");

  const dup = await call("record_write", {
    kind: "functionality",
    data: {
      id: "F0001",
      status: "active",
      name: "The thing",
      coverage: { state: "partial", date: "2026-08-26" },
      touchpoints: [{ where: "src/Thing.java", role: "the thing itself" }],
    },
    body: "# The thing\n\nUpdated.\n",
  });
  assert(dup.data?.written === true, "record_write updates an existing id");
  assert(
    dup.data?.path === "knowledge/functionalities/F0001-the-thing.md",
    "and keeps the file that id already had rather than making a second",
  );

  const good = await call("record_write", {
    kind: "decision",
    data: { id: "D0001", status: "locked", name: "Something was decided", date: "2026-08-26" },
    body: "# Something was decided\n\nBecause.\n",
  });
  assert(good.data?.written === true, "record_write lands a sound record");
  const back = await call("record_read", { kind: "decision", id: "D0001" });
  assert(back.data?.records?.[0]?.data?.name === "Something was decided", "and the reader reads it back");

  const prop = await call("touchpoints_propose", { targets: ["F0001"], limit: 5 });
  assert(typeof prop.text === "string" && prop.text.includes("spring-java-agent-kit"), "touchpoints_propose answers for an id");
  const nope = await call("touchpoints_propose", { targets: ["F9999"] });
  assert(nope.text.includes("no functionality F9999"), "and says so when the id is not there");
} finally {
  try {
    await client?.close();
  } catch {}
  await rm(root, { recursive: true, force: true });
}

console.log(failures === 0 ? "\nthe surface holds.\n" : `\n${failures} assertions failed.\n`);
process.exit(failures === 0 ? 0 : 1);
