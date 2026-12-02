// `propose_touchpoints` — the seeded identifier sweep.
//
// Given somewhere a functionality already lives, find where else it might.
// Candidates only: they are confirmed by a person, and confirmed ones persist.
// Nothing here writes.
//
// Built for Java and Spring Boot. Identifiers are seeded from Java and Kotlin
// declarations; the strong edges — imports between classes, and `@Value` /
// `@ConfigurationProperties` into `application*.yml` and `.properties` — come
// from lib/java.mjs.
//
// Why a sweep rather than a language server: it crosses file types. The pieces
// that get missed are rarely the ones a type-aware reference finder would have
// caught — they are the config entry, the generated template, the fixture, the
// SQL. A language server sees none of those, and one is not available in every
// repo anyway. This is never a dependency; a precision tier can be added on top
// per repo, later.

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { basename, extname } from "node:path";
import { posix, storeDir } from "./store.mjs";
import { PROJECT_DIR } from "./workspace.mjs";
import { isJava, indexSources, javaImportEdges, springKeys, springConfigEdges } from "./java.mjs";

const run = promisify(execFile);

/** Directories no sweep should ever cross, before any repo adds its own. */
const DEFAULT_IGNORE = [
  "dist/**",
  "build/**",
  "vendor/**",
  "coverage/**",
  "**/*.lock",
  // Maven and Gradle: build output in a module up to two folders down, and the
  // wrappers, which are vendored tooling that matches half a functionality's
  // vocabulary by accident. Not `**/target/**`: a Java package named `target`
  // or `build` sits three or more folders down, under `src/main/java`, and
  // must stay searchable.
  "target/**",
  "*/target/**",
  "*/*/target/**",
  "*/build/**",
  "*/*/build/**",
  "**/.gradle/**",
  "**/.mvn/**",
  "**/gradle/wrapper/**",
  "**/mvnw",
  "**/mvnw.cmd",
  "**/gradlew",
  "**/gradlew.bat",
];

/** Extensions that are not source and only produce noise. */
const SKIP_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".svg", ".ico", ".pdf", ".zip", ".tgz",
  ".gz", ".woff", ".woff2", ".ttf", ".eot", ".mp4", ".mp3", ".lock",
  ".jar", ".war", ".ear", ".class",
]);

/**
 * Declarations worth seeding from, in Java and Kotlin source. Deliberately a
 * net rather than a parser: a few regexes over a class are enough to name what
 * it is about, and the whole point is reaching the Spring configuration, the
 * SQL and the template that a language-aware tool cannot see.
 *
 * Methods are seeded only when they are public or protected — the surface other
 * classes reach for. A private helper's name stays inside its class and would
 * only widen the vocabulary.
 */
const DECLARATIONS = [
  // Types: classes, interfaces (annotation types included), enums, records.
  /\b(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/g,
  // Public and protected Java methods, past any annotations, modifiers and
  // generic or array return types. A constructor has no return type and is
  // named by its class already, so it is not matched.
  /^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:public|protected)\s+(?:static\s+)?(?:final\s+)?(?:<[^>]+>\s+)?[\w<>\[\],.?\s]+?\s+([a-z]\w*)\s*\(/gm,
  // Kotlin functions.
  /\bfun\s+(?:<[^>]+>\s*)?([A-Za-z_]\w*)\s*\(/g,
  // UPPER_CASE constants, as keys or assignments — in properties-style files,
  // where the name opens the line.
  /^\s*([A-Z][A-Z0-9_]{3,})\s*[:=]/gm,
  // Java constants, which open with modifiers: `public static final String
  // PAYMENT_TOPIC = ...`, in either order of `static` and `final`. Kotlin's
  // `const val NAME =` too. A topic name or a header key is exactly the kind
  // of string a consumer elsewhere reaches for.
  /\b(?:static\s+final|final\s+static)\s+[\w<>\[\],.?]+\s+([A-Z][A-Z0-9_]{3,})\s*=/g,
  /\bconst\s+val\s+([A-Z][A-Z0-9_]{3,})\s*[:=]/g,
];

/**
 * Is an identifier specific enough to be worth searching for?
 *
 * A bare lowercase `data` or `path` matches half a repository and buries the
 * signal. Anything carrying a case boundary, an underscore or a hyphen is
 * distinctive; a plain lowercase word has to be long before it earns a search.
 */
function distinctive(ident) {
  if (ident.length < 4) return false;
  if (/[A-Z]/.test(ident) && /[a-z]/.test(ident)) return true;
  if (/[_-]/.test(ident)) return true;
  return ident.length >= 8;
}

/** Identifiers declared in one file's text, plus the filename stem. */
export function identifiers(path, text) {
  const found = new Set();

  const stem = basename(path, extname(path));
  if (distinctive(stem)) found.add(stem);

  for (const re of DECLARATIONS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (distinctive(m[1])) found.add(m[1]);
    }
  }
  return [...found].sort();
}

/**
 * Every file the sweep is allowed to look at, across every git root the store
 * spans — one for a repository, one per member for a project.
 *
 * Paths come back prefixed by the member, which is what makes the whole
 * project-relative scheme hold: what `git ls-files` says and what a touchpoint
 * says are the same string, at either scale.
 *
 * **A git root that fails is skipped, not fatal.** A project of many
 * repositories where one is not a checkout should sweep the rest. Only
 * a store whose roots *all* fail returns null, which is the single-repository
 * meaning unchanged.
 */
async function searchable(gitRoots, ignore) {
  const patterns = ignore.map((g) => globToRe(g));
  const out = [];
  let any = false;

  for (const { prefix, dir } of gitRoots) {
    let files;
    try {
      const { stdout } = await run("git", ["-C", dir, "ls-files", "-z"], {
        maxBuffer: 64 * 1024 * 1024,
      });
      files = stdout.split("\0").filter(Boolean);
    } catch {
      continue; // not a git repo, or git is unavailable
    }
    any = true;
    for (const f of files) {
      const path = `${prefix}${f}`;
      if (SKIP_EXT.has(extname(f))) continue;
      if (patterns.some((re) => re.test(path))) continue;
      out.push(path);
    }
  }

  return any ? out : null;
}

// A local glob→regex, matching lib/glob.mjs's grammar. Kept separate because
// ignore patterns are matched against thousands of paths and are compiled once.
function globToRe(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") { out += "(?:.*/)?"; i += 2; } else { out += ".*"; i += 1; }
      } else out += "[^/]*";
    } else if (c === "?") out += "[^/]";
    else out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

/**
 * Propose where else a functionality might live.
 *
 * `seeds` are repo-relative paths already known to hold it. Every identifier
 * declared in those files is searched for across the repository, and each file
 * that matches becomes a candidate scored by how many distinct identifiers it
 * matched — a file hit by four of the functionality's names is a far better
 * candidate than one hit by a single common word.
 *
 * `known` are paths already recorded, which are excluded: the answer is what is
 * missing, not what is already there.
 */
export async function propose(store, { seeds, known = [], ignore = [], limit = 40 }) {
  const repo = store.repo;
  const gitRoots = store.gitRoots ?? [{ prefix: "", dir: repo }];
  const skip = [...DEFAULT_IGNORE, ...ignore, `${storeDir(store.config)}/**`, `${PROJECT_DIR}/**`];
  const files = await searchable(gitRoots, skip);
  if (files === null) {
    return { error: "not a git repository — the sweep enumerates tracked files", candidates: [] };
  }

  const seedSet = new Set(seeds.map(posix));
  const knownSet = new Set([...known.map(posix), ...seedSet]);
  const searchable_ = new Set(files);

  const all = new Set();
  const imported = new Set();
  // Java and Spring — see lib/java.mjs. The source index is built only if a
  // seed is a JVM file, so a sweep elsewhere pays nothing for it.
  let javaIndex = null;
  const spring = { keys: new Set(), prefixes: new Set() };
  for (const seed of seedSet) {
    let text;
    try {
      text = await readFile(`${repo}/${seed}`, "utf8");
    } catch {
      continue; // a seed naming a directory or a seam has nothing to read
    }
    for (const id of identifiers(seed, text)) all.add(id);
    if (isJava(seed)) {
      javaIndex ??= indexSources(files);
      for (const edge of javaImportEdges(text, javaIndex)) imported.add(edge);
      const { keys, prefixes } = springKeys(text);
      for (const k of keys) spring.keys.add(k);
      for (const p of prefixes) spring.prefixes.add(p);
    }
  }
  for (const edge of await springConfigEdges(repo, spring, files)) imported.add(edge);

  if (all.size === 0 && imported.size === 0) {
    return { seeds: [...seedSet], identifiers: [], candidates: [] };
  }

  const hits = all.size > 0 ? await grep(gitRoots, [...all], files) : new Map();

  const paths = new Set([...hits.keys(), ...imported]);
  const candidates = [];
  for (const path of paths) {
    if (knownSet.has(path) || !searchable_.has(path)) continue;
    const matched = [...(hits.get(path) ?? [])].sort();
    const isImport = imported.has(path);
    candidates.push({
      path,
      // A direct import outranks any amount of shared vocabulary. The bonus is
      // flat rather than proportional so a widely-imported utility does not
      // climb above a file the seed actually reaches for.
      score: matched.length + (isImport ? IMPORT_WEIGHT : 0),
      matched,
      ...(isImport ? { imported: true } : {}),
    });
  }
  candidates.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  return {
    seeds: [...seedSet],
    identifiers: [...all].sort(),
    searched: files.length,
    candidates: candidates.slice(0, limit),
    truncated: Math.max(0, candidates.length - limit),
  };
}

/** What a resolved import is worth, against one shared identifier apiece. */
const IMPORT_WEIGHT = 10;

/**
 * One `git grep` for every identifier at once, attributing each matching line
 * back to the identifiers it contains. Word-boundary matching, so `hook` does
 * not match `hooks`.
 */
async function grep(gitRoots, idents, files) {
  const lines = [];
  for (const { prefix, dir } of gitRoots) {
    const args = ["-C", dir, "grep", "--no-color", "-I", "-w", "-n"];
    for (const id of idents) args.push("-e", id);
    args.push("--");

    let stdout = "";
    try {
      ({ stdout } = await run("git", args, { maxBuffer: 256 * 1024 * 1024 }));
    } catch (err) {
      // git grep exits 1 when nothing matched, which is not an error here.
      if (err.code === 1) continue;
      throw err;
    }
    for (const line of stdout.split("\n")) if (line) lines.push(`${prefix}${line}`);
  }
  const stdout = lines.join("\n");

  const allowed = new Set(files);
  const byPath = new Map();
  const patterns = idents.map((id) => [id, new RegExp(`\\b${escapeRe(id)}\\b`)]);

  for (const line of stdout.split("\n")) {
    if (!line) continue;
    const first = line.indexOf(":");
    if (first === -1) continue;
    const path = line.slice(0, first);
    if (!allowed.has(path)) continue;
    const text = line.slice(first + 1);

    let set = byPath.get(path);
    if (!set) byPath.set(path, (set = new Set()));
    for (const [id, re] of patterns) if (re.test(text)) set.add(id);
  }
  return byPath;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Render a proposal for a person. */
export function render(result) {
  if (result.error) return `spring-java-agent-kit: ${result.error}`;
  const lines = [];
  lines.push(
    `spring-java-agent-kit: ${result.candidates.length} candidate${result.candidates.length === 1 ? "" : "s"} ` +
      `from ${result.identifiers.length} identifier${result.identifiers.length === 1 ? "" : "s"} ` +
      `across ${result.searched} files`,
  );
  lines.push("");
  lines.push(`  seeded from: ${result.seeds.join(", ")}`);
  lines.push("");
  for (const c of result.candidates) {
    const via = c.imported ? "  ← imported by a seed" : "";
    lines.push(`  ${String(c.score).padStart(2)}  ${c.path}${via}`);
    if (c.matched.length > 0) lines.push(`      ${c.matched.join(", ")}`);
  }
  if (result.truncated > 0) {
    lines.push("");
    lines.push(`  (${result.truncated} weaker candidate${result.truncated === 1 ? "" : "s"} not shown)`);
  }
  lines.push("");
  lines.push("  Candidates, not touchpoints. Confirm each one, and give it a role.");
  return lines.join("\n");
}

/**
 * Turn what a caller asked about — paths, functionality ids, or both — into the
 * seeds the sweep reads and the paths it must exclude.
 *
 * Shared by the CLI and the MCP tool rather than written twice. Two callers
 * resolving "what does F0001 already claim?" separately is the same drift the
 * single store loader exists to prevent, one level up.
 *
 * A seam names something in another repository, so it is excluded but never
 * seeded: there is nothing here to read.
 */
export function resolveSeeds(store, targets) {
  const seeds = [];
  const known = [];
  const missing = [];

  for (const target of targets) {
    if (/^F\d{4,}$/.test(target)) {
      const rec = store.records.find((r) => r.kind === "functionality" && r.id === target);
      if (!rec) {
        missing.push(target);
        continue;
      }
      for (const tp of rec.data.touchpoints ?? []) {
        if (!tp || typeof tp.where !== "string") continue;
        (tp.owner ? known : seeds).push(tp.where);
      }
    } else {
      seeds.push(target);
    }
  }

  // Every recorded path is excluded, not only the ones seeded from: a candidate
  // already claimed by some other functionality is not a missing piece.
  for (const rec of store.records) {
    if (rec.kind !== "functionality") continue;
    for (const tp of rec.data.touchpoints ?? []) {
      if (tp && typeof tp.where === "string" && !tp.owner) known.push(tp.where);
    }
  }

  return { seeds, known, missing };
}
