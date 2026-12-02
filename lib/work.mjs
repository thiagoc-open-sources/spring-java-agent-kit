// The `work` kind — a ticket, its stage, and the handoff that lets a session
// pick it up cold.
//
// **The predecessor had this and it was not the part that failed.**
// It kept `work/<ID>/` with an analysis, a change map and a
// task plan, indexed with a stage column, under the rule *stage is derived from
// the work's own artifacts, never declared*. It died of forty unenforced
// hard rules, of context bloat, and of artifacts it could not parse back. Not of
// tracking work.
//
// Two things are carried over and one is corrected.
//
// **Carried: the handoff, and the brief that is one line per ticket.** What a
// session holding none of the conversation needs in order to continue, written
// into the record rather than reconstructed. The brief names what is open and
// stops there — the handoff is read only for the ticket actually picked up.
//
// **Carried: work is transient, and transient things leave.** A ticket at
// `done` moves to `spring-java-agent-kit/work/archive/`, so the live set stays the size of
// a brief.
// That is the answer to the objection that killed a `release` record kind: a
// release is read once, but a task is written to across weeks and is the thing
// a handoff exists for.
//
// **Corrected: the stage is declared, and then contradicted where it can be.**
// Full derivation is the better principle, and the predecessor only half-achieved it —
// its stage came from the existence of files it had written itself, which is a
// system agreeing with its own paperwork. Law 1 in the small: the frontmatter
// makes a claim, and the check disproves the ones it can reach. A ticket at
// `implementation` with no branch anywhere in the repositories it names is a
// problem, not a fact.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { load } from "./store.mjs";
import { checkBasis } from "./validate.mjs";
import { WORK_DIR, ARCHIVE_DIR, PROJECT_DIR, KNOWLEDGE_DIR } from "./workspace.mjs";

const run = promisify(execFile);

/**
 * In order. The order is the brief's sort and the cross-examination's ladder.
 *
 * **Six stages** — `solutioning` at the front and
 * `release` at the end. The four earlier stages covered the middle of a change and
 * nothing at either edge: the work of understanding the problem before any code
 * is read, and the work of getting a change into production without colliding
 * with what else is in flight. Both were being done and neither had anywhere to
 * be recorded.
 *
 * `change-map` is the implementation plan. The name stays —
 * renaming it is a migration of every record for no gain.
 */
export const STAGES = ["solutioning", "analysis", "change-map", "implementation", "testing", "release"];
export const STATUSES = ["open", "done"];

/**
 * The verdict a test run reports.
 *
 * **`pending` and `pass` must never look alike**, which is the entire reason
 * this is a closed vocabulary rather than prose. `skipped` is a real answer and
 * carries the reason in the section; a run that covered half the change is
 * `partial`, not `pass`.
 */
export const VERDICTS = ["pass", "fail", "partial", "skipped", "pending"];

/** Stages at which code is claimed to exist somewhere. */
const CODE_EXISTS_FROM = STAGES.indexOf("implementation");

/** Stages from which a test verdict is owed — testing, and everything after it. */
const VERDICT_OWED_FROM = STAGES.indexOf("testing");

const REQUIRED = ["kind", "id", "name", "stage", "status", "updated"];

/**
 * **The gate the whole design rests on.** A stage owns one `##` section of the
 * record, and `stage:` may only name a stage whose section — and every section
 * before it — has been written.
 *
 * That is the entire coverage mechanism, and the point is what it is *not*:
 * there is no procedure document, nothing to load, and no router. The record is
 * already open in front of whoever is working the ticket, and the stage label
 * already exists. The predecessor covered the same six stages with 57 workflow
 * files, most of which existed to route between skills — a problem a tool with
 * one door does not have.
 *
 * **What it cannot do, said plainly: it checks that a section exists and is not
 * blank.** A `## Testing` section reading *"tests were considered"* passes.
 * That is the known cost of presence-checking, and the measurement that would
 * overturn it is written down: if sections come back routinely filled with
 * prose that satisfies the check and helps nobody, the gate has to move to
 * evidence an agent cannot author — a branch that exists, a commit sha, real
 * test output.
 */

/**
 * The stage a `##` heading names, or something that is not a stage.
 *
 * Normalising the heading the same way the stage names are already written
 * means the heading *is* the stage — `## Change map` → `change-map` — so there
 * is no second table to keep in step with STAGES.
 */
function headingStage(title) {
  return title.trim().toLowerCase().replace(/:+$/, "").replace(/\s+/g, "-");
}

/** The heading a stage owns, for saying which one is missing. */
function heading(stage) {
  const words = stage.replace(/-/g, " ");
  return `## ${words[0].toUpperCase()}${words.slice(1)}`;
}

/**
 * The `##` sections of a record body, keyed by the stage each one names.
 *
 * Fence-aware. A work record carries commands, diffs and log output, and a
 * `## ` inside a fenced block is a line of somebody's output rather than a
 * heading — reading it as one would invent a section nobody wrote.
 */
function sections(body) {
  const found = new Map();
  let current = null;
  let fenced = false;

  for (const line of String(body ?? "").split("\n")) {
    if (/^\s{0,3}(```|~~~)/.test(line)) {
      fenced = !fenced;
    } else if (!fenced) {
      const head = /^##[ \t]+(.+?)[ \t]*$/.exec(line);
      if (head) {
        current = headingStage(head[1]);
        if (!found.has(current)) found.set(current, []);
        continue;
      }
    }
    if (current !== null) found.get(current).push(line);
  }

  return new Map([...found].map(([stage, lines]) => [stage, lines.join("\n")]));
}

/**
 * Has anybody written this section, or is it still the template's own guidance?
 *
 * Comments are stripped first, and that is the whole rule. Everything the
 * template puts under a heading sits inside an HTML comment marked for
 * deletion, so a section nobody has touched reads as blank here — which is
 * what stops the gate passing on a freshly copied template where all six
 * sections are technically non-empty.
 */
function written(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!--[\s\S]*$/, "") // an unterminated comment swallows the rest, as a renderer would
    .trim() !== "";
}

/** Which owed sections a record has not written. Empty when the gate passes. */
function sectionsOwed(rec, stage) {
  const reached = STAGES.indexOf(stage);
  if (reached < 0) return [];
  const have = sections(rec.body);
  return STAGES.slice(0, reached + 1).filter((s) => !written(have.get(s) ?? ""));
}

/**
 * `stages_done` — the stages this record claims are already finished, ahead of
 * whichever one `stage:` is currently on.
 *
 * **The workflow is a pipeline, not a
 * vocabulary.** The section gate above already stops a record claiming a stage
 * whose own writing does not exist, but it answers that question by re-reading
 * the body every time — a session picking up a ticket mid-implementation still
 * has to parse six sections to learn what is already behind it. `stages_done`
 * is that answer written down: the prefix of `STAGES` the record has finished,
 * so it can be read straight off the frontmatter with no reconstruction.
 *
 * **The check is exact-prefix, not "contains its predecessors".** `stage:
 * implementation` accepts exactly `[solutioning, analysis, change-map]` —
 * nothing missing, nothing out of order, and nothing from `implementation`
 * onward already claimed done, since the stage in progress is by definition
 * not yet finished. That is the whole ordering rule: a record can only ever be
 * one stage ahead of the furthest thing it has actually finished, which is what
 * makes "jump straight to `change-map`" a contradiction the check can see
 * without reading a single section.
 *
 * **Written by hand, like every other field on this record.** Nothing in this
 * module mutates a work record — `stage`, `branch`, `verdict` and the sections
 * themselves are all claims a session writes and the check disproves where it
 * can reach. `stages_done` follows the same contract: the session updates it in
 * the same edit that advances `stage`, and a mismatch is reported here exactly
 * as a wrong `verdict` or a missing section is.
 */
function stagesDoneOwed(d) {
  const reached = STAGES.indexOf(d.stage);
  if (reached < 0) return null;
  const expected = STAGES.slice(0, reached);
  const got = asArray(d.stages_done);
  if (expected.length === got.length && expected.every((s, i) => got[i] === s)) return null;
  return { expected, got };
}

/**
 * Everything wrong with the work records, as sentences.
 *
 * Same contract as the store's validate: a list of problems, empty when sound,
 * so the check hook and CI can both refuse on it without a second opinion about
 * what valid means.
 */
export function validateWork(workspace, work) {
  const problems = [];
  for (const u of work.unreadable) problems.push(`${u.path}: ${u.why}`);

  const names = new Set(memberNames(workspace));
  const seen = new Map();

  for (const rec of work.open.concat(work.archived)) {
    const d = rec.data ?? {};
    const at = rec.path;

    for (const field of REQUIRED) {
      if (d[field] === undefined || d[field] === null || d[field] === "") {
        problems.push(`${at}: ${field} is required`);
      }
    }
    if (d.kind !== undefined && d.kind !== "work") {
      problems.push(`${at}: kind '${d.kind}' is not 'work'`);
    }
    if (d.stage !== undefined && !STAGES.includes(d.stage)) {
      problems.push(`${at}: stage '${d.stage}' is not one of ${STAGES.join(", ")}`);
    }
    if (d.status !== undefined && !STATUSES.includes(d.status)) {
      problems.push(`${at}: status '${d.status}' is not one of ${STATUSES.join(", ")}`);
    }
    if (d.verdict !== undefined && !VERDICTS.includes(d.verdict)) {
      problems.push(`${at}: verdict '${d.verdict}' is not one of ${VERDICTS.join(", ")}`);
    }
    // A ticket at `testing` or past it has had tests run, skipped or left
    // undone, and which of those it was is the one thing nobody can infer
    // afterwards. Absent, it reads as passing to every reader.
    if (STAGES.indexOf(d.stage) >= VERDICT_OWED_FROM && d.verdict === undefined) {
      problems.push(`${at}: stage is '${d.stage}' but no verdict is recorded — one of ${VERDICTS.join(", ")}`);
    }

    // The order gate. `stages_done` must be exactly the stages before this one,
    // in order — a ticket cannot claim `change-map` without having `analysis`
    // (and nothing later) already marked done.
    const owedOrder = stagesDoneOwed(d);
    if (owedOrder !== null) {
      problems.push(
        `${at}: stage is '${d.stage}', so stages_done must be exactly [${owedOrder.expected.join(", ")}] ` +
          `— it is [${owedOrder.got.join(", ")}]`,
      );
    }

    checkBasis(at, d, problems);

    // The section gate. **Live records only, and that is the answer to the
    // migration question rather than a softening of it.** These sections are a
    // discipline on work in progress: they exist so that a session cannot claim
    // a stage it skipped, and a stage can only be un-skipped while the ticket
    // is still open. Failing done work demands rewriting the history of
    // something already shipped, and the only pressure that creates is to
    // delete the record — the opposite of what a store is for.
    //
    // It also needs no date to be grandfathered by. A cutoff correct for the
    // records already in one project's store would be wrong for every other
    // project that adopts this, and a constant tuned to one deployment is not a
    // rule. What archived records still owe is unchanged: `verdict` is required
    // from `testing` on whether or not the ticket is done, so *did the tests
    // run* is still answered for work that shipped.
    if (!rec.archived) {
      const owed = sectionsOwed(rec, d.stage);
      if (owed.length > 0) {
        const one = owed.length === 1;
        problems.push(
          `${at}: stage is '${d.stage}', so ${owed.map(heading).join(", ")} ` +
            `${one ? "is" : "are"} owed and ${one ? "it is" : "they are"} empty. ` +
            `A stage names how far the work has got, and a section nobody wrote ` +
            `is a stage nobody did — the headings and what belongs under each are ` +
            `in ${PROJECT_DIR}/templates/work.md`,
        );
      }
    }
    if (d.id !== undefined) {
      const prior = seen.get(d.id);
      if (prior) problems.push(`${at}: id '${d.id}' is already used by ${prior}`);
      else seen.set(d.id, at);
    }

    // `done` and live are contradictory states, and the brief reads the
    // directory rather than the field — so a mismatch makes the brief lie.
    if (d.status === "done" && !rec.archived) {
      problems.push(`${at}: status is 'done' but the record is still live — move it to ${WORK_DIR}/${ARCHIVE_DIR}/`);
    }
    if (d.status === "open" && rec.archived) {
      problems.push(`${at}: status is 'open' but the record is in ${WORK_DIR}/${ARCHIVE_DIR}/`);
    }

    for (const repo of asArray(d.repos)) {
      if (!names.has(repo)) {
        problems.push(`${at}: repos names '${repo}', which the workspace does not list`);
      }
    }

    for (const ref of asArray(d.touches)) {
      const parsed = parseRef(ref);
      if (parsed === null) {
        problems.push(`${at}: touches '${ref}' is not of the form <repo>#<id>`);
        continue;
      }
      if (!names.has(parsed.repo)) {
        problems.push(`${at}: touches names repository '${parsed.repo}', which the workspace does not list`);
      }
    }
  }

  return problems;
}

/**
 * The half a person cannot fake by editing frontmatter.
 *
 * Deliberately narrow: it only speaks where a claim is disprovable. A missing
 * branch at `implementation` is disprovable. Whether the testing is any good is
 * not, and a check that guessed at it would be the advisory text dressed as
 * enforcement that law 1 exists to stop.
 *
 * **Reported, never blocking** — the same line D0005 draws in CI. A record that
 * does not parse is corruption and every reader is broken by it; a stage that
 * has run ahead of its branch is evidence, and evidence that stops a session is
 * evidence that gets switched off.
 */
export async function contradictWork(workspace, work) {
  const problems = [];
  for (const rec of work.open) {
    const d = rec.data ?? {};
    if (STAGES.indexOf(d.stage) < CODE_EXISTS_FROM) continue;

    const repos = asArray(d.repos);
    if (repos.length === 0) {
      problems.push(`${rec.path}: stage is '${d.stage}' but no repos are named, so the claim cannot be checked`);
      continue;
    }

    const wanted = typeof d.branch === "string" && d.branch !== "" ? d.branch : String(d.id ?? "");
    let found = false;
    let checkable = false;
    for (const repo of repos) {
      const hit = await hasBranch(join(workspace.root, repo), wanted);
      if (hit === null) continue;
      checkable = true;
      if (hit) {
        found = true;
        break;
      }
    }
    if (checkable && !found) {
      problems.push(
        `${rec.path}: stage is '${d.stage}' but no branch matching '${wanted}' exists in ${repos.join(", ")}`,
      );
    }
  }
  return problems;
}

/** True, false, or `null` when the repository cannot be asked. */
async function hasBranch(repo, name) {
  try {
    const { stdout } = await run("git", ["-C", repo, "branch", "--all", "--list", `*${name}*`], {
      maxBuffer: 4 * 1024 * 1024,
    });
    return stdout.trim() !== "";
  } catch {
    return null;
  }
}

/**
 * Which functionalities a ticket names that its repositories do not have.
 *
 * Separate from `validateWork` because it reads every named repository's store,
 * which is the expensive call here. The check runs it; the session brief does
 * not.
 */
export async function danglingTouches(workspace, work) {
  const problems = [];
  const stores = new Map();

  for (const rec of work.open) {
    for (const ref of asArray(rec.data?.touches)) {
      const parsed = parseRef(ref);
      if (parsed === null) continue;
      if (!stores.has(parsed.repo)) {
        try {
          stores.set(parsed.repo, await load(join(workspace.root, parsed.repo)));
        } catch {
          stores.set(parsed.repo, null);
        }
      }
      const store = stores.get(parsed.repo);
      if (store === null) continue;
      if (!store.records.some((r) => r.id === parsed.id)) {
        problems.push(`${rec.path}: touches ${ref}, and ${parsed.repo} has no record ${parsed.id}`);
      }
    }
  }
  return problems;
}

/**
 * The session brief — where this project is, and one line per open ticket.
 *
 * This is spent out of the model's context at the start of every session in the
 * workspace, whether or not the session turns out to be about a ticket. So a
 * ticket carries the three things a choice needs — which, how far along, what it
 * is — and the handoff stays on disk until one is picked. A brief that included
 * handoffs would be the context bloat that killed the predecessor, arriving on
 * turn one.
 *
 * **It speaks even with nothing open.** Returning null
 * on an empty `work/` — the state every project is in on
 * the day it is deployed — means a first session opens knowing
 * nothing about the store, the tools or the repositories, and looks from the
 * outside exactly like a deployment that had not worked. What it says then is
 * the one small fixed fact a session cannot derive: which project this is, what
 * it is built from, and that there is a store to ask. Not a briefing.
 *
 * The member list is capped. A project of many repositories does not need
 * all of them named on turn one — the count is the fact, and the workspace file
 * is one read away.
 */
const MEMBERS_SHOWN = 8;

/**
 * The working contract — four lines, in the brief, once per session.
 *
 * **Deploying tools and saying nothing about when to use them is a failure in
 * its own right.** `sjak-init` installs directories, a config, the hooks
 * and the MCP server, and without a statement of how any of it is meant to be
 * worked, a session invents its own rule — correct a record that is actively
 * wrong, never create a missing one. Most of what such a session learns about
 * the codebase is then lost, and **most of the losses are on ground no record
 * claims**, so there is nowhere to put them and nothing said to make one.
 *
 * **Here rather than in a file, because a file has to be found.** The brief is
 * already the one block a boot is worth its context, and it arrives before the
 * first tool call rather than after someone thinks to look. A `CLAUDE.md`
 * written into a repository you do not own is also somebody else's file.
 *
 * **Four lines is the budget, and each one answers an observed failure.** The
 * store pointer, because a brief that names only `work/<id>.md` sends every
 * session to the filesystem and mentions the tools only in the branch that
 * fires when there is nothing to do. Then the three capture failures, in the
 * order they cost the most.
 */
const CONTRACT = [
  `  The store is ${PROJECT_DIR}/${KNOWLEDGE_DIR}/<repo>/ — reach it through record_read, context_for_path and touchpoints_propose.`,
  "  New knowledge about ground no record claims needs a new record, not only a correction to an existing one.",
  "  A settled fact carrying an open question is still a decision — the question goes in its body.",
  "  Records are written when the fact is found, never gathered up at the end.",
];

export function renderBrief(work) {
  const open = [...work.open].sort(byStageThenId);
  const members = asArray(work.members);
  if (open.length === 0 && members.length === 0) return null;

  const name = work.name ? `${work.name} — ` : "";
  const lines = [
    `spring-java-agent-kit — ${name}${members.length} repositor${members.length === 1 ? "y" : "ies"}, ` +
      `${open.length} open ticket${open.length === 1 ? "" : "s"}`,
  ];

  if (members.length > 0) {
    const shown = members.slice(0, MEMBERS_SHOWN).join(", ");
    const over = members.length - MEMBERS_SHOWN;
    lines.push(`  ${shown}${over > 0 ? `, and ${over} more` : ""}`);
  }

  for (const rec of open) {
    const d = rec.data ?? {};
    const repos = asArray(d.repos);
    const where = repos.length > 0 ? ` · ${repos.join(", ")}` : "";
    lines.push(`  ${d.id} · ${d.stage} · ${d.name}${where}`);
  }

  lines.push(
    open.length > 0
      ? `  Name one to pick it up — its handoff is in ${WORK_DIR}/<id>.md`
      : "  No ticket open.",
  );
  lines.push(...CONTRACT);
  return lines.join("\n");
}

/** The handoff for one ticket — the body, unabridged. It was written to be read. */
export function findWork(work, id) {
  const wanted = String(id).toLowerCase();
  return (
    work.open.find((r) => String(r.data?.id ?? "").toLowerCase() === wanted) ??
    work.archived.find((r) => String(r.data?.id ?? "").toLowerCase() === wanted) ??
    null
  );
}

function byStageThenId(a, b) {
  const sa = STAGES.indexOf(a.data?.stage);
  const sb = STAGES.indexOf(b.data?.stage);
  if (sa !== sb) return sb - sa; // furthest along first — it is closest to done
  return String(a.data?.id).localeCompare(String(b.data?.id));
}

function memberNames(workspace) {
  return workspace.members ?? [];
}

function asArray(value) {
  return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
}

/** `<repo>#<ID>` — the only unambiguous way to name a functionality across repos. */
export function parseRef(ref) {
  if (typeof ref !== "string") return null;
  const cut = ref.indexOf("#");
  if (cut <= 0 || cut === ref.length - 1) return null;
  return { repo: ref.slice(0, cut), id: ref.slice(cut + 1) };
}
