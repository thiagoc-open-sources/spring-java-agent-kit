// Java and Spring Boot edges for the seeded sweep — `lib/propose.mjs`.
//
// The sweep's strongest signal is a resolved import — far stronger than any
// count of shared words. Without these edges, `import
// com.acme.payment.PaymentClient;` would produce no edge at all, and the file a
// seed most plainly reaches for would compete on shared vocabulary alone. They
// are the only import edges the sweep has.
//
// Two kinds of edge, both as strong as an import:
//
//   1. **Java imports.** A fully-qualified name resolves to the tracked file
//      whose path ends in its package path — `com/acme/payment/PaymentClient.java`
//      — under whatever source root the module uses. Static imports drop their
//      member; wildcard imports name a whole package and are skipped, because an
//      edge to every class in a package is not a signal.
//
//   2. **Spring configuration keys.** `@Value("${acme.payment.timeout}")` and
//      `@ConfigurationProperties(prefix = "acme.payment")` reach into
//      `application.yml` or `application.properties` — a file no type-aware tool
//      connects to the class, and exactly the kind of place a functionality is
//      forgotten. A config file defining the key becomes an edge. Keys are
//      compared under Spring's relaxed binding: case, `-` and `_` are ignored.
//
// Still a net rather than a parser, like the rest of the sweep. Same-package
// references need no import in Java; the identifier grep already finds those.

import { readFile } from "node:fs/promises";
import { parse as parseYaml } from "yaml";

const JAVA_SOURCE = /\.(java|kt)$/;

/** `import com.acme.Foo;`, `import static com.acme.Foo.bar;` — never `.*`. */
const JAVA_IMPORT = /^\s*import\s+(static\s+)?([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+)\s*;?\s*$/gm;

/** `${key}` or `${key:default}` inside a `@Value`. */
const VALUE_KEY = /@Value\(\s*"\$\{([^}:]+)(?::[^}]*)?\}"\s*\)/g;

/** `@ConfigurationProperties("p")`, `(prefix = "p")` or `(value = "p")`. */
const PROPS_PREFIX = /@ConfigurationProperties\(\s*(?:(?:prefix|value)\s*=\s*)?"([^"]+)"/g;

/** Spring Boot's configuration files, in any module, any profile. */
const CONFIG_FILE = /(^|\/)(application|bootstrap)(-[\w.-]+)?\.(ya?ml|properties)$/;

/** Is this a file the Java edges apply to at all? */
export const isJava = (path) => JAVA_SOURCE.test(path);

/**
 * Index tracked JVM sources by their simple name, built once per sweep, so an
 * import is resolved against a handful of same-named files rather than all of
 * them.
 */
export function indexSources(tracked) {
  const bySimpleName = new Map();
  for (const path of tracked) {
    if (!JAVA_SOURCE.test(path)) continue;
    const name = path.slice(path.lastIndexOf("/") + 1).replace(JAVA_SOURCE, "");
    let list = bySimpleName.get(name);
    if (!list) bySimpleName.set(name, (list = []));
    list.push(path);
  }
  return bySimpleName;
}

/** The fully-qualified names a Java or Kotlin file imports. */
export function javaImports(text) {
  const out = [];
  JAVA_IMPORT.lastIndex = 0;
  let m;
  while ((m = JAVA_IMPORT.exec(text)) !== null) out.push({ name: m[2], isStatic: Boolean(m[1]) });
  return out;
}

/**
 * Resolve one fully-qualified name to tracked files. A static import names a
 * member, and a nested class names its outer file, so trailing segments are
 * dropped until a type matches — but never below two segments, where a match
 * would be a guess.
 */
function resolveName(fqn, index) {
  const parts = fqn.split(".");
  for (let n = parts.length; n >= 2; n--) {
    const simple = parts[n - 1];
    const candidates = index.get(simple);
    if (!candidates) continue;
    const suffix = "/" + parts.slice(0, n).join("/");
    const hit = candidates.filter((p) => p.replace(JAVA_SOURCE, "").endsWith(suffix));
    if (hit.length > 0) return hit;
  }
  return [];
}

/** Files a Java seed imports, among the tracked ones. */
export function javaImportEdges(text, index) {
  const edges = new Set();
  for (const { name } of javaImports(text)) {
    for (const path of resolveName(name, index)) edges.add(path);
  }
  return edges;
}

/** Spring's relaxed binding: `acme.payment-timeout` is `acme.paymentTimeout`. */
export const relaxed = (key) => key.toLowerCase().replace(/[-_]/g, "");

/** The configuration keys and prefixes a Spring class reaches for. */
export function springKeys(text) {
  const keys = new Set();
  const prefixes = new Set();
  VALUE_KEY.lastIndex = 0;
  PROPS_PREFIX.lastIndex = 0;
  let m;
  while ((m = VALUE_KEY.exec(text)) !== null) keys.add(relaxed(m[1].trim()));
  while ((m = PROPS_PREFIX.exec(text)) !== null) prefixes.add(relaxed(m[1].trim()));
  return { keys, prefixes };
}

/** Every key a configuration file defines, flattened to dotted, relaxed form. */
export function configKeys(path, text) {
  const out = new Set();
  if (/\.properties$/.test(path)) {
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*([^#!\s][^=:\s]*)\s*[=:]/.exec(line);
      if (m) out.add(relaxed(m[1]));
    }
    return out;
  }
  // A YAML file may hold several documents (`---`, one per profile).
  let docs = [];
  try {
    docs = text.split(/^---\s*$/m).map((d) => parseYaml(d));
  } catch {
    return out; // an unparseable file is not this sweep's to report
  }
  const walk = (node, prefix) => {
    if (node === null || typeof node !== "object" || Array.isArray(node)) {
      if (prefix) out.add(relaxed(prefix));
      return;
    }
    for (const [k, v] of Object.entries(node)) walk(v, prefix ? `${prefix}.${k}` : String(k));
  };
  for (const doc of docs) walk(doc, "");
  return out;
}

/** The tracked Spring configuration files. */
export const configFiles = (tracked) => [...tracked].filter((p) => CONFIG_FILE.test(p));

/**
 * Configuration files defining a key the seeds reach for. Read only when some
 * seed carries a `@Value` or `@ConfigurationProperties`, so a sweep on a
 * repository with no Spring in it never opens one.
 */
export async function springConfigEdges(repo, { keys, prefixes }, tracked) {
  const edges = new Set();
  if (keys.size === 0 && prefixes.size === 0) return edges;
  for (const path of configFiles(tracked)) {
    let text;
    try {
      text = await readFile(`${repo}/${path}`, "utf8");
    } catch {
      continue;
    }
    const defined = configKeys(path, text);
    const reaches =
      [...keys].some((k) => defined.has(k)) ||
      [...prefixes].some((p) => [...defined].some((d) => d === p || d.startsWith(p + ".")));
    if (reaches) edges.add(path);
  }
  return edges;
}
