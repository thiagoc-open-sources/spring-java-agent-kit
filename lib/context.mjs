// `context_for_path` — the reverse lookup, from a file to the functionalities
// claiming it.
//
// This is the foundation the rest of v1 stands on. The edit hook, the semantic
// half of `release_overlap` and the unclaimed-code check are all this question
// asked at a different moment.
//
// The answer that matters is not "which record mentions this file" but **the
// siblings**: every other place the functionalities claiming this file also
// live. That is the catch that fires while scope is being decided, rather than
// at review, and it is the whole reason the store is worth keeping.

import { matches } from "./glob.mjs";
import { toRepoPath } from "./store.mjs";

/**
 * Does a touchpoint cover `path`?
 *
 * Exact match, or containment either way: a touchpoint naming a directory
 * covers the files under it, and asking about a directory finds the touchpoints
 * inside it. Seams — touchpoints with an `owner` — name something in another
 * repository and never match a local path.
 */
export function covers(where, path) {
  if (where === path) return true;
  return path.startsWith(`${where}/`) || where.startsWith(`${path}/`);
}

/**
 * Everything the store knows about one path.
 *
 * `claimed` is the question the unclaimed-code check asks in bulk: if no
 * functionality claims a file that a change touched, either the record is
 * missing a touchpoint or the functionality has no record at all. It is a loud
 * catch of the common case, never proof of completeness.
 */
export function contextForPath(store, rawPath) {
  const path = toRepoPath(store.repo, rawPath);

  const functionalities = [];
  for (const rec of store.records) {
    if (rec.kind !== "functionality") continue;
    const touchpoints = Array.isArray(rec.data.touchpoints) ? rec.data.touchpoints : [];

    const here = [];
    const siblings = [];
    for (const tp of touchpoints) {
      if (tp === null || typeof tp !== "object") continue;
      const where = typeof tp.where === "string" ? tp.where : null;
      if (where && !tp.owner && covers(where, path)) here.push(tp);
      else siblings.push(tp);
    }
    if (here.length === 0) continue;

    functionalities.push({
      id: rec.id,
      name: rec.name,
      status: rec.data.status,
      record: rec.path,
      coverage: rec.data.coverage ?? null,
      here: here.map(one),
      siblings: siblings.map(one),
    });
  }

  const rules = [];
  for (const rec of store.records) {
    if (rec.kind !== "rule") continue;
    const globs = Array.isArray(rec.data.applies_to) ? rec.data.applies_to : [];
    const matched = globs.filter((g) => typeof g === "string" && matches(g, path));
    if (matched.length === 0) continue;
    rules.push({
      id: rec.id,
      name: rec.name,
      status: rec.data.status,
      record: rec.path,
      matched,
    });
  }

  functionalities.sort(byId);
  rules.sort(byId);

  return { path, claimed: functionalities.length > 0, functionalities, rules };
}

function one(tp) {
  return {
    where: tp.where,
    role: tp.role,
    ...(tp.owner ? { owner: tp.owner } : {}),
    ...(tp.symbol ? { symbol: tp.symbol } : {}),
  };
}

function byId(a, b) {
  return String(a.id).localeCompare(String(b.id));
}

/**
 * Render a context result for a person, or for an agent reading a hook's
 * output. Retired records are counted but not shown: they are history, and a
 * hook that fires on every edit cannot afford to print history.
 */
export function render(result) {
  const lines = [];
  const active = (xs) => xs.filter((x) => x.status !== "retired");
  const fns = active(result.functionalities);
  const rules = active(result.rules);
  const retired =
    result.functionalities.length - fns.length + (result.rules.length - rules.length);

  if (fns.length === 0 && rules.length === 0) {
    lines.push(`spring-java-agent-kit: nothing recorded claims ${result.path}`);
    if (retired > 0) lines.push(`  (${retired} retired record${retired === 1 ? "" : "s"} not shown)`);
    return lines.join("\n");
  }

  lines.push(`spring-java-agent-kit: ${result.path}`);

  for (const fn of fns) {
    const cov = fn.coverage
      ? `coverage ${fn.coverage.state}${fn.coverage.state === "partial" ? ", nobody swept for the rest" : ` at ${fn.coverage.commit}`}`
      : "coverage unrecorded";
    lines.push("");
    lines.push(`  ${fn.id} — ${fn.name}  [${cov}]`);
    for (const tp of fn.here) lines.push(`    here: ${tp.role}`);
    if (fn.siblings.length > 0) {
      lines.push(`    this functionality also lives in:`);
      for (const tp of fn.siblings) {
        const owner = tp.owner ? ` (seam, owned by ${tp.owner})` : "";
        const symbol = tp.symbol ? `#${tp.symbol}` : "";
        lines.push(`      ${tp.where}${symbol}${owner} — ${tp.role}`);
      }
    }
  }

  if (rules.length > 0) {
    lines.push("");
    lines.push("  rules governing this path:");
    for (const r of rules) lines.push(`    ${r.id} — ${r.name}  (${r.record})`);
  }

  if (retired > 0) {
    lines.push("");
    lines.push(`  (${retired} retired record${retired === 1 ? "" : "s"} not shown)`);
  }

  return lines.join("\n");
}

/**
 * Render a context result for the edit hook.
 *
 * A different budget from `render`, which a person asks for once. This fires on
 * every write, and its output is spent out of the agent's context whether or not
 * the agent needed it — so everything that is not the catch itself is cut: no
 * record paths, no retired counts, no header when there is nothing to say.
 *
 * Returns `null` when nothing active claims the path. **Silence is deliberate.**
 * In a store that accumulates, unclaimed is the ordinary case, and a "nothing
 * recorded" line on every write is noise that teaches the agent to skip the
 * channel — which would cost it the writes that do carry an answer. The bulk
 * version of that question belongs to the unclaimed-code check, which asks it
 * once per change instead of once per file.
 *
 * Roles are kept, and they are most of the text. Dropping them does not save
 * context, it converts context into file reads: an agent told only *where* the
 * rest of a functionality lives opens those files to find out what they do, and
 * that costs far more than the sentence would have.
 */
export function renderForHook(result, { maxSiblings = 12 } = {}) {
  const active = (xs) => xs.filter((x) => x.status !== "retired");
  const fns = active(result.functionalities);
  const rules = active(result.rules);
  if (fns.length === 0 && rules.length === 0) return null;

  const lines = [`spring-java-agent-kit — ${result.path}`];

  // Siblings are the catch, and they are worth least exactly where they cost
  // most. A file one functionality claims is part of one idea, and the rest of
  // that idea is what the hook exists to surface. A file that four claim is
  // infrastructure — a build manifest like `pom.xml` or `build.gradle`, a
  // router, an index — and its siblings are not a scattered idea, they are most
  // of the repository. Measured on this tool's own repository: its manifest,
  // claimed by all three functionalities, rendered 2,221 characters, against
  // roughly 700 for a file claimed by one.
  //
  // The threshold is a judgement, not a measurement. Two is where a file stops
  // reading as one idea's; real use is where it gets a number.
  const scattered = fns.length <= 2;

  for (const fn of fns) {
    lines.push(`  ${fn.id} · ${fn.name} · ${coverage(fn.coverage)}`);
    for (const tp of fn.here) lines.push(`    this file — ${gist(tp.role)}`);
    if (fn.siblings.length === 0) continue;
    if (!scattered) continue;
    lines.push(`    the rest of this functionality:`);
    for (const tp of fn.siblings.slice(0, maxSiblings)) lines.push(`      ${sibling(tp)}`);
    const over = fn.siblings.length - maxSiblings;
    if (over > 0) lines.push(`      (+${over} more — sjak-context ${result.path})`);
  }

  if (!scattered) {
    lines.push(
      `  ${fns.length} functionalities claim this file, so it is shared rather than one idea's.`,
    );
    lines.push(`  Where each of them also lives: sjak-context ${result.path}`);
  }

  if (rules.length > 0) {
    lines.push(`  rules governing this path:`);
    for (const r of rules) lines.push(`    ${r.id} · ${r.name}`);
  }

  return lines.join("\n");
}

/**
 * Coverage, in the fewest words that still carry the warning. `partial` is the
 * whole reason coverage is stored: without it a four-touchpoint record reads as
 * the whole answer.
 */
function coverage(cov) {
  if (!cov) return "coverage unrecorded";
  if (cov.state === "partial") return "coverage partial — nobody swept for the rest";
  return `coverage swept at ${cov.commit}`;
}

function sibling(tp) {
  const symbol = tp.symbol ? `#${tp.symbol}` : "";
  const owner = tp.owner ? ` (seam, owned by ${tp.owner})` : "";
  return `${tp.where}${symbol}${owner} — ${gist(tp.role)}`;
}

/**
 * The first sentence of a role, and no more than `GIST` characters of it.
 *
 * Roles are written for a person reading the record, and a good one runs to a
 * paragraph. The hook cannot afford paragraphs: measured on this repository's
 * own records, one edit to a file three functionalities claim rendered 2,300
 * characters. Cutting to the opening clause keeps what the hook is for — *what
 * this piece does* — and leaves the rest one `sjak-context` away.
 *
 * The cut is marked, always, so a truncated role can never read as the whole
 * role. That is the same reason `coverage` is on every line above.
 */
const GIST = 140;

export function gist(role) {
  const text = String(role ?? "").trim();
  if (text === "") return "(no role recorded)";

  const stop = text.search(/\.(\s|$)/);
  const first = stop === -1 ? text : text.slice(0, stop + 1);
  if (first.length <= GIST) return first === text ? first : `${first} …`;

  const cut = first.slice(0, GIST);
  const space = cut.lastIndexOf(" ");
  return `${(space > GIST / 2 ? cut.slice(0, space) : cut).replace(/[,;:—-]$/, "").trim()} …`;
}
