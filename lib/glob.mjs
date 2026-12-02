// Path globs, compiled to regular expressions.
//
// `applies_to` and touchpoint paths are matched with these. Written here rather
// than taken from a dependency because the grammar is four constructs wide and
// the semantics have to be stated somewhere anyway:
//
//   **/   zero or more leading directories
//   **    anything, separators included
//   *     anything within one path segment
//   ?     one character within one path segment
//
// Node 22 ships `path.matchesGlob`, but it is experimental and prints a warning
// on every call, which would land in the middle of a hook's output.

const SPECIAL = /[.+^${}()|[\]\\]/g;

/** Compile one glob to an anchored RegExp. */
export function compile(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      const doubled = glob[i + 1] === "*";
      if (doubled) {
        // `**/` swallows the separator too, so `src/**/*.ts` matches `src/a.ts`.
        if (glob[i + 2] === "/") {
          out += "(?:.*/)?";
          i += 2;
        } else {
          out += ".*";
          i += 1;
        }
      } else {
        out += "[^/]*";
      }
      continue;
    }
    if (c === "?") {
      out += "[^/]";
      continue;
    }
    out += c.replace(SPECIAL, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

/** Does `path` match `glob`? Paths are repo-relative and use forward slashes. */
export function matches(glob, path) {
  return compile(glob).test(path);
}
