#!/usr/bin/env node
// The check's refusal path, exercised.
//
// Law 1 says a rule that calls itself hard must have a mechanism that can
// refuse. Until 26 Aug 2026 this repository's check had only ever passed, so
// its refusal was asserted and not known — a mechanism that has never said no
// is not known to be able to.
//
// This builds a store of deliberately broken records in a temporary directory
// and asserts that each defect is named. It never touches `knowledge/`: a test
// that can damage the thing it tests is not a test.
//
//   npm test
//
// Every case names one defect and the wording expected of it. The wording is
// asserted, not just the failure — a check that refuses without saying why
// sends someone round the loop guessing, which is the failure mode this
// project's predecessor had.

import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { load } from "../lib/store.mjs";
import { validate } from "../lib/validate.mjs";

const run = promisify(execFile);
const here = fileURLToPath(new URL(".", import.meta.url));

/** kind → [filename, contents, the wording the refusal must carry] */
const CASES = [
  ["decision", "no-frontmatter.md", "# A decision that forgot its frontmatter\n", "no frontmatter"],
  ["decision", "empty-frontmatter.md", "---\n---\n\n# Nothing above\n", "frontmatter is empty"],
  ["decision", "bad-yaml.md", "---\nkind: decision\nname: [unclosed\n---\n\n# Broken\n", "not valid YAML"],
  ["decision", "missing-name.md", fm({ kind: "decision", id: "D0010", status: "locked", date: "2026-08-26" }), "missing required field 'name'"],
  ["decision", "bad-status.md", fm({ kind: "decision", id: "D0011", status: "maybe", name: "Undecided", date: "2026-08-26" }), "is not one of open, locked, superseded"],
  ["decision", "bad-date.md", fm({ kind: "decision", id: "D0012", status: "locked", name: "Wrong date", date: "26/08/2026" }), "is not YYYY-MM-DD"],
  ["decision", "bad-id.md", fm({ kind: "decision", id: "DX1", status: "locked", name: "Wrong id", date: "2026-08-26" }), "does not match"],
  ["decision", "kind-mismatch.md", fm({ kind: "rule", id: "D0013", status: "locked", name: "In the wrong drawer", date: "2026-08-26" }), "sits in the decisions directory"],
  ["decision", "dup-a.md", fm({ kind: "decision", id: "D0099", status: "locked", name: "First", date: "2026-08-26" }), null],
  ["decision", "dup-b.md", fm({ kind: "decision", id: "D0099", status: "locked", name: "Second", date: "2026-08-26" }), "is already used by"],
  ["decision", "control.md", fm({ kind: "decision", id: "D0100", status: "locked", name: "A record with nothing wrong with it", date: "2026-08-26" }), null],

  ["rule", "no-globs.md", fm({ kind: "rule", id: "R0010", status: "active", name: "Governs nothing", applies_to: [] }), "non-empty list of path globs"],

  ["functionality", "swept-no-commit.md", fn("F0010", "Swept without a commit", { state: "swept", date: "2026-08-26" }, [{ where: "src/here.js", role: "the whole of it" }]), "no commit is named"],
  ["functionality", "missing-file.md", fn("F0011", "Claims a file that is gone", null, [{ where: "src/gone.js", role: "moved away" }]), "does not exist"],
  ["functionality", "no-role.md", fn("F0012", "A file list", null, [{ where: "src/here.js" }]), "has no 'role'"],
  ["functionality", "unknown-field.md", fn("F0013", "A typo in a touchpoint", null, [{ where: "src/here.js", role: "fine", file: "src/here.js" }]), "unknown field 'file'"],
  ["functionality", "claimed-twice.md", fn("F0014", "Claims one file twice", null, [{ where: "src/here.js", role: "once" }, { where: "src/here.js", role: "again" }]), "claimed twice"],
  ["functionality", "no-touchpoints.md", fn("F0015", "Touches nothing", null, []), "touchpoints must be a non-empty list"],
];

function fm(data) {
  const lines = Object.entries(data).map(([k, v]) =>
    Array.isArray(v) ? `${k}: [${v.join(", ")}]` : `${k}: ${v}`,
  );
  return `---\n${lines.join("\n")}\n---\n\n# ${data.name ?? "Untitled"}\n`;
}

function fn(id, name, coverage, touchpoints) {
  const cov = coverage ?? { state: "partial", date: "2026-08-26" };
  const covLines = Object.entries(cov).map(([k, v]) => `  ${k}: ${v}`).join("\n");
  const tpLines = touchpoints
    .map((tp) => {
      const [first, ...rest] = Object.entries(tp);
      return [`  - ${first[0]}: ${first[1]}`, ...rest.map(([k, v]) => `    ${k}: ${v}`)].join("\n");
    })
    .join("\n");
  return `---\nkind: functionality\nid: ${id}\nstatus: active\nname: ${name}\ncoverage:\n${covLines}\ntouchpoints:\n${tpLines || "  []"}\n---\n\n# ${name}\n`;
}

const DIRS = { decision: "decisions", rule: "rules", functionality: "functionalities" };

let failures = 0;
function assert(ok, what) {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${what}`);
  if (!ok) failures++;
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), "spring-java-agent-kit-refusal-"));
  try {
    for (const dir of Object.values(DIRS)) await mkdir(join(root, "knowledge", dir), { recursive: true });
    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src", "here.js"), "// a file that exists\n");

    for (const [kind, file, body] of CASES) {
      await writeFile(join(root, "knowledge", DIRS[kind], file), body);
    }

    const store = await load(root);
    const problems = await validate(store);

    console.log(`\nthe check on a store of broken records — ${problems.length} problems\n`);

    for (const [kind, file, , expected] of CASES) {
      if (expected === null) continue;
      const at = `${DIRS[kind]}/${file}`;
      const named = problems.filter((p) => p.startsWith(`knowledge/${at}:`) || p.startsWith(`knowledge/${at} `));
      assert(named.length > 0, `${at} is refused`);
      assert(named.some((p) => p.includes(expected)), `${at} says "${expected}"`);
    }

    const control = problems.filter((p) => p.includes("control.md"));
    assert(control.length === 0, "the sound record is not refused");

    // The refusal has to reach the shell, or no hook and no CI can block on it.
    let code = 0;
    try {
      await run(process.execPath, [join(here, "..", "bin", "check.mjs"), root]);
    } catch (err) {
      code = err.code;
    }
    assert(code === 1, "bin/check.mjs exits 1 on a store that does not pass");

    // The check hook is R0001's mechanism: the store cannot be left broken at
    // the end of a turn. Law 1 is only satisfied if this actually blocks.
    // Driven the way the harness drives it: the event on stdin, stdin closed.
    // `execFile` has no `input` option — passing one leaves stdin open, which
    // is how the hooks' unbounded stdin read was found in the first place.
    const hook = (payload) =>
      String(
        execFileSync(process.execPath, [join(here, "..", "bin", "hook-check.mjs")], {
          input: JSON.stringify(payload),
          timeout: 20000,
        }),
      ).trim();

    const blocked = hook({ hook_event_name: "Stop", cwd: root });
    assert(blocked !== "", "the check hook answers on a broken store");
    const decision = blocked === "" ? {} : JSON.parse(blocked);
    assert(decision.decision === "block", "the check hook blocks the stop");
    assert(String(decision.reason).includes("R0001"), "the refusal names the rule it enforces");
    assert(
      String(decision.reason).includes("has no 'role'"),
      "the refusal carries the problems, not just a count",
    );
    assert(
      hook({ hook_event_name: "Stop", cwd: root, stop_hook_active: true }) === "",
      "the check hook blocks at most once, so a session cannot loop",
    );
    assert(
      hook({ hook_event_name: "Stop", cwd: join(here, "..") }) === "",
      "the check hook is silent on a store that passes",
    );

    // The defect this test found: a hook reading a stdin nobody closes hangs,
    // and a hung hook stalls the session it was meant to serve.
    const started = Date.now();
    const stalled = execFileSync(
      process.execPath,
      [join(here, "..", "bin", "hook-check.mjs")],
      { input: JSON.stringify({ hook_event_name: "Stop", cwd: root }), timeout: 20000 },
    );
    assert(String(stalled).trim() !== "", "the hook still answers when stdin closes normally");
    assert(Date.now() - started < 15000, "the hook does not wait on stdin forever");

    // The Stop hook at a project root. A session on a client project is opened
    // at the project, not inside one of its repositories — so before the store
    // moved up here, `resolveRoot` walked past the whole thing and this hook
    // guarded nothing in the one deployment it mattered most for. That failure
    // was silent by construction: a hook that never blocks looks exactly like a
    // hook with nothing to block.
    const project = await mkdtemp(join(tmpdir(), "spring-java-agent-kit-project-"));
    try {
      await mkdir(join(project, "member", "knowledge"), { recursive: true });
      await mkdir(join(project, "spring-java-agent-kit", "knowledge", "member", "decisions"), { recursive: true });
      await mkdir(join(project, "spring-java-agent-kit", "knowledge", "member", "rules"), { recursive: true });
      await mkdir(join(project, "spring-java-agent-kit", "knowledge", "member", "functionalities"), { recursive: true });
      await writeFile(
        join(project, "spring-java-agent-kit.workspace.json"),
        JSON.stringify({ name: "a-project", repos: ["member"] }),
      );
      await writeFile(join(project, "member", "spring-java-agent-kit.json"), JSON.stringify({ store: "../spring-java-agent-kit/knowledge/member" }));
      await writeFile(
        join(project, "spring-java-agent-kit", "knowledge", "member", "decisions", "broken.md"),
        "---\nkind: decision\nid: D0001\nstatus: maybe\nname: Broken\ndate: 2026-08-27\n---\n\nbody\n",
      );

      const atRoot = execFileSync(process.execPath, [join(here, "..", "bin", "hook-check.mjs")], {
        input: JSON.stringify({ hook_event_name: "Stop", cwd: project }),
        timeout: 20000,
      });
      const verdict = String(atRoot).trim() === "" ? {} : JSON.parse(String(atRoot));
      assert(verdict.decision === "block", "the hook blocks from the project root, where the session actually stands");
      assert(String(verdict.reason).includes("member:"), "and names the repository the broken record belongs to");
      assert(String(verdict.reason).includes("a-project/"), "reporting against the project, not a repository that is not there");
    } finally {
      await rm(project, { recursive: true, force: true });
    }

    // A store missing a directory, and a config that does not parse, are both
    // refusals about the store itself rather than about any one record.
    const bare = await mkdtemp(join(tmpdir(), "spring-java-agent-kit-bare-"));
    try {
      await mkdir(join(bare, "knowledge", "decisions"), { recursive: true });
      await writeFile(join(bare, "spring-java-agent-kit.json"), "{ not json");
      const p2 = await validate(await load(bare));
      assert(p2.some((p) => p.includes("knowledge/rules is missing")), "a missing store directory is refused");
      assert(p2.some((p) => p.includes("spring-java-agent-kit.json: not valid JSON")), "an unparseable config is refused");
    } finally {
      await rm(bare, { recursive: true, force: true });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }

  console.log(failures === 0 ? "\nthe check refuses, and says why.\n" : `\n${failures} assertions failed.\n`);
  process.exit(failures === 0 ? 0 : 1);
}

await main();
