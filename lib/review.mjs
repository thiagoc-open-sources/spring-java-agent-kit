// The pull-request review — the two mechanical catches a diff makes possible,
// rendered for a comment.
//
// A pull request knows exactly which files changed, and that is the input both
// catches want. The first is the unclaimed-code check, unchanged and imported
// whole: which of the changed files no functionality claims. The second exists
// only here, because it needs a *change* rather than a file:
//
//   **Claimed but only partly touched** — a functionality the diff reaches
//   through some of its places and not others.
//
// That is the sibling catch from the edit hook, moved to where review actually
// happens. The hook fires while a file is being written and speaks to the
// agent; this fires once the change is whole and speaks to the reviewer. They
// answer the same question at the two moments it can be acted on.
//
// **Neither catch blocks.** A partly-touched functionality is usually correct —
// most changes are meant to be local. The catch is worth its place because the
// case where it is wrong is silent and expensive, and a reviewer who has the
// list can dismiss it in seconds. Blocking on it would be law 1's failure from
// the other side: enforcement that gets switched off was never enforcement.
//
// The check binary is what blocks in CI, and it blocks on R0001 alone — a
// record that does not parse or does not validate. That distinction is the
// whole design of the Action: one hard gate on the store's integrity, and
// everything about coverage reported beside it.

import { covers, gist } from "./context.mjs";
import { toRepoPath } from "./store.mjs";
import { unclaimed } from "./unclaimed.mjs";

/**
 * How many active functionalities claim each touchpoint path.
 *
 * The edit hook already knows that a file more than two functionalities claim is
 * infrastructure rather than one idea's — a manifest, a router, an index — and
 * suppresses siblings there. This is the same fact needed from the other side.
 */
function claimCounts(store) {
  const counts = new Map();
  for (const rec of store.records) {
    if (rec.kind !== "functionality") continue;
    if (rec.data.status === "retired") continue;
    const touchpoints = Array.isArray(rec.data.touchpoints) ? rec.data.touchpoints : [];
    const seen = new Set();
    for (const tp of touchpoints) {
      if (tp === null || typeof tp !== "object" || tp.owner) continue;
      if (typeof tp.where !== "string" || seen.has(tp.where)) continue;
      seen.add(tp.where);
      counts.set(tp.where, (counts.get(tp.where) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * A shared file counts in neither direction — it cannot put a functionality on
 * the list, and it is never reported as a miss.
 *
 * Every functionality in a repository claims `pom.xml` or `build.gradle` and
 * most claim the README, so a change touching either reaches all of them — and
 * then reports every other place each of them lives as untouched. Measured on this
 * repository's own first run: nine functionalities flagged on one change, eight
 * of them reached through nothing but the manifest, and the one real entry
 * buried under them. That is the comment being unreadable exactly when the
 * change is large.
 *
 * Both directions, because the reason is the same either way: a manifest is not
 * where an idea lives, so touching it is not evidence the change is about that
 * idea, and leaving it alone is not evidence something was forgotten. Seams are
 * exempt — they are already handled by their own rule.
 *
 * At most `SHARED` claims. Same threshold as the edit hook's and the same
 * judgement behind it: two is where a file stops reading as one idea's. It is a
 * judgement rather than a measurement, and real use is where it gets a number.
 */
const SHARED = 2;

/**
 * Functionalities the change reaches through some of their places but not all.
 *
 * **A seam never puts a functionality on this list, and is always shown once it
 * is there.** A touchpoint with an `owner` names something in another
 * repository, so this diff cannot touch it however complete the change is —
 * counting it as a miss would put every cross-repo functionality on the list on
 * every pull request forever, and an unactionable line repeated that often is
 * what gets the whole comment tuned out. It is the reach rule's reasoning
 * again: a catch that is loud where it cannot be acted on stops being read
 * where it can. But once a local miss has earned the entry, the seam is named —
 * *the other side of this lives in another repo* is exactly what a reviewer
 * forgets, and there it is attached to something they are already looking at.
 */
export function partiallyTouched(store, paths) {
  const changed = paths.map((raw) => toRepoPath(store.repo, raw));
  const counts = claimCounts(store);
  const out = [];

  for (const rec of store.records) {
    if (rec.kind !== "functionality") continue;
    if (rec.data.status === "retired") continue;

    const touchpoints = Array.isArray(rec.data.touchpoints) ? rec.data.touchpoints : [];
    const touched = [];
    const untouched = [];

    for (const tp of touchpoints) {
      if (tp === null || typeof tp !== "object") continue;
      const where = typeof tp.where === "string" ? tp.where : null;
      if (where === null) continue;
      if (!tp.owner && (counts.get(where) ?? 1) > SHARED) continue;
      const hit = !tp.owner && changed.some((path) => covers(where, path));
      (hit ? touched : untouched).push(tp);
    }

    if (touched.length === 0) continue;
    if (untouched.every((tp) => tp.owner)) continue;

    out.push({
      id: rec.id,
      name: rec.name,
      record: rec.path,
      coverage: rec.data.coverage ?? null,
      touched: touched.map((tp) => tp.where),
      untouched: untouched.map((tp) => ({
        where: tp.where,
        role: tp.role,
        ...(tp.owner ? { owner: tp.owner } : {}),
      })),
    });
  }

  out.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return out;
}

/** Both catches over one diff. Pure — the binary supplies the paths. */
export function review(store, paths) {
  return {
    paths: paths.map((raw) => toRepoPath(store.repo, raw)),
    unclaimed: unclaimed(store, paths),
    partial: partiallyTouched(store, paths),
  };
}

/**
 * The comment body.
 *
 * Markdown rather than the plain rendering the CLI uses, and a different budget:
 * a comment is read once, by a person who did not ask for it, next to the diff
 * it is about. Everything here is either a filename or the reason a filename is
 * on the list.
 *
 * **It says so when it has nothing to say.** A comment that vanishes on a clean
 * change looks the same as a comment that failed to post, and the reviewer
 * cannot tell the difference — which would make every silence unreadable.
 */
const MAX_LIST = 40;

export function renderMarkdown(result) {
  const mapped = result.unclaimed.reported;
  const unmapped = result.unclaimed.outOfReach;
  const partial = result.partial;
  const lines = ["### spring-java-agent-kit"];

  if (mapped.length === 0 && unmapped.length === 0 && partial.length === 0) {
    lines.push("");
    lines.push(
      "Every file this change touched is claimed by a functionality, and every " +
        "functionality it reaches was touched all the way through. Nothing to flag.",
    );
    return lines.join("\n");
  }

  if (mapped.length > 0) {
    lines.push("");
    lines.push(
      `**${mapped.length} unclaimed file${mapped.length === 1 ? "" : "s"}, ` +
        `on ground a functionality has already been worked.** A record is most ` +
        `likely missing this touchpoint.`,
    );
    lines.push("");
    for (const path of mapped.slice(0, MAX_LIST)) lines.push(`- \`${path}\``);
    const over = mapped.length - MAX_LIST;
    if (over > 0) lines.push(`- … and ${over} more, not shown.`);
  }

  if (partial.length > 0) {
    lines.push("");
    lines.push(
      `**${partial.length} functionalit${partial.length === 1 ? "y is" : "ies are"} ` +
        `claimed by this change but only partly touched.** Usually correct — most ` +
        `changes are meant to be local. Worth a look where it is not.`,
    );
    for (const fn of partial) {
      lines.push("");
      const total = fn.touched.length + fn.untouched.length;
      lines.push(
        `- **${fn.id} — ${fn.name}** · ${fn.touched.length} of ${total} places touched` +
          `${fn.coverage?.state === "partial" ? " · coverage partial, nobody swept for the rest" : ""}`,
      );
      for (const tp of fn.untouched.slice(0, MAX_LIST)) {
        const seam = tp.owner ? ` _(seam, owned by ${tp.owner})_` : "";
        lines.push(`  - untouched: \`${tp.where}\`${seam} — ${gist(tp.role)}`);
      }
      const rest = fn.untouched.length - MAX_LIST;
      if (rest > 0) lines.push(`  - … and ${rest} more, not shown.`);
    }
  }

  if (unmapped.length > 0) {
    lines.push("");
    lines.push(
      `<details><summary>${unmapped.length} further unclaimed file` +
        `${unmapped.length === 1 ? "" : "s"}, where no functionality has been worked yet` +
        `</summary>\n`,
    );
    for (const path of unmapped.slice(0, MAX_LIST)) lines.push(`- \`${path}\``);
    const over = unmapped.length - MAX_LIST;
    if (over > 0) lines.push(`- … and ${over} more, not shown.`);
    lines.push("");
    lines.push(
      "Expected on a store that accumulates — named rather than counted, because " +
        "a count is what a real miss hides in.",
    );
    lines.push("</details>");
  }

  return lines.join("\n");
}
