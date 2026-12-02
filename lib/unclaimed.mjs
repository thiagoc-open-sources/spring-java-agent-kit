// The unclaimed-code check — `context_for_path` asked over a change and
// inverted.
//
// The edit hook asks *what claims this file?*, once per file, forwards. This
// asks *what does nothing claim?*, once per change, backwards. A file a change
// touched that no functionality claims means one of two things, and both are
// worth catching: the functionality has a record and this piece never got added
// to it, or the functionality has no record at all.
//
// **It reports and never blocks.** Unclaimed is the ordinary state of a store
// that accumulates. A gate here would fire on nearly every change and be
// switched off inside a week, which is law 1's failure from the other side —
// enforcement that gets disabled was never enforcement.
//
// **Its reach grows with coverage.** It speaks only about directories where a
// functionality record already lives. Without that rule it has an inverted
// cold-start problem: on a mature repo with coverage at zero it shouts about
// every file for months — loudest exactly where it is useless — and on a small
// new repo it is right from day one and matters least. Chosen
// over a loud-everywhere check users would tune out.
//
// **Reach is the path's own directory, and only that.** A widening to *any
// ancestor directory* was written, measured on a real change and deleted
// the same day: covered directories are leaves, so ancestor-reach adds nothing
// — until one root-level file is claimed, which is nearly always (`pom.xml`,
// `build.gradle`), and then the whole repository is in reach at once. It is not
// a middle setting between quiet and loud; it is a coin flip on whether the
// repo's manifest happens to be a touchpoint.
//
// **Reach ranks the answer; it no longer decides what is said.**
// The output is two lists: unclaimed files on ground a
// functionality has already been worked in — where the likeliest explanation is
// that a record is incomplete — and unclaimed files on ground nobody has worked
// yet, named rather than counted.
//
// Measured on a real change against reach as a filter: the tight rule caught
// some of its documented misses and folded the rest into a
// count, which is a number a person skims past. Widening reach caught
// every miss at the cost of a long list where most lines said something the
// reader already knew. Two lists carry every miss and keep the ordering, and the
// count that was hiding some of them becomes filenames.

import { toRepoPath } from "./store.mjs";

/** The directory part of a repo-relative path, or "" for a file at the root. */
function dirOf(path) {
  const cut = path.lastIndexOf("/");
  return cut === -1 ? "" : path.slice(0, cut);
}

/**
 * Every directory a functionality has a touchpoint in.
 *
 * Seams are excluded: a touchpoint with an `owner` names something in another
 * repository, and it cannot put a local directory in reach.
 */
export function coveredDirs(store) {
  const dirs = new Set();
  for (const rec of store.records) {
    if (rec.kind !== "functionality") continue;
    if (rec.data.status === "retired") continue;
    const touchpoints = Array.isArray(rec.data.touchpoints) ? rec.data.touchpoints : [];
    for (const tp of touchpoints) {
      if (tp === null || typeof tp !== "object") continue;
      if (tp.owner) continue;
      if (typeof tp.where !== "string") continue;
      dirs.add(dirOf(tp.where));
    }
  }
  return dirs;
}

function inReach(dirs, path) {
  return dirs.has(dirOf(path));
}

/**
 * Which of the paths a change touched are unclaimed, and which of those the
 * check will actually speak about.
 *
 * `claimed` and `inReach` are reported separately on every path, so the reason
 * something stayed silent is visible rather than inferred. A check that is
 * quiet for two different reasons and says so for neither cannot be tuned.
 */
export function unclaimed(store, paths) {
  const dirs = coveredDirs(store);
  const claims = claimedPaths(store);

  const files = paths.map((raw) => {
    const path = toRepoPath(store.repo, raw);
    const claimed = claims.some((where) => covers(where, path));
    const reach = inReach(dirs, path);
    return { path, claimed, inReach: reach, reported: !claimed && reach };
  });

  return {
    covered: [...dirs].sort(),
    files,
    reported: files.filter((f) => f.reported).map((f) => f.path),
    outOfReach: files.filter((f) => !f.claimed && !f.inReach).map((f) => f.path),
  };
}

function claimedPaths(store) {
  const wheres = [];
  for (const rec of store.records) {
    if (rec.kind !== "functionality") continue;
    if (rec.data.status === "retired") continue;
    const touchpoints = Array.isArray(rec.data.touchpoints) ? rec.data.touchpoints : [];
    for (const tp of touchpoints) {
      if (tp === null || typeof tp !== "object" || tp.owner) continue;
      if (typeof tp.where === "string") wheres.push(tp.where);
    }
  }
  return wheres;
}

/** Same containment rule the reverse lookup uses — one definition of belonging. */
function covers(where, path) {
  if (where === path) return true;
  return path.startsWith(`${where}/`) || where.startsWith(`${path}/`);
}

/**
 * For a person, and for the PR comment the Action posts.
 *
 * Two lists, in weight order. The second is capped, and says so when it cuts —
 * a truncated list that does not announce the truncation reads as the whole
 * answer, which is the same failure `coverage` exists to prevent.
 */
const MAX_UNMAPPED = 40;

export function render(result) {
  const mapped = result.reported;
  const unmapped = result.outOfReach;

  if (mapped.length === 0 && unmapped.length === 0) {
    return "spring-java-agent-kit: every file this change touched is claimed by a functionality.";
  }

  const lines = [];

  if (mapped.length > 0) {
    lines.push(
      `spring-java-agent-kit: ${mapped.length} file${mapped.length === 1 ? "" : "s"} this change ` +
        `touched ${mapped.length === 1 ? "is" : "are"} claimed by no functionality, on ground ` +
        `where one has already been worked.`,
    );
    lines.push("");
    for (const path of mapped) lines.push(`  ${path}`);
    lines.push("");
    lines.push("  A record is most likely missing this touchpoint.");
  } else {
    lines.push(
      "spring-java-agent-kit: nothing this change touched is unclaimed on ground already recorded.",
    );
  }

  if (unmapped.length > 0) {
    lines.push("");
    lines.push(
      `  ${unmapped.length} further unclaimed file${unmapped.length === 1 ? "" : "s"}, ` +
        `where no functionality has been worked yet:`,
    );
    lines.push("");
    for (const path of unmapped.slice(0, MAX_UNMAPPED)) lines.push(`    ${path}`);
    const over = unmapped.length - MAX_UNMAPPED;
    if (over > 0) lines.push(`    ... and ${over} more, not shown.`);
    lines.push("");
    lines.push(
      "  Expected on a store that accumulates — but named rather than counted, " +
        "because a count is what a real miss hides in.",
    );
  }

  lines.push("");
  lines.push("  This reports; it never blocks.");
  return lines.join("\n");
}
