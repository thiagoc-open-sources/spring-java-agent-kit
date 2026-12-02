#!/usr/bin/env node
// The tickets in this project, and the handoff for one of them.
//
//   sjak-work                 the brief — one line per open ticket
//   sjak-work <ID>            that ticket's handoff, unabridged
//   sjak-work --json
//
// Exit code is always 0 except on a usage error. This reports.

import { resolveWorkspace, readWorkspace, members, loadWork } from "../lib/workspace.mjs";
import { renderBrief, findWork } from "../lib/work.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const id = args.find((a) => !a.startsWith("-")) ?? null;

const root = await resolveWorkspace();
if (root === null) {
  console.error(
    "spring-java-agent-kit: no workspace here. A project is a folder with a " +
      "spring-java-agent-kit.workspace.json naming its repositories — sjak-init --workspace creates one.",
  );
  process.exit(2);
}

const config = await readWorkspace(root);
const work = { ...(await loadWork(root)), members: members(config) };

if (id !== null) {
  const rec = findWork(work, id);
  if (rec === null) {
    console.error(`spring-java-agent-kit: no ticket '${id}' in ${root}/work`);
    process.exit(2);
  }
  console.log(json ? JSON.stringify(rec, null, 2) : `${rec.body.trim()}\n`);
} else if (json) {
  console.log(JSON.stringify(work, null, 2));
} else {
  console.log(renderBrief(work) ?? "spring-java-agent-kit: no open tickets in this project.");
}
