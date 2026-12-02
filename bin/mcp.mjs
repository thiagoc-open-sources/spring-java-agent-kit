#!/usr/bin/env node
// The agent-facing surface — D0002.
//
//   { "mcpServers": { "spring-java-agent-kit": {
//       "command": "sjak-mcp", "args": [] } } }
//
// Called directly, never through `npx` — see MCP_ENTRY in bin/init.mjs.
//
// An agent calls tools; it does not compose a command string for a shell to
// parse. D0002 records why in full: every one of the predecessor's most
// expensive and most persistent bugs lived in the gap between the agent and the
// function — quote stripping, a BOM in the payload file, `/c/...` paths against
// Windows roots, an allow-list matching the first word of a command line. None
// were bugs in the product's logic. A tool call carries typed arguments over a
// pipe, so that gap does not exist.
//
// **Stateless, by design.** Every call loads the store from disk.
// At a few hundred records that is a frontmatter scan measured in milliseconds,
// and it buys the one thing a cached index cannot: there is no second source of
// truth to go stale. If it ever becomes slow it is memoised behind these same
// tools with no shape change.
//
// Reading a record's *prose* is a plain file read and deliberately not a tool
// here. The body is for a person; the tools carry what a file read cannot do.

import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { KINDS, load, resolveRoot } from "../lib/store.mjs";
import { WORKSPACE_FILE, readWorkspace, members as memberNames } from "../lib/workspace.mjs";
import { loadProjectStore, loadProject, validateProject } from "../lib/project.mjs";
import { contextForPath, render as renderContext } from "../lib/context.mjs";
import { propose, render as renderPropose, resolveSeeds } from "../lib/propose.mjs";
import { unclaimed, render as renderUnclaimed } from "../lib/unclaimed.mjs";
import { readRecords, writeRecord } from "../lib/write.mjs";
import { validate } from "../lib/validate.mjs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

// One root per server process, and the root is fixed at startup rather than
// passed per call: a tool that takes a path to any repository is a tool an agent
// can point at the wrong one.
//
// **That root is a repository or a whole project**, decided here, once. When it
// is a project the store is read across every member with each path rewritten
// project-relative — `orders-api/src/X.java` — so the repository is *derived from
// the path* rather than named in an argument. The alternative, an optional
// `repo` on every tool, has no sensible default on a project of many
// members, which makes it required in everything but name: a routing parameter
// the agent must choose correctly on every call, which is the hazard the
// fixed-root rule was written against in the first place.
//
// `record_write` is the one exception and it is not a workaround. It states
// which repository the record *belongs to*, which is part of the record's
// identity — the same fact `where` carries for a touchpoint.
const rootArg = process.argv.indexOf("--root");
const ROOT = rootArg === -1 ? await resolveRoot() : process.argv[rootArg + 1];

const IS_PROJECT = await exists(join(ROOT, WORKSPACE_FILE));
const MEMBERS = IS_PROJECT ? memberNames(await readWorkspace(ROOT)) : [];

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** The store these tools read: one repository, or the project as one store. */
const loadHere = () => (IS_PROJECT ? loadProjectStore(ROOT) : load(ROOT));

const scopeNote = IS_PROJECT
  ? ` Paths are project-relative — <repo>/path/to/file — across ${MEMBERS.length} repositories: ${MEMBERS.join(", ")}.`
  : "";

const KIND = z.enum(Object.keys(KINDS));

const text = (body) => ({ content: [{ type: "text", text: body }] });
const json = (body, value) => ({
  content: [{ type: "text", text: body }],
  structuredContent: value,
});

const server = new McpServer({ name: "spring-java-agent-kit", version });

server.registerTool(
  "record_read",
  {
    title: "Read records",
    description:
      "Records from this repository's store: every one of a kind, or one by id. " +
      "Returns frontmatter as data and the body as prose. Kind is a parameter, " +
      "not a tool each.",
    inputSchema: {
      kind: KIND.optional().describe("decision, rule or functionality. Omit for all kinds."),
      id: z.string().optional().describe("A record id such as F0001. Omit for every record of the kind."),
    },
  },
  async ({ kind = null, id = null }) => {
    const store = await loadHere();
    const records = readRecords(store, { kind, id });
    if (records.length === 0) {
      return text(`spring-java-agent-kit: no record matches${kind ? ` kind ${kind}` : ""}${id ? ` id ${id}` : ""}.`);
    }
    return json(JSON.stringify(records, null, 2), { records });
  },
);

server.registerTool(
  "record_write",
  {
    title: "Write a record",
    description:
      "Create or update one record. Validates against the store it would join " +
      "BEFORE anything touches disk, so nothing can be written that the reader " +
      "cannot read back. An existing id updates its own file rather than " +
      "creating a second one. Returns the problems and writes nothing if it " +
      "would introduce any.",
    inputSchema: {
      kind: KIND,
      data: z
        .record(z.string(), z.any())
        .describe(
          "The frontmatter, as a mapping. Required fields depend on the kind — " +
            "all three need kind, id, status and name; a functionality also needs " +
            "coverage and touchpoints; a rule needs applies_to; a decision needs date.",
        ),
      body: z.string().describe("The reasoning, as markdown. Never parsed by any tool."),
      ...(IS_PROJECT
        ? {
            repo: z
              .enum(MEMBERS)
              .describe(
                "Which repository this record belongs to. Not routing — a record " +
                  "belongs to exactly one repository, and that is part of what it says.",
              ),
          }
        : {}),
    },
  },
  async ({ kind, data, body, repo = null }) => {
    // The one place a repository is named, and it is naming what the record
    // *belongs to* rather than where to send the call. Reading fans out; writing
    // cannot, because a record has one home and something has to say which.
    const store = IS_PROJECT ? await load(join(ROOT, repo)) : await load(ROOT);
    const result = await writeRecord(store, { kind, data, body });
    if (!result.written) {
      return json(
        `spring-java-agent-kit: not written — ${result.problems.length} problem${result.problems.length === 1 ? "" : "s"}.\n\n` +
          result.problems.map((p) => `  ${p}`).join("\n"),
        result,
      );
    }
    return json(`spring-java-agent-kit: wrote ${result.path}`, result);
  },
);

server.registerTool(
  "context_for_path",
  {
    title: "What the store knows about a file",
    description:
      "Given a file, the functionalities claiming it, EVERY OTHER PLACE those " +
      "functionalities live, and the rules whose applies_to globs match. The " +
      "siblings are the point: they surface the rest of an idea while scope is " +
      "being decided rather than at review. Coverage rides along, so a partial " +
      "record never reads as the whole answer.",
    inputSchema: {
      paths: z.array(z.string()).min(1).describe(`File paths.${scopeNote}`),
    },
  },
  async ({ paths }) => {
    const store = await loadHere();
    const results = paths.map((p) => contextForPath(store, p));
    return json(results.map(renderContext).join("\n\n"), { results });
  },
);

server.registerTool(
  "touchpoints_propose",
  {
    title: "Where else a functionality might live",
    description:
      "The seeded sweep. Given somewhere a functionality already lives — paths, " +
      "or a functionality id to seed from everything it already claims — it " +
      "proposes where else, by distinctive identifiers and resolved import " +
      "edges. Already-recorded paths are excluded, so the answer is what is " +
      "missing. CANDIDATES, never touchpoints: a person confirms each one and " +
      "gives it a role.",
    inputSchema: {
      targets: z.array(z.string()).min(1).describe(`File paths, or functionality ids such as F0001.${scopeNote}`),
      ignore: z.array(z.string()).optional().describe("Extra globs to keep out of the sweep."),
      limit: z.number().int().positive().optional().describe("Maximum candidates. Default 40."),
    },
  },
  async ({ targets, ignore = [], limit = 40 }) => {
    const store = await loadHere();
    const { seeds, known, missing } = resolveSeeds(store, targets);
    if (missing.length > 0) {
      return text(`spring-java-agent-kit: no functionality ${missing.join(", ")} in this store.`);
    }
    const result = await propose(store, {
      seeds,
      known,
      ignore: [...(store.config?.ignore ?? []), ...ignore],
      limit,
    });
    return json(renderPropose(result), result);
  },
);

server.registerTool(
  "unclaimed",
  {
    title: "What a change touched that nothing claims",
    description:
      "The reverse lookup inverted over a change: files it touched that no " +
      "functionality claims. Two lists — unclaimed files on ground where a " +
      "functionality has already been worked, where a record is most likely " +
      "missing a touchpoint; then unclaimed files on ground nobody has worked " +
      "yet, named rather than counted. Reports; never blocks.",
    inputSchema: {
      paths: z.array(z.string()).min(1).describe(`The files the change touched.${scopeNote}`),
    },
  },
  async ({ paths }) => {
    const store = await loadHere();
    const result = unclaimed(store, paths);
    return json(renderUnclaimed(result), result);
  },
);

server.registerTool(
  "check",
  {
    title: "Validate every record",
    description:
      "R0001's mechanism, callable. Every record parses, carries its required " +
      "fields, uses a known status, and — for functionalities — every " +
      "touchpoint without an owner names a path that exists.",
    inputSchema: {},
  },
  async () => {
    // Validation is the one thing that does **not** read the project as one
    // store. A touchpoint's existence, an id's uniqueness and a store's missing
    // directories are all facts about one repository, so each member is judged
    // as itself and the findings are gathered afterwards, each naming its repo.
    if (IS_PROJECT) {
      const project = await loadProject(ROOT);
      const problems = await validateProject(project);
      const n = project.stores.reduce((t, m) => t + m.store.records.length, 0);
      return json(
        problems.length === 0
          ? `spring-java-agent-kit: ${n} records ok across ${project.stores.length} of ${project.named.length} repositories`
          : `spring-java-agent-kit: ${problems.length} problem${problems.length === 1 ? "" : "s"}\n\n` +
              problems.map((p) => `  ${p}`).join("\n"),
        { ok: problems.length === 0, problems },
      );
    }
    const store = await load(ROOT);
    const problems = await validate(store);
    return json(
      problems.length === 0
        ? `spring-java-agent-kit: ${store.records.length} records ok`
        : `spring-java-agent-kit: ${problems.length} problem${problems.length === 1 ? "" : "s"}\n\n` +
            problems.map((p) => `  ${p}`).join("\n"),
      { ok: problems.length === 0, problems },
    );
  },
);

await server.connect(new StdioServerTransport());
