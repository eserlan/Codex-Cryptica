/**
 * Post-build script: report what the `/` route loads up front and fail if
 * anything on the denylist is on that path.
 *
 * `/` is served by `routes/(app)/+page.svelte`, so the entry graph is the
 * start/app entries plus the root layout, the `(app)` layout and the `(app)`
 * page nodes. Which node numbers those are is read from the route dictionary
 * in the built `app.js`, never hard-coded. Only static `imports` are
 * followed; `dynamicImports` are loaded on demand and so are fine.
 *
 * The modules inside each chunk come from the chunk's source map (`sources`).
 * Workers built from `?worker` imports are only referenced by URL string
 * (`workers/<name>-<hash>.js`), never by manifest `imports`, so they are found
 * by matching that string in the chunk code.
 *
 * Reads an existing build, builds nothing. Run in `apps/web` after
 * `vite build` (the `build` script does this). The pure functions are
 * exported for check-entry-graph.test.js; everything below the direct-run
 * guard is a thin CLI wrapper.
 */

import { existsSync, readFileSync } from "fs";
import { resolve, dirname, join } from "path";
import { fileURLToPath } from "url";
import { gzipSync } from "zlib";

/**
 * Patterns (substrings) that must not appear in the entry graph of `/`, as a
 * module path or a worker file. To keep something else off `/`, add it here.
 */
export const ENTRY_GRAPH_DENYLIST = [
  "oracle.worker",
  "proposer.worker",
  "@tiptap/",
  "prosemirror-",
  "flexsearch",
  "node_modules/peerjs/",
  "campaign-generator-registry",
  "src/lib/config/help-articles.ts",
  "packages/ai-engine/src/client-manager.ts",
  "packages/graph-engine/src/",
  "packages/adventure-engine/src/",
  "services/adventure/artwork/artwork-catalogue-loader",
  "src/lib/stores/oracle/adventure-manager.svelte.ts",
  "layout.worker",
  "packages/gdrive-sync/src/",
  "cytoscape",
  "node_modules/three/",
  "packages/graph-lab-engine/src/",
  "src/lib/cloud-bridge/p2p/",
  "packages/cloud-backup-sync/src/",
  "packages/stat-sheet-engine/src/",
  "src/lib/stores/vtt/",
  "packages/help-engine/src/",
  "packages/proposer/src/",
  "node_modules/@google/generative-ai/",
  "src/lib/content/changelog/releases.json",
  "packages/solo-session-engine/src/",
  "src/lib/stores/solo-session-instance.ts",
  "packages/oracle-engine/src/",
  "src/lib/stores/oracle.svelte.ts",
  "packages/random-source-engine/src/",
  "src/lib/features/random/index.ts",
  "src/lib/stores/guest-chat.svelte.ts",
  "packages/audio-engine/src/",
  "packages/ai-engine/src/vault-tools.ts",
];

/** Heavy runtime that must stay off the first-load graph of public marketing routes. */
export const MARKETING_ROUTE_DENYLIST = [
  "campaign-generator-registry",
  // Keep pure error classification available to render local/offline forms.
  // The model manager/client and generation services are action-only.
  "packages/ai-engine/src/client-manager.ts",
  "packages/ai-engine/src/direct-ai-client.ts",
  "packages/ai-engine/src/text-generation-",
  "packages/ai-engine/src/image-generation.service.ts",
  "packages/ai-engine/src/context-retrieval.service.ts",
  "packages/adventure-engine/src/",
  "@tiptap/",
  "prosemirror-",
  "cytoscape",
  "packages/graph-engine/src/",
  "src/lib/stores/vault.svelte.ts",
  "src/lib/stores/canvas-registry.svelte.ts",
  "packages/vault-engine/src/",
  "node_modules/dexie/",
];

/** Light marketing routes must not retain heavy schema catalogue, silhouette, or game-system modules. */
export const LIGHT_ROUTE_SCHEMA_DENYLIST = [
  ...MARKETING_ROUTE_DENYLIST,
  "packages/schema/src/art-direction-catalogue.ts",
  "packages/schema/src/silhouettes/",
  "packages/schema/src/game-system.ts",
];

/** Answer detail pages must never pull the eager metadata glob, registry, or loader into the client bundle. */
export const ANSWER_DETAIL_ROUTE_DENYLIST = [
  ...LIGHT_ROUTE_SCHEMA_DENYLIST,
  "packages/schema/src/stat-sheet.ts",
  "discover-metadata.vite.ts",
  "answers/pages/metadata",
  "answers/metadata-registry.ts",
  "answers/pages/related.ts",
  "answers/loader.ts",
];

/** All-slug generator data modules and lazy/server-only modules kept off [slug] static entry graphs. */
export const GENERATOR_SLUG_DENYLIST = [
  ...MARKETING_ROUTE_DENYLIST,
  "generator-page-meta.ts",
  "generator-page-guides.ts",
  "generator-page-drafts",
  "QuickNamesPanel.svelte",
  "generator-page-bootstrap.ts",
  "generator-page-server-data.ts",
  "services/seo/generator-config.ts",
  "generator-page-character-defaults.ts",
  "generator-page-setting-defaults.ts",
  "generator-page-adventure-defaults.ts",
  "public-adventure.ts",
  "public-one-shot.ts",
  "public-business.ts",
  "public-dungeon.ts",
  "public-faction.ts",
  "public-quest.ts",
  "public-names.ts",
  "public-point-crawl.ts",
];

/** Public tool pages must not pull artwork catalogue or matching tables into the static entry graph. */
export const GENERATOR_TOOLS_DENYLIST = [
  ...MARKETING_ROUTE_DENYLIST,
  "packages/adventure-artwork-engine/src/catalogue.ts",
  "packages/adventure-artwork-engine/src/matching.ts",
];

/** Heavy runtime that must stay off the first-load graph of public generators. */
export const GENERATOR_ROUTE_CHECKS = [
  {
    route: "/(marketing)/generators/[slug=generator_slug]",
    denylist: GENERATOR_SLUG_DENYLIST,
  },
  {
    route: "/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]",
    denylist: GENERATOR_SLUG_DENYLIST,
  },
  {
    route: "/(marketing)/tools/session-prep-builder",
    denylist: GENERATOR_TOOLS_DENYLIST,
  },
  {
    route: "/(marketing)/tools/idea-developer",
    denylist: GENERATOR_TOOLS_DENYLIST,
  },
];

/** Representative marketing routes checked alongside `/` on every build. */
export const MARKETING_ROUTE_CHECKS = [
  {
    route: "/(marketing)/for/[slug]",
    denylist: LIGHT_ROUTE_SCHEMA_DENYLIST,
  },
  {
    route: "/(marketing)/answers/[slug]",
    denylist: ANSWER_DETAIL_ROUTE_DENYLIST,
  },
].concat(GENERATOR_ROUTE_CHECKS);

/**
 * Per-route compressed (gzip) static JS+CSS budgets in KiB (~17% headroom
 * above measured production baselines). Shared chunks are counted once per
 * route. To update a budget intentionally after a justified bundle change,
 * run `cd apps/web && bun run build`, review the reported gzip totals, and
 * adjust the route's entry here with a brief note in the PR description.
 */
export const ROUTE_GZIP_BUDGETS_KB = {
  // #6503 slice 1+2 + #6505 slice 2 measured: 527.09 KiB gzip.
  "/(app)": 565,
  // #6503 slice 1+2 + #6505 slice 2 measured: 212.85 KiB gzip.
  "/(marketing)/for/[slug]": 245,
  // #6503 slice 1+2 + #6505 slice 2 measured: 188.03 KiB gzip.
  "/(marketing)/answers/[slug]": 220,
  // #6503 slice 2 drops artwork catalogue/matching (~-13.94 KiB vs 7a6dcef): 597.07 / 597.08 KiB gzip.
  "/(marketing)/generators/[slug=generator_slug]": 645,
  "/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]": 645,
  // #6503 slice 2 drops artwork barrel (~-16.36 KiB vs 7a6dcef): 406.66 KiB gzip.
  "/(marketing)/tools/session-prep-builder": 435,
  // #6503 slice 2 drops artwork barrel (~-16.36 KiB vs 7a6dcef): 396.12 KiB gzip.
  "/(marketing)/tools/idea-developer": 425,
};

const MANIFEST_PATH = ".svelte-kit/output/client/.vite/manifest.json";
const WORKER_REF = /workers\/[\w.-]+-[\w-]+\.js/g;

/** Strips the `../` prefixes a source map puts in front of repo paths. */
export function normalizeSource(source) {
  return source.replace(/^(\.\.\/)+/, "");
}

/** The built `app.js` manifest entry (holds the route dictionary). */
export function findAppEntry(manifest) {
  return Object.values(manifest).find(
    (item) => item.isEntry && /\/app\.js$/.test(item.src ?? ""),
  );
}

/**
 * Manifest keys of the entries that serve `/`: the files under `entry/`
 * (start, app) and the root layout, `(app)` layout and `(app)` page nodes.
 */
export function findRootEntryKeys(manifest, appCode) {
  return findRouteEntryKeys(manifest, appCode, "/(app)");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Manifest entry nodes for one built route plus its shared layout nodes. */
export function findRouteEntryKeys(manifest, appCode, routePath) {
  const route = new RegExp(
    `${escapeRegExp(JSON.stringify(routePath))}:\\[([~-]?\\d+),\\[([\\d,~-]*)\\]\\]`,
  ).exec(appCode);
  if (!route) {
    throw new Error(
      `Could not find the "${routePath}" route in the built app.js`,
    );
  }
  // SvelteKit emits bitwise-NOT `~index` for routes with server loads (`+page.server.ts`),
  // which Rollup/esbuild may keep as `~index` or constant-fold to `-(index + 1)`.
  const decodeNodeIndex = (raw) => {
    if (raw.startsWith("~")) return Number(raw.slice(1));
    const n = Number(raw);
    return n < 0 ? ~n : n;
  };
  const nodeIndexes = new Set([0, decodeNodeIndex(route[1])]);
  for (const n of route[2].split(",").filter(Boolean))
    nodeIndexes.add(decodeNodeIndex(n));
  const keys = [];
  for (const [key, item] of Object.entries(manifest)) {
    if (!item.isEntry) continue;
    const node = /\/nodes\/(\d+)\.js$/.exec(item.src ?? "");
    if (item.file.startsWith("_app/immutable/entry/")) {
      keys.push(key);
    } else if (node && nodeIndexes.has(Number(node[1]))) {
      keys.push(key);
    }
  }
  return keys;
}

/** Every manifest key reachable from `startKeys` through static `imports`. */
export function collectStaticClosure(manifest, startKeys) {
  const seen = new Set();
  const queue = [...startKeys];
  while (queue.length > 0) {
    const key = queue.pop();
    if (seen.has(key)) continue;
    const item = manifest[key];
    if (!item) {
      throw new Error(`Manifest has no entry for imported chunk "${key}"`);
    }
    seen.add(key);
    queue.push(...(item.imports ?? []));
  }
  return seen;
}

/**
 * Walks the entry graph. `readText(file)` returns a build file's text relative
 * to `_app`'s parent (the build dir), or null when it does not exist.
 */
export function analyzeEntryGraph({ manifest, readText }) {
  return analyzeRouteEntryGraph({ manifest, readText, routePath: "/(app)" });
}

function addChunkRef(map, name, chunk) {
  map.set(name, [...(map.get(name) ?? []), chunk]);
}

function measureGzipBytes(text) {
  return gzipSync(Buffer.from(text, "utf8")).length;
}

function inspectJsChunk(item, readText, modules, workers) {
  const file = item.file;
  const code = readText(file);
  if (code === null) throw new Error(`Missing build file ${file}`);
  // Vite's JSON plugin emits empty `sources` in the chunk sourcemap, so track
  // the `releases` manifest chunk name explicitly for denylist enforcement.
  if (item.name === "releases") {
    addChunkRef(modules, "src/lib/content/changelog/releases.json", file);
  }
  // Rollup emits no map for some tiny helper chunks; they list no modules.
  const map = readText(`${file}.map`);
  const sources = map === null ? [] : (JSON.parse(map).sources ?? []);
  for (const source of sources) {
    addChunkRef(modules, normalizeSource(source), file);
  }
  for (const ref of new Set(code.match(WORKER_REF) ?? [])) {
    addChunkRef(workers, ref, file);
  }
  return { gzipBytes: measureGzipBytes(code), hasMap: map === null ? 0 : 1 };
}

function measureCssFiles(seenCss, readText) {
  let cssGzipBytes = 0;
  for (const cssFile of seenCss) {
    const css = readText(cssFile);
    if (css === null) throw new Error(`Missing build file ${cssFile}`);
    cssGzipBytes += measureGzipBytes(css);
  }
  return cssGzipBytes;
}

/** Analyze one route's static module graph and compressed JS+CSS totals; dynamic imports are excluded. */
export function analyzeRouteEntryGraph({ manifest, readText, routePath }) {
  const appItem = findAppEntry(manifest);
  if (!appItem) throw new Error("Manifest has no app.js entry");
  const appCode = readText(appItem.file);
  if (appCode === null) throw new Error(`Missing build file ${appItem.file}`);

  const keys = collectStaticClosure(
    manifest,
    findRouteEntryKeys(manifest, appCode, routePath),
  );
  const seenJs = new Set();
  const seenCss = new Set();
  const modules = new Map(); // module -> chunk files
  const workers = new Map(); // worker file -> chunk files
  let jsGzipBytes = 0;
  let foundMaps = 0;

  for (const key of keys) {
    const item = manifest[key];
    for (const cssFile of item.css ?? []) seenCss.add(cssFile);
    if (item.file.endsWith(".css")) seenCss.add(item.file);
    else if (item.file.endsWith(".js") && !seenJs.has(item.file)) {
      seenJs.add(item.file);
      const chunk = inspectJsChunk(item, readText, modules, workers);
      jsGzipBytes += chunk.gzipBytes;
      foundMaps += chunk.hasMap;
    }
  }
  if (seenJs.size > 0 && foundMaps === 0) {
    throw new Error(
      `No sourcemaps found for ${routePath} (${seenJs.size} JS chunks); refusing to skip module denylist checks.`,
    );
  }

  const cssGzipBytes = measureCssFiles(seenCss, readText);
  return {
    routePath,
    chunks: [...seenJs].sort(),
    cssFiles: [...seenCss].sort(),
    jsGzipBytes,
    cssGzipBytes,
    totalGzipBytes: jsGzipBytes + cssGzipBytes,
    modules,
    workers,
  };
}

/** Formats bytes as KiB with two decimal places. */
export function formatKb(bytes) {
  return (bytes / 1024).toFixed(2);
}

/** Returns a clear error message if a route exceeds its gzip JS+CSS budget. */
export function findBudgetViolations(
  graph,
  routeBudgetsKb = ROUTE_GZIP_BUDGETS_KB,
) {
  const budgetKb = routeBudgetsKb?.[graph.routePath];
  if (typeof budgetKb !== "number") return [];
  const budgetBytes = budgetKb * 1024;
  if (graph.totalGzipBytes <= budgetBytes) return [];
  return [
    `Gzip budget exceeded for ${graph.routePath}: measured ${formatKb(graph.totalGzipBytes)} KB (JS ${formatKb(graph.jsGzipBytes)} KB, CSS ${formatKb(graph.cssGzipBytes)} KB) > budget ${budgetKb.toFixed(2)} KB. Update ROUTE_GZIP_BUDGETS_KB in apps/web/scripts/check-entry-graph.mjs if this increase is intentional.`,
  ];
}

/** Formats one route's static asset count and gzip size summary. */
export function formatRouteBudgetSummary(
  graph,
  routeBudgetsKb = ROUTE_GZIP_BUDGETS_KB,
) {
  const budgetKb = routeBudgetsKb?.[graph.routePath];
  const budgetNote =
    typeof budgetKb === "number" ? ` [budget: ${budgetKb.toFixed(2)} KB]` : "";
  return `Static assets on ${graph.routePath}: ${formatKb(graph.totalGzipBytes)} KB gzip (JS ${formatKb(graph.jsGzipBytes)} KB / ${graph.chunks.length} files, CSS ${formatKb(graph.cssGzipBytes)} KB / ${graph.cssFiles.length} files)${budgetNote}`;
}

/** One message per denylisted module or worker on the graph. */
export function findViolations(graph, denylist = ENTRY_GRAPH_DENYLIST) {
  const violations = [];
  for (const [kind, map] of [
    ["module", graph.modules],
    ["worker", graph.workers],
  ]) {
    for (const [name, chunkFiles] of map) {
      const pattern = denylist.find((p) => name.includes(p));
      if (pattern) {
        violations.push(
          `Denylisted ${kind} "${name}" (matches "${pattern}") is on the entry graph of ${graph.routePath ?? "/"} in chunk ${chunkFiles.join(", ")}`,
        );
      }
    }
  }
  return violations;
}

/** Formats the printed listing. */
export function formatReport(graph) {
  return [
    `Chunks on the entry graph of / (${graph.chunks.length}):`,
    ...graph.chunks.map((c) => `  ${c}`),
    `Modules (${graph.modules.size}):`,
    ...[...graph.modules.keys()].sort().map((m) => `  ${m}`),
    `Workers (${graph.workers.size}):`,
    ...[...graph.workers.keys()].sort().map((w) => `  ${w}`),
  ].join("\n");
}

/**
 * Runs the check against a build. Returns `{ errors, report }`; `errors` is
 * empty when the build passes.
 */
export function checkEntryGraph({
  appDir,
  denylist = ENTRY_GRAPH_DENYLIST,
  generatorRouteChecks = MARKETING_ROUTE_CHECKS,
  routeBudgetsKb = ROUTE_GZIP_BUDGETS_KB,
  exists = existsSync,
  read = (path) => readFileSync(path, "utf8"),
}) {
  const manifestPath = join(appDir, MANIFEST_PATH);
  const buildDir = join(appDir, "build");
  const clientDir = join(appDir, ".svelte-kit/output/client");
  if (!exists(manifestPath)) {
    return {
      errors: [`Client manifest not found: ${manifestPath}`],
      report: "",
    };
  }
  if (!exists(buildDir)) {
    return { errors: [`Build output not found: ${buildDir}`], report: "" };
  }
  try {
    const manifest = JSON.parse(read(manifestPath));
    const readText = (file) => {
      const path = join(buildDir, file);
      if (exists(path)) return read(path);
      if (!file.endsWith(".map")) return null;
      const fallback = join(clientDir, file);
      return exists(fallback) ? read(fallback) : null;
    };
    const graph = analyzeEntryGraph({ manifest, readText });
    const routeGraphs = generatorRouteChecks.map(({ route }) =>
      analyzeRouteEntryGraph({ manifest, readText, routePath: route }),
    );
    const errors = [
      ...findViolations(graph, denylist),
      ...findBudgetViolations(graph, routeBudgetsKb),
      ...routeGraphs.flatMap((routeGraph, index) => [
        ...findViolations(routeGraph, generatorRouteChecks[index].denylist),
        ...findBudgetViolations(routeGraph, routeBudgetsKb),
      ]),
    ];
    const routeSummary = [graph, ...routeGraphs].map((routeGraph) =>
      formatRouteBudgetSummary(routeGraph, routeBudgetsKb),
    );
    return {
      errors,
      report: [formatReport(graph), ...routeSummary].join("\n"),
    };
  } catch (err) {
    return {
      errors: [err instanceof Error ? err.message : String(err)],
      report: "",
    };
  }
}

const __filename = fileURLToPath(import.meta.url);

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  const { errors, report } = checkEntryGraph({
    appDir: resolve(dirname(__filename), ".."),
  });
  if (report) console.log(report);
  if (errors.length > 0) {
    for (const error of errors) console.error(`check-entry-graph: ${error}`);
    process.exit(1);
  }
  console.log(
    "check-entry-graph: no denylisted modules or workers on checked routes",
  );
}
