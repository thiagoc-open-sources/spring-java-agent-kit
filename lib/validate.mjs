// Validating a loaded store.
//
// Law 1: this is the mechanism that can refuse. Every rule this repository
// calls hard is hard because it fails here and the process exits non-zero.
//
// Problems are collected rather than thrown, so one run names everything wrong
// instead of sending someone round the loop once per mistake.

import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { KINDS, COVERAGE_STATES, BASIS } from "./store.mjs";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SHA = /^[0-9a-f]{7,40}$/i;

/** Fields a touchpoint may carry. Anything else is a typo worth naming. */
const TOUCHPOINT_FIELDS = new Set(["where", "role", "owner", "symbol"]);

/**
 * Check every record in a loaded store. Returns a list of problem strings; an
 * empty list means the store is sound.
 */
export async function validate(store) {
  const problems = [];

  for (const entry of store.unreadable) problems.push(`${entry.path}: ${entry.why}`);
  for (const dir of store.missingDirs) problems.push(`${dir} is missing`);

  await checkConfig(store, problems);

  const seenIds = new Map();

  for (const rec of store.records) {
    const spec = KINDS[rec.kind];
    const { path, data } = rec;

    for (const field of spec.required) {
      if (data[field] === undefined || data[field] === null || data[field] === "") {
        problems.push(`${path}: missing required field '${field}'`);
      }
    }

    if (data.kind !== undefined && data.kind !== rec.kind) {
      problems.push(`${path}: kind is '${data.kind}' but it sits in the ${spec.dir} directory`);
    }

    if (data.status !== undefined && !spec.statuses.includes(data.status)) {
      problems.push(`${path}: status '${data.status}' is not one of ${spec.statuses.join(", ")}`);
    }

    if (data.name !== undefined && typeof data.name !== "string") {
      problems.push(
        `${path}: name must be a string, since it is how a tool names this ` +
          `record without reading its body`,
      );
    }

    if (data.id !== undefined) {
      if (typeof data.id !== "string" || !spec.idPattern.test(data.id)) {
        problems.push(`${path}: id '${data.id}' does not match ${spec.idPattern}`);
      } else {
        const prior = seenIds.get(data.id);
        if (prior) problems.push(`${path}: id '${data.id}' is already used by ${prior}`);
        else seenIds.set(data.id, path);
      }
    }

    if (rec.kind === "decision" && data.date !== undefined && !DATE.test(String(data.date))) {
      problems.push(`${path}: date '${data.date}' is not YYYY-MM-DD`);
    }

    if (rec.kind === "rule" && data.applies_to !== undefined) {
      if (!Array.isArray(data.applies_to) || data.applies_to.length === 0) {
        problems.push(`${path}: applies_to must be a non-empty list of path globs`);
      } else {
        for (const [i, glob] of data.applies_to.entries()) {
          if (typeof glob !== "string" || glob === "") {
            problems.push(`${path}: applies_to entry ${i + 1} is not a path glob`);
          }
        }
      }
    }

    checkBasis(path, data, problems);

    if (rec.kind === "functionality") {
      checkCoverage(rec, problems);
      await checkTouchpoints(store, rec, problems);
    }
  }

  return problems;
}

/**
 * `basis` and `at` — optional everywhere, and validated so the vocabulary is
 * real from the first record rather than from the day something reads it.
 *
 * Shared with the work kind, which is why it is exported rather than kept
 * beside the coverage check: a provenance vocabulary that means one thing on a
 * functionality and another on a ticket is not a vocabulary.
 */
export function checkBasis(path, data, problems) {
  if (data.basis !== undefined && !BASIS.includes(data.basis)) {
    problems.push(`${path}: basis '${data.basis}' is not one of ${BASIS.join(", ")}`);
  }
  if (data.at !== undefined && !SHA.test(String(data.at))) {
    problems.push(
      `${path}: at '${data.at}' is not a commit sha. It names the commit a ` +
        `claim was read at, and a branch name is exactly what it must not be — ` +
        `a branch moves and the claim silently follows it`,
    );
  }
}

/**
 * `coverage` says whether anybody went looking for the rest of a functionality's
 * touchpoints. It is deliberately stored rather than computed: no tool can tell
 * a swept record from a lucky one, and without it a four-touchpoint record reads
 * as the whole answer.
 */
function checkCoverage(rec, problems) {
  const { path } = rec;
  const cov = rec.data.coverage;
  if (cov === undefined) return; // already reported as missing

  if (cov === null || typeof cov !== "object" || Array.isArray(cov)) {
    problems.push(`${path}: coverage must be a mapping with 'state' and 'date'`);
    return;
  }
  if (!COVERAGE_STATES.includes(cov.state)) {
    problems.push(
      `${path}: coverage.state '${cov.state}' is not one of ${COVERAGE_STATES.join(", ")}`,
    );
  }
  if (cov.date === undefined || !DATE.test(String(cov.date))) {
    problems.push(`${path}: coverage.date '${cov.date ?? ""}' is not YYYY-MM-DD`);
  }
  if (cov.state === "swept" && !cov.commit) {
    problems.push(
      `${path}: coverage.state is 'swept' but no commit is named. Swept means ` +
        `the proposer was run at a known commit, and without one it is a claim, not a record`,
    );
  }
}

async function checkTouchpoints(store, rec, problems) {
  const { path, data } = rec;
  if (data.touchpoints === undefined) return;

  if (!Array.isArray(data.touchpoints) || data.touchpoints.length === 0) {
    problems.push(`${path}: touchpoints must be a non-empty list`);
    return;
  }

  const seen = new Set();

  for (const [i, tp] of data.touchpoints.entries()) {
    const at = `${path}: touchpoint ${i + 1}`;
    if (tp === null || typeof tp !== "object" || Array.isArray(tp)) {
      problems.push(`${at} is not a mapping`);
      continue;
    }

    for (const field of Object.keys(tp)) {
      if (!TOUCHPOINT_FIELDS.has(field)) {
        problems.push(
          `${at}: unknown field '${field}'. A touchpoint carries where, role, owner, symbol`,
        );
      }
    }

    if (!tp.where) problems.push(`${at} has no 'where'`);
    if (!tp.role) {
      problems.push(
        `${at} has no 'role'. A touchpoint without one is a file list, ` +
          `which is what grep already gives you`,
      );
    }

    if (typeof tp.where === "string") {
      const key = `${tp.where} ${tp.symbol ?? ""}`;
      if (seen.has(key)) problems.push(`${at}: '${tp.where}' is claimed twice by this record`);
      else seen.add(key);
    }

    // A touchpoint with an owner is a seam: an endpoint or an external API held
    // in another repository. This repo cannot resolve it and must not try.
    if (!tp.owner && typeof tp.where === "string") {
      try {
        await access(join(store.repo, tp.where));
      } catch {
        problems.push(
          `${at}: '${tp.where}' does not exist. Move it, or give it an ` +
            `'owner' if it now lives in another repo`,
        );
      }
    }
  }
}

/** A config that does not parse would silently send the store back to the default. */
async function checkConfig(store, problems) {
  let raw;
  try {
    raw = await readFile(join(store.repo, "spring-java-agent-kit.json"), "utf8");
  } catch {
    return; // absent is fine, and the default store applies
  }
  try {
    const config = JSON.parse(raw);
    if (config.store !== undefined && (typeof config.store !== "string" || config.store === "")) {
      problems.push("spring-java-agent-kit.json: 'store' must be a non-empty path");
    }
  } catch (err) {
    problems.push(`spring-java-agent-kit.json: not valid JSON — ${err.message}`);
  }
}
