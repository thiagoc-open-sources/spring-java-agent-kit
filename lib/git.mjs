// The one place this repository asks git a question.
//
// Both change-shaped tools — the unclaimed check and the pull-request review —
// need the same answer: which files a change touched, relative to a base ref.
// Two copies of that would be two chances to disagree about the arguments that
// actually matter, and both of them are easy to get subtly wrong:
//
//   `base...HEAD` — three dots, the merge base. Two dots would report every
//   file the base moved on since the branch left it, which on a busy main is
//   most of the repository and none of it the author's work.
//
//   `--diff-filter=d` — a deleted file cannot be an unrecorded touchpoint, and
//   a record still claiming it is caught by the path-existence rule in the
//   check instead.

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Files a change touched against `base`, repo-relative, deletions excluded. */
export async function changedFiles(repo, base) {
  const { stdout } = await run(
    "git",
    ["diff", "--name-only", "--diff-filter=d", `${base}...HEAD`],
    { cwd: repo, maxBuffer: 32 * 1024 * 1024 },
  );
  return stdout.split("\n").map((line) => line.trim()).filter((line) => line !== "");
}

/** Paths on stdin, one per line — the `-` form both binaries accept. */
export function pathsFromStdin() {
  return new Promise((resolve) => {
    let text = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => (text += c));
    process.stdin.on("end", () => resolve(text.split("\n").map((l) => l.trim()).filter(Boolean)));
    process.stdin.on("error", () => resolve([]));
  });
}
