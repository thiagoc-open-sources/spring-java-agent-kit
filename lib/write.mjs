// Writing a record, validated on the way in.
//
// **Nothing is written that the reader could not read back.** The validation
// runs against a copy of the store with this record spliced in, before anything
// touches disk — so id collisions, a touchpoint naming a file that does not
// exist, `swept` without a commit, and every other rule are refusals rather
// than a record that lands and breaks the next tool.
//
// The comparison is against the store's *existing* problems, not against zero.
// A store that is already failing for some unrelated reason must not make every
// write impossible, and a write must not be blamed for a problem it did not
// introduce.

import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stringify } from "yaml";
import { KINDS, posix } from "./store.mjs";
import { validate } from "./validate.mjs";

/** `F0007` + `The edit hook` → `F0007-the-edit-hook.md`. */
export function fileNameFor(id, name) {
  const slug = String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug ? `${id}-${slug}.md` : `${id}.md`;
}

/** The record text: frontmatter through a YAML serialiser, body untouched. */
export function serialise(data, body) {
  const front = stringify(data, { lineWidth: 0 }).trimEnd();
  const prose = String(body ?? "").replace(/^\n+/, "").trimEnd();
  return `---\n${front}\n---\n\n${prose}\n`;
}

/**
 * Validate a record against the store it would join, and write it only if it
 * introduces no new problem.
 *
 * Returns `{ written, path, problems }`. `written` is false whenever `problems`
 * is non-empty, and in that case nothing was touched.
 */
export async function writeRecord(store, { kind, data, body }) {
  const spec = KINDS[kind];
  if (!spec) {
    return { written: false, path: null, problems: [`unknown kind '${kind}'`] };
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return { written: false, path: null, problems: ["frontmatter must be a mapping"] };
  }

  const record = { ...data, kind };
  const id = record.id;

  // An update keeps the file it already has. A new record gets its name from
  // its id and title — never a second file for an id that already exists.
  const existing = store.records.find((r) => r.kind === kind && r.id === id);
  const dir = join(store.repo, store.store, spec.dir);
  const path = existing
    ? existing.path
    : posix(join(store.store, spec.dir, fileNameFor(id, record.name)));

  const candidate = { kind, path, data: record, body: String(body ?? ""), id, name: record.name };
  const others = store.records.filter((r) => r.path !== path);
  const before = new Set(await validate(store));
  const after = await validate({ ...store, records: [...others, candidate] });
  const problems = after.filter((p) => !before.has(p));

  if (problems.length > 0) return { written: false, path, problems };

  await mkdir(dir, { recursive: true });
  await writeFile(join(store.repo, path), serialise(record, body), "utf8");
  return { written: true, path, problems: [] };
}

/** Every record of a kind, or one by id. Frontmatter and body, never parsed prose. */
export function readRecords(store, { kind = null, id = null } = {}) {
  return store.records
    .filter((r) => (kind === null || r.kind === kind) && (id === null || r.id === id))
    .map((r) => ({
      kind: r.kind,
      id: r.id,
      name: r.name,
      path: r.path,
      // Carried when the store is a project. Two members legitimately hold the
      // same id, so a reader given a bare `F0001` and no repository cannot tell
      // which one it has — and reading across members is the whole point of the
      // project store.
      ...(r.repo ? { repo: r.repo } : {}),
      data: r.data,
      body: r.body,
    }));
}

/** Which record files exist on disk for a kind — used only for error messages. */
export async function listFiles(store, kind) {
  try {
    return (await readdir(join(store.repo, store.store, KINDS[kind].dir))).filter((f) => f.endsWith(".md"));
  } catch {
    return [];
  }
}
