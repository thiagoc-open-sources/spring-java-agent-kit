#!/usr/bin/env node
// The `work` kind — what the check refuses, what it merely notes, and what the
// brief says.
//
// The split is the point of most of these assertions. A record that does not
// parse is corruption and fails the check; a stage that has run ahead of its
// branch is evidence and is only printed. If those two ever collapse into each
// other, the tool either loses its refusal or acquires one that will be
// switched off.
//
// Real git repositories are created for the cross-examination — a claim about
// branches cannot be tested against a fake.
//
//   npm run test:work

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateWork, contradictWork, renderBrief, findWork, STAGES, parseRef } from "../lib/work.mjs";
import { resolveRoot } from "../lib/store.mjs";
import { loadWork, resolveWorkspace, readWorkspace, members } from "../lib/workspace.mjs";
import { isAdopted } from "../lib/store.mjs";

const run = promisify(execFile);

let failures = 0;
function assert(ok, what) {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${what}`);
  if (!ok) failures++;
}

const root = await mkdtemp(join(tmpdir(), "sjak-work-"));
try {
  await mkdir(join(root, "spring-java-agent-kit", "work", "archive"), { recursive: true });
  await writeFile(
    join(root, "spring-java-agent-kit.workspace.json"),
    JSON.stringify({ name: "proj", repos: ["repo-a", "repo-b"] }),
    "utf8",
  );

  const record = (name, front, body = "## Handoff\n\nthe handoff body, which the brief must not carry.") =>
    writeFile(join(root, name), `---\n${front}\n---\n\n${body}\n`, "utf8");

  /**
   * A body whose stage sections are written up to and including `stage` — what
   * a record that has actually done its stages looks like.
   */
  const heading = (s) => `## ${s[0].toUpperCase()}${s.slice(1).replace(/-/g, " ")}`;
  const upTo = (stage) =>
    ["## Handoff\n\nthe handoff body, which the brief must not carry."]
      .concat(STAGES.slice(0, STAGES.indexOf(stage) + 1).map((s) => `${heading(s)}\n\nwhat was done at ${s}.`))
      .join("\n\n");

  await record(
    "spring-java-agent-kit/work/GOOD-1.md",
    "kind: work\nid: GOOD-1\nstatus: open\nstage: analysis\nname: A sound ticket\nupdated: 2026-08-27\nrepos: [repo-a]\nstages_done: [solutioning]",
    upTo("analysis"),
  );
  await record(
    "spring-java-agent-kit/work/GOOD-2.md",
    "kind: work\nid: GOOD-2\nstatus: open\nstage: testing\nname: Further along\nupdated: 2026-08-27\nrepos: [repo-b]\nbranch: has-branch\nverdict: pass\nstages_done: [solutioning, analysis, change-map, implementation]",
    upTo("testing"),
  );
  await record(
    "spring-java-agent-kit/work/BAD-1.md",
    "kind: work\nid: BAD-1\nstage: analysis\nname: No status\nupdated: 2026-08-27",
  );
  await record(
    "spring-java-agent-kit/work/BAD-2.md",
    "kind: work\nid: BAD-2\nstatus: open\nstage: refactoring\nname: A stage that does not exist\nupdated: 2026-08-27",
  );
  await record(
    "spring-java-agent-kit/work/BAD-3.md",
    "kind: work\nid: BAD-3\nstatus: done\nstage: testing\nname: Done but still live\nupdated: 2026-08-27",
  );
  await record(
    "spring-java-agent-kit/work/BAD-4.md",
    "kind: work\nid: BAD-1\nstatus: open\nstage: analysis\nname: A duplicate id\nupdated: 2026-08-27",
  );
  await record(
    "spring-java-agent-kit/work/BAD-5.md",
    "kind: work\nid: BAD-5\nstatus: open\nstage: analysis\nname: A repo nobody lists\nupdated: 2026-08-27\nrepos: [repo-z]\ntouches: [\"F0001\"]",
  );
  await writeFile(join(root, "spring-java-agent-kit", "work", "BAD-6.md"), "no frontmatter at all\n", "utf8");
  await record(
    "spring-java-agent-kit/work/BAD-7.md",
    "kind: work\nid: BAD-7\nstatus: open\nstage: release\nname: A verdict nobody can read\nupdated: 2026-08-27\nverdict: green",
  );

  // The section gate. A stage names how far the work has got, so its section
  // and every one before it exist by definition — and where one does not, the
  // stage is a claim about work nobody did.
  await record(
    "spring-java-agent-kit/work/BAD-8.md",
    "kind: work\nid: BAD-8\nstatus: open\nstage: change-map\nname: A stage ahead of its sections\nupdated: 2026-08-27",
    upTo("solutioning"),
  );
  await record(
    "spring-java-agent-kit/work/BAD-9.md",
    "kind: work\nid: BAD-9\nstatus: open\nstage: solutioning\nname: A template nobody filled in\nupdated: 2026-08-27",
    "## Handoff\n\nthe handoff.\n\n## Solutioning\n\n<!--\nThe problem, before any code has been read.\n-->",
  );
  await record(
    "spring-java-agent-kit/work/BAD-10.md",
    "kind: work\nid: BAD-10\nstatus: open\nstage: change-map\nname: A heading that is really output\nupdated: 2026-08-27",
    `${upTo("analysis")}\n\n\`\`\`\n## Change map\n\nthis is log output, not a section.\n\`\`\``,
  );
  await record(
    "spring-java-agent-kit/work/GOOD-4.md",
    "kind: work\nid: GOOD-4\nstatus: open\nstage: change-map\nname: Headings a person actually typed\nupdated: 2026-08-27\nbasis: code-derived\nat: 65ced0a\nstages_done: [solutioning, analysis]",
    "## Handoff\n\nthe handoff.\n\n## SOLUTIONING\n\nthe problem.\n\n## analysis:\n\nwhat it turns on.\n\n##   Change Map   \n\nwhat changes.",
  );

  // The order gate — stages_done is an explicit claim on top of the section
  // gate, and it is checked whether or not the sections themselves are sound.
  await record(
    "spring-java-agent-kit/work/BAD-12.md",
    "kind: work\nid: BAD-12\nstatus: open\nstage: change-map\nname: Jumped straight there, sections and all\nupdated: 2026-08-27",
    upTo("change-map"),
  );
  await record(
    "spring-java-agent-kit/work/BAD-13.md",
    "kind: work\nid: BAD-13\nstatus: open\nstage: implementation\nname: Skipped analysis in stages_done\nupdated: 2026-08-27\nstages_done: [solutioning, change-map]",
    upTo("implementation"),
  );
  await record(
    "spring-java-agent-kit/work/BAD-14.md",
    "kind: work\nid: BAD-14\nstatus: open\nstage: analysis\nname: Claims the stage it is still on\nupdated: 2026-08-27\nstages_done: [solutioning, analysis]",
    upTo("analysis"),
  );
  await record(
    "spring-java-agent-kit/work/archive/OLD-2.md",
    "kind: work\nid: OLD-2\nstatus: done\nstage: release\nname: Shipped before the sections existed\nupdated: 2026-07-01\nverdict: pass\nstages_done: [solutioning, analysis, change-map, implementation, testing]",
  );
  await record(
    "spring-java-agent-kit/work/archive/OLD-1.md",
    "kind: work\nid: OLD-1\nstatus: done\nstage: testing\nname: Shipped last month\nupdated: 2026-08-01\nverdict: pass\nstages_done: [solutioning, analysis, change-map, implementation]",
  );

  const config = await readWorkspace(root);
  const workspace = { root, members: members(config) };
  const work = await loadWork(root);

  assert(work.open.length === 15, `every live record is loaded (got ${work.open.length})`);
  assert(work.archived.length === 2, "and the archive separately");
  assert(work.unreadable.length === 1, "a record with no frontmatter is unreadable, not skipped");

  const problems = validateWork(workspace, work);
  const has = (fragment) => problems.some((p) => p.includes(fragment));

  assert(has("BAD-1.md: status is required"), "a missing required field is a problem");
  assert(has("stage 'refactoring' is not one of"), "an unknown stage is a problem");
  assert(has("BAD-3.md: status is 'done' but the record is still live"), "done and live is a contradiction the brief would hide");
  assert(has("id 'BAD-1' is already used by"), "a duplicate id is a problem, on the record that repeats it");
  assert(has("repos names 'repo-z', which the workspace does not list"), "a repository the project does not have is a problem");
  assert(has("touches 'F0001' is not of the form"), "a functionality reference without its repository is a problem");
  assert(has("BAD-6.md: no frontmatter"), "and the unreadable record is reported by path");
  // The verdict. A ticket at `testing` or past it has had its tests run,
  // skipped or left undone, and which of those it was is the one thing nobody
  // can recover afterwards — absent, it reads as passing to every reader.
  assert(
    has("BAD-3.md: stage is 'testing' but no verdict is recorded"),
    "a ticket at testing with no verdict is a problem",
  );
  assert(has("verdict 'green' is not one of"), "and a verdict outside the vocabulary is a problem");
  assert(
    !has("GOOD-1.md: stage is") && !has("GOOD-1.md: verdict"),
    "while a ticket that has not reached testing owes no verdict",
  );

  assert(!has("GOOD-1.md:") && !has("GOOD-2.md:"), "nothing sound is reported");

  // The section gate — the whole coverage mechanism, and the only thing that
  // makes six stages more than six words.
  assert(
    has("BAD-8.md: stage is 'change-map', so ## Analysis, ## Change map are owed"),
    "a stage ahead of its sections names every section it skipped, in one problem",
  );
  assert(
    has("BAD-9.md: stage is 'solutioning', so ## Solutioning is owed"),
    "a section holding nothing but the template's own guidance is empty",
  );
  assert(
    has("BAD-10.md: stage is 'change-map', so ## Change map is owed"),
    "a heading inside a fence is somebody's output, not a section",
  );
  assert(
    !has("GOOD-4.md:"),
    "while case, a trailing colon and loose spacing are all the same heading",
  );
  assert(
    problems.every((p) => !p.includes("OLD-2")),
    "and archived work owes no sections — a stage can only be un-skipped while the ticket is open",
  );
  assert(
    validateWork(workspace, { open: [], archived: work.archived, unreadable: [] }).length === 0,
    "which holds when the archive is read on its own, not by accident of ordering",
  );

  // The order gate — decided 2026-09-01: the workflow is a pipeline, and
  // `stages_done` is the explicit, frontmatter-only form of that. It fires
  // whether or not the sections themselves are sound, and it fires on archived
  // records too, unlike the section gate — a data-consistency claim does not
  // get to go stale just because the ticket shipped.
  assert(
    has("BAD-12.md: stage is 'change-map', so stages_done must be exactly [solutioning, analysis] — it is []"),
    "a stage with no stages_done at all is a problem, even with every section written",
  );
  assert(
    has("BAD-13.md: stage is 'implementation', so stages_done must be exactly [solutioning, analysis, change-map] — it is [solutioning, change-map]"),
    "a stages_done that skips an earlier stage is a problem",
  );
  assert(
    has("BAD-14.md: stage is 'analysis', so stages_done must be exactly [solutioning] — it is [solutioning, analysis]"),
    "and claiming the stage still in progress as already done is the same problem",
  );
  assert(
    !has("GOOD-1.md:") && !has("GOOD-2.md:") && !has("GOOD-4.md:"),
    "while a ticket whose stages_done is exactly its predecessors passes",
  );
  assert(
    problems.every((p) => !p.includes("OLD-1") && !p.includes("OLD-2")),
    "and an archived ticket with a correct stages_done passes too",
  );

  // `basis` and `at` — accepted, validated, and read by nothing on purpose.
  assert(
    problems.every((p) => !p.includes("GOOD-4.md: basis") && !p.includes("GOOD-4.md: at")),
    "a record carrying provenance passes",
  );
  await record(
    "spring-java-agent-kit/work/BAD-11.md",
    "kind: work\nid: BAD-11\nstatus: open\nstage: solutioning\nname: Provenance nobody can read\nupdated: 2026-08-27\nbasis: probably\nat: main",
    "## Handoff\n\nx.\n\n## Solutioning\n\nthe problem.",
  );
  const withBasis = validateWork(workspace, await loadWork(root));
  assert(
    withBasis.some((p) => p.includes("BAD-11.md: basis 'probably' is not one of")),
    "a basis outside the vocabulary is a problem",
  );
  assert(
    withBasis.some((p) => p.includes("BAD-11.md: at 'main' is not a commit sha")),
    "and a branch name where a sha belongs is the one mistake that would silently follow the branch",
  );

  // The cross-examination, against real repositories.
  await mkdir(join(root, "repo-a"), { recursive: true });
  await mkdir(join(root, "repo-b"), { recursive: true });
  for (const repo of ["repo-a", "repo-b"]) {
    const cwd = join(root, repo);
    await run("git", ["init", "-q", "-b", "main", "."], { cwd });
    await run("git", ["config", "user.email", "t@example.com"], { cwd });
    await run("git", ["config", "user.name", "t"], { cwd });
    await writeFile(join(cwd, "f.txt"), "x\n", "utf8");
    await run("git", ["add", "-A"], { cwd });
    await run("git", ["commit", "-qm", "one"], { cwd });
  }
  await run("git", ["branch", "has-branch"], { cwd: join(root, "repo-b") });

  await record(
    "spring-java-agent-kit/work/GOOD-3.md",
    "kind: work\nid: GOOD-3\nstatus: open\nstage: implementation\nname: Claims code with no branch\nupdated: 2026-08-27\nrepos: [repo-a]\nstages_done: [solutioning, analysis, change-map]",
    upTo("implementation"),
  );
  const work2 = await loadWork(root);
  const notes = await contradictWork(workspace, work2);

  assert(
    notes.some((n) => n.includes("GOOD-3.md") && n.includes("no branch matching 'GOOD-3'")),
    "a stage claiming code with no branch anywhere is contradicted",
  );
  assert(
    !notes.some((n) => n.includes("GOOD-2.md")),
    "and a stage whose branch does exist is left alone",
  );
  assert(
    !notes.some((n) => n.includes("GOOD-1.md")),
    "a stage before implementation is never asked about branches",
  );
  assert(
    validateWork(workspace, work2).every((p) => !p.includes("GOOD-3")),
    "the contradiction is not a validation problem — it reports, it does not refuse",
  );

  // The brief.
  const brief = renderBrief(work2);
  assert(brief.startsWith("spring-java-agent-kit — "), "the brief is headed with the count");
  assert(!brief.includes("the handoff body"), "and carries no handoff — that is the whole budget rule");
  const order = brief.split("\n").slice(1, 1 + work2.open.length).map((l) => l.trim().split(" ")[0]);
  assert(
    order.indexOf("GOOD-2") < order.indexOf("GOOD-1"),
    "furthest along comes first — it is closest to done",
  );
  assert(!brief.includes("OLD-1"), "an archived ticket is not in the brief");
  assert(
    brief.split("\n").length === work2.open.length + 6,
    "one line per open ticket, plus a head, a footer and the four-line contract",
  );

  // The contract. Installing the tools and saying nothing about when to use
  // them leaves a session to invent its own
  // capture rule — correct what is wrong, never create what is missing — and
  // loses most of the durable facts it produces.
  assert(
    brief.includes("record_read") && brief.includes("context_for_path"),
    "the brief names the tools with tickets open, not only in the branch where nothing is",
  );
  assert(
    brief.includes("needs a new record, not only a correction"),
    "and says new ground needs a record of its own — facts lost on unclaimed ground",
  );
  assert(
    brief.includes("still a decision"),
    "and that an open question does not disqualify the settled half — decisions never recorded",
  );
  assert(
    brief.includes("never gathered up at the end"),
    "and that capture is live — capture left to the end",
  );

  // The brief on a project with nothing open — the state every deployment is in
  // on its first day. Silence there is indistinguishable from a deployment that
  // did not work.
  const fresh = renderBrief({ open: [], archived: [], members: ["repo-a", "repo-b"], name: "a-project" });
  assert(fresh !== null, "a project with no tickets still gets a brief");
  assert(fresh.includes("a-project") && fresh.includes("2 repositories"), "which names the project and what it is built from");
  assert(fresh.includes("repo-a, repo-b"), "and lists the members, so the session knows what it can reach");
  assert(fresh.includes("spring-java-agent-kit/knowledge/"), "and says where the store is");
  const many = renderBrief({ open: [], archived: [], members: Array.from({ length: 15 }, (_, i) => `r${i}`), name: "big" });
  assert(many.includes("and 7 more"), "a large project does not name them all on turn one");

  assert(renderBrief({ open: [], archived: [], members: [] }) === null, "outside a project it stays silent");

  assert(findWork(work2, "good-1")?.data.name === "A sound ticket", "a ticket is found by id, case-insensitively");
  assert(findWork(work2, "OLD-1")?.archived === true, "including one that has been archived");
  assert(findWork(work2, "nope") === null, "and an unknown id is null, not a throw");

  assert(await resolveWorkspace(join(root, "repo-a")) === root, "the workspace is found from inside a member repository");
  assert(await resolveWorkspace(tmpdir()) === null, "and is null where there is none");

  // The project root is not a git repository and has no config of its own, so
  // before 27 Aug the walk up from it climbed past the whole project and out to
  // the filesystem root — and a session on a client project starts in exactly
  // that directory.
  assert(await resolveRoot(root) === root, "a project root resolves to itself, not to somewhere above it");
  assert(await resolveRoot(join(root, "repo-a")) === join(root, "repo-a"), "and a member still resolves to itself");

  assert(parseRef("repo-a#F0001")?.id === "F0001", "a reference splits at the hash");
  assert(parseRef("#F0001") === null && parseRef("repo-a#") === null, "and needs both halves");

  // Six since 28 Aug. The four before covered the middle of a change and
  // neither edge — understanding the problem before any code is read, and
  // getting the change out without colliding with what else is in flight.
  assert(
    STAGES[0] === "solutioning" && STAGES[STAGES.length - 1] === "release",
    "the stages run solutioning to release",
  );
  assert(STAGES.length === 6, "six of them, and change-map is still called change-map");
  assert(STAGES.indexOf("analysis") === 1 && STAGES.indexOf("change-map") === 2, "the middle four keep their order");

  // Adoption — the difference between a repository that has no store and one
  // that has lost it.
  assert(
    isAdopted({ records: [], unreadable: [], missingDirs: ["knowledge/decisions", "knowledge/rules"] }) === true,
    "a store missing some directories has been adopted, and is broken",
  );
  assert(
    isAdopted({ records: [], unreadable: [], missingDirs: ["knowledge/decisions", "knowledge/functionalities", "knowledge/rules"] }) === false,
    "a store missing all of them has not been adopted, and is not broken",
  );
  assert(
    isAdopted({ records: [{ id: "F0001" }], unreadable: [], missingDirs: [] }) === true,
    "and anything with a record in it has been adopted",
  );
} finally {
  await rm(root, { recursive: true, force: true });
}

console.log(failures === 0 ? "\nthe work holds.\n" : `\n${failures} assertions failed.\n`);
process.exit(failures === 0 ? 0 : 1);
