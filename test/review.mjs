#!/usr/bin/env node
// The pull-request review, against a hand-built answer.
//
// The store here is a literal, not a temporary repository: `partiallyTouched`
// and `renderMarkdown` are pure over a loaded store, and giving them one
// directly is what makes the expected answer readable next to the assertion.
// The loader has its own test in the check suite.
//
// Five things are asserted, each with the answer written before the run:
//
//   1. A functionality the change touches all the way through is not on the
//      list. That is the false-positive case, and it is most of every diff.
//   2. One touched of several is, with the untouched places named.
//   3. A functionality the change does not touch at all is not on the list —
//      the catch is about *this* change, not about coverage in general.
//   4. A seam never puts a functionality on the list on its own — it cannot be
//      touched by this repository's diff — but is named once a local miss has
//      put it there.
//   5. A file most functionalities claim — the manifest, the README — counts in
//      neither direction: it does not flag a functionality and is never
//      reported as a miss. That case is what made the first real run
//      unreadable.
//   6. A clean diff still renders a comment. A comment that vanishes when there
//      is nothing to say is indistinguishable from one that failed to post.
//
//   npm run test:review

import { partiallyTouched, review, renderMarkdown } from "../lib/review.mjs";

let failures = 0;
function assert(ok, what) {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${what}`);
  if (!ok) failures++;
}

const fn = (id, name, touchpoints) => ({
  kind: "functionality",
  id,
  name,
  path: `knowledge/functionalities/${id}.md`,
  data: { status: "active", coverage: { state: "partial", date: "2026-08-27" }, touchpoints },
});

const store = {
  repo: "/repo",
  records: [
    fn("F0001", "Whole", [
      { where: "src/a.js", role: "one half." },
      { where: "src/b.js", role: "the other half." },
      { where: "package.json", role: "the manifest, which every functionality claims." },
    ]),
    fn("F0002", "Scattered", [
      { where: "src/scattered.js", role: "the entry point." },
      { where: "src/far.js", role: "the half this change forgot. A long second sentence nobody needs." },
      { where: "docs/far.md", role: "and the documentation for it." },
      { where: "GET /v1/scattered", owner: "other-repo", role: "the remote side." },
      { where: "package.json", role: "the manifest again." },
    ]),
    fn("F0003", "Elsewhere", [{ where: "other/x.js", role: "untouched by this change." }]),
    fn("F0004", "SeamOnly", [
      { where: "src/seam-local.js", role: "the local side, and this change touched all of it." },
      { where: "POST /v1/thing", owner: "other-repo", role: "the remote side." },
    ]),
    fn("F0006", "SharedOnly", [
      { where: "package.json", role: "the manifest, a third time — which is what makes it shared." },
      { where: "src/deep.js", role: "everything this functionality actually is." },
    ]),
    {
      ...fn("F0005", "Retired", [{ where: "src/a.js", role: "history." }]),
      data: { status: "retired", touchpoints: [{ where: "src/a.js", role: "history." }] },
    },
  ],
};

const changed = ["src/a.js", "src/b.js", "src/scattered.js", "src/seam-local.js", "package.json"];
const partial = partiallyTouched(store, changed);
const ids = partial.map((p) => p.id);

assert(!ids.includes("F0001"), "a functionality touched all the way through is not flagged");
assert(!ids.includes("F0003"), "a functionality the change never reaches is not flagged");
assert(!ids.includes("F0005"), "a retired record is not flagged");
assert(!ids.includes("F0004"), "a functionality whose only untouched place is a seam is not flagged");
assert(!ids.includes("F0006"), "a functionality reached only through a shared file is not flagged");
assert(ids.join(",") === "F0002", `exactly the one partly-touched (got ${ids.join(",") || "none"})`);

const scattered = partial.find((p) => p.id === "F0002");
assert(scattered.touched.join(",") === "src/scattered.js", "the place the change did touch is named");
assert(
  !scattered.untouched.some((t) => t.where === "package.json"),
  "and a shared file is not reported as a miss either",
);
assert(
  scattered.untouched.map((t) => t.where).join(",") === "src/far.js,docs/far.md,GET /v1/scattered",
  "and every place it did not, the seam included",
);
assert(
  scattered.untouched.find((t) => t.where === "GET /v1/scattered").owner === "other-repo",
  "the seam carries its owner",
);

const md = renderMarkdown(review(store, changed));
assert(md.startsWith("### spring-java-agent-kit"), "the comment is headed");
assert(md.includes("`src/far.js`"), "the untouched place appears in the comment");
assert(md.includes("_(seam, owned by other-repo)_"), "and a seam says so");
assert(md.includes("1 of 4 places touched"), "the proportion is stated, not just the misses");
assert(
  md.includes("the half this change forgot.") && !md.includes("A long second sentence nobody needs"),
  "roles are cut to their opening clause, as everywhere else",
);
assert(
  !md.includes("F0001") && !md.includes("F0003") && !md.includes("F0004") && !md.includes("F0006"),
  "and nothing that was not flagged is in it",
);

const clean = renderMarkdown(
  review(store, ["src/a.js", "src/b.js", "src/scattered.js", "src/far.js", "docs/far.md", "src/deep.js"]),
);
assert(
  clean.includes("Nothing to flag."),
  "a change with nothing to flag still renders a comment rather than nothing",
);

console.log(failures === 0 ? "\nthe review holds.\n" : `\n${failures} assertions failed.\n`);
process.exit(failures === 0 ? 0 : 1);
