#!/usr/bin/env node
// Records saved the Windows way — lib/store.mjs `splitFrontmatter`.
//
// Git on Windows checks text out with CRLF by default, and some editors start a
// UTF-8 file with a byte-order mark. Until 2 Dec 2026 either one made a valid
// record read as having no frontmatter, so every record in a Windows clone
// failed the check. Each case is asserted against the same record in LF: the
// answer must not depend on how the file was saved.
//
//   npm run test:line-endings

import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { load, splitFrontmatter } from "../lib/store.mjs";
import { validate } from "../lib/validate.mjs";
import { validateWork, STAGES } from "../lib/work.mjs";
import { loadWork } from "../lib/workspace.mjs";

let failures = 0;
function assert(ok, what) {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${what}`);
  if (!ok) failures++;
}

const LF = "---\nkind: rule\nid: R0001\nstatus: active\nname: A rule\napplies_to: ['**/*.md']\n---\n\n## Why\n\nBecause.\n";
const crlf = (s) => s.replace(/\n/g, "\r\n");
const bom = (s) => "﻿" + s;

// 1 — the splitter itself.
const want = splitFrontmatter(LF);
for (const [label, text] of [
  ["CRLF", crlf(LF)],
  ["a byte-order mark", bom(LF)],
  ["CRLF and a byte-order mark", bom(crlf(LF))],
  ["old Mac CR", LF.replace(/\n/g, "\r")],
]) {
  const got = splitFrontmatter(text);
  assert(got !== null, `a record saved with ${label} has frontmatter`);
  assert(
    got !== null && got.frontmatter === want.frontmatter && got.body === want.body,
    `and reads exactly as the LF record does`,
  );
  assert(got !== null && !got.body.includes("\r"), "with no \\r left in the body for the readers after it");
}
assert(splitFrontmatter("no fence here\r\n") === null, "a file with no fence is still refused");

const root = await mkdtemp(join(tmpdir(), "spring-java-agent-kit-eol-"));
try {
  // 2 — a knowledge store whose records are CRLF, as a Windows checkout leaves them.
  for (const k of ["decisions", "functionalities", "rules"]) await mkdir(join(root, "knowledge", k), { recursive: true });
  await writeFile(join(root, "knowledge", "rules", "R0001.md"), crlf(LF), "utf8");
  await writeFile(join(root, "knowledge", "rules", "R0002.md"), bom(crlf(LF.replace("R0001", "R0002"))), "utf8");
  const store = await load(root);
  assert(store.unreadable.length === 0, "a CRLF store loads with nothing unreadable");
  assert(store.records.length === 2, "and every record in it");
  assert((await validate(store)).length === 0, "and passes the check");

  // 3 — a work record's sections. The gate reads `## ` headings line by line;
  // with CRLF a heading arrived as `Solutioning\r` and could miss its stage.
  const ws = join(root, "ws");
  await mkdir(join(ws, "spring-java-agent-kit", "work", "archive"), { recursive: true });
  const heading = (s) => `## ${s[0].toUpperCase()}${s.slice(1).replace(/-/g, " ")}`;
  const body = STAGES.slice(0, 2).map((s) => `${heading(s)}\n\nwhat was done at ${s}.`).join("\n\n");
  const work = (id) =>
    `---\nkind: work\nid: ${id}\nstatus: open\nstage: analysis\nname: A ticket\nupdated: 2026-12-02\nrepos: [a]\nstages_done: [solutioning]\n---\n\n${body}\n`;
  await writeFile(join(ws, "spring-java-agent-kit", "work", "LF-1.md"), work("LF-1"), "utf8");
  await writeFile(join(ws, "spring-java-agent-kit", "work", "CRLF-1.md"), crlf(work("CRLF-1")), "utf8");
  const loaded = await loadWork(ws);
  assert(loaded.unreadable.length === 0, "a CRLF work record is readable");
  const problems = validateWork({ root: ws, members: ["a"] }, loaded);
  const about = (id) => problems.filter((p) => p.includes(`${id}.md`)).map((p) => p.replace(id, "X"));
  assert(
    JSON.stringify(about("CRLF-1")) === JSON.stringify(about("LF-1")),
    "and the section gate judges it exactly as the same record in LF",
  );
} finally {
  await rm(root, { recursive: true, force: true });
}

console.log(failures === 0 ? "\nline endings hold.\n" : `\n${failures} assertions failed.\n`);
process.exit(failures === 0 ? 0 : 1);
