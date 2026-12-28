import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join, resolve } from "path";
import {
  ANSWER_DETAIL_ROUTE_DENYLIST,
  ENTRY_GRAPH_DENYLIST,
  GENERATOR_SLUG_DENYLIST,
  GENERATOR_TOOLS_DENYLIST,
  LIGHT_ROUTE_SCHEMA_DENYLIST,
  analyzeEntryGraph,
  analyzeRouteEntryGraph,
  checkEntryGraph,
  collectStaticClosure,
  findBudgetViolations,
  findViolations,
  GENERATOR_ROUTE_CHECKS,
  MARKETING_ROUTE_CHECKS,
  normalizeSource,
  ROUTE_GZIP_BUDGETS_KB,
} from "./check-entry-graph.mjs";

const NODES = "src/.svelte-kit/generated/build/client-optimized";

/** A small build: start/app entries, root layout, (app) layout and page. */
function fixture({
  pageImports = ["_a.js"],
  extraFiles = {},
  extraRoutes = [],
} = {}) {
  const manifest = {
    [`${NODES}/app.js`]: {
      file: "_app/immutable/entry/app.js",
      src: `${NODES}/app.js`,
      isEntry: true,
      imports: ["_a.js"],
    },
    "start.js": {
      file: "_app/immutable/entry/start.js",
      src: "start.js",
      isEntry: true,
    },
    [`${NODES}/nodes/0.js`]: {
      file: "_app/immutable/nodes/0.js",
      src: `${NODES}/nodes/0.js`,
      isEntry: true,
    },
    [`${NODES}/nodes/2.js`]: {
      file: "_app/immutable/nodes/2.js",
      src: `${NODES}/nodes/2.js`,
      isEntry: true,
    },
    [`${NODES}/nodes/4.js`]: {
      file: "_app/immutable/nodes/4.js",
      src: `${NODES}/nodes/4.js`,
      isEntry: true,
      imports: pageImports,
    },
    [`${NODES}/nodes/3.js`]: {
      file: "_app/immutable/nodes/3.js",
      src: `${NODES}/nodes/3.js`,
      isEntry: true,
    },
    // A node for another route: must not be walked.
    [`${NODES}/nodes/9.js`]: {
      file: "_app/immutable/nodes/9.js",
      src: `${NODES}/nodes/9.js`,
      isEntry: true,
      imports: ["_other.js"],
    },
    "_a.js": { file: "_app/immutable/chunks/a.js" },
    "_b.js": { file: "_app/immutable/chunks/b.js" },
    "_other.js": { file: "_app/immutable/chunks/other.js" },
  };
  for (const { node, imports = ["_a.js"] } of extraRoutes) {
    manifest[`${NODES}/nodes/${node}.js`] = {
      file: `_app/immutable/nodes/${node}.js`,
      src: `${NODES}/nodes/${node}.js`,
      isEntry: true,
      imports,
    };
    extraFiles[`_app/immutable/nodes/${node}.js`] = "";
  }
  const files = {
    "_app/immutable/entry/app.js": `x={"/(app)":[4,[2]],"/other":[9],${extraRoutes.map(({ routePath, node }) => `${JSON.stringify(routePath)}:[${node},[3]]`).join(",")}}`,
    "_app/immutable/entry/start.js": "",
    "_app/immutable/nodes/0.js": "",
    "_app/immutable/nodes/2.js": "",
    "_app/immutable/nodes/4.js": "",
    "_app/immutable/nodes/3.js": "",
    "_app/immutable/nodes/9.js": "",
    "_app/immutable/chunks/a.js": "export {}",
    "_app/immutable/chunks/b.js": "export {}",
    "_app/immutable/chunks/other.js":
      'new Worker("workers/oracle.worker-AbC123.js")',
    ...extraFiles,
  };
  for (const file of Object.keys(files)) {
    if (!files[`${file}.map`] && file.endsWith(".js")) {
      files[`${file}.map`] = JSON.stringify({
        sources: [`../../../src/${file.split("/").pop()}.ts`],
      });
    }
  }
  return { manifest, files, readText: (file) => files[file] ?? null };
}

describe("normalizeSource", () => {
  it("drops leading ../ segments", () => {
    expect(normalizeSource("../../../src/a.ts")).toBe("src/a.ts");
  });
});

describe("collectStaticClosure", () => {
  it("follows imports but not dynamicImports", () => {
    const manifest = {
      a: { file: "a.js", imports: ["b"], dynamicImports: ["c"] },
      b: { file: "b.js" },
      c: { file: "c.js" },
    };
    expect([...collectStaticClosure(manifest, ["a"])].sort()).toEqual([
      "a",
      "b",
    ]);
  });
});

describe("analyzeEntryGraph / findViolations", () => {
  it("passes a clean graph and lists modules without walking other routes", () => {
    const graph = analyzeEntryGraph(fixture());
    expect(findViolations(graph)).toEqual([]);
    expect(graph.modules.has("src/a.js.ts")).toBe(true);
    expect(graph.chunks).not.toContain("_app/immutable/chunks/other.js");
    expect(graph.workers.size).toBe(0);
  });

  it("fails a denylisted module reached by a static import and names module and chunk", () => {
    const f = fixture({
      pageImports: ["_a.js", "_b.js"],
      extraFiles: {
        "_app/immutable/chunks/b.js.map": JSON.stringify({
          sources: ["../../../src/lib/workers/oracle.worker.ts"],
        }),
      },
    });
    const violations = findViolations(analyzeEntryGraph(f));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("src/lib/workers/oracle.worker.ts");
    expect(violations[0]).toContain("_app/immutable/chunks/b.js");
  });

  it("fails a worker file referenced from a statically reached chunk", () => {
    const f = fixture({
      extraFiles: {
        "_app/immutable/chunks/a.js":
          'new Worker(new URL("workers/proposer.worker-Zx9_y.js", import.meta.url))',
      },
    });
    const violations = findViolations(analyzeEntryGraph(f));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("workers/proposer.worker-Zx9_y.js");
    expect(violations[0]).toContain("_app/immutable/chunks/a.js");
  });

  it("passes a denylisted module reachable only through dynamicImports", () => {
    const f = fixture();
    f.manifest["_a.js"].dynamicImports = ["_other.js"];
    expect(findViolations(analyzeEntryGraph(f))).toEqual([]);
  });

  it("still scans a chunk that has no source map for workers", () => {
    const f = fixture({
      extraFiles: {
        "_app/immutable/chunks/a.js":
          'new Worker("workers/oracle.worker-Zx9_y.js")',
      },
    });
    const read = f.readText;
    const graph = analyzeEntryGraph({
      manifest: f.manifest,
      readText: (file) => (file.endsWith("a.js.map") ? null : read(file)),
    });
    expect(findViolations(graph)).toHaveLength(1);
  });

  it("uses the denylist it is given", () => {
    const graph = analyzeEntryGraph(fixture());
    expect(findViolations(graph, ["src/a.js"])).toHaveLength(1);
  });

  it("keeps deferred Help, AI, graph, and Drive modules off the root entry", () => {
    expect(ENTRY_GRAPH_DENYLIST).toEqual([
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
    ]);
  });

  it("rejects deferred proposer, generative-ai, and releases.json modules when statically imported", () => {
    const f = fixture({
      pageImports: ["_a.js", "_b.js", "_releases.js"],
      extraFiles: {
        "_app/immutable/chunks/a.js.map": JSON.stringify({
          sources: [
            "../../../packages/proposer/src/service.ts",
            "../../../node_modules/@google/generative-ai/dist/index.mjs",
          ],
        }),
        "_app/immutable/chunks/releases.js": "export default [];",
        "_app/immutable/chunks/releases.js.map": JSON.stringify({
          sources: [],
        }),
      },
    });
    f.manifest["_releases.js"] = {
      file: "_app/immutable/chunks/releases.js",
      name: "releases",
    };

    const violations = findViolations(analyzeEntryGraph(f));
    expect(violations).toHaveLength(3);
    expect(violations.some((v) => v.includes("packages/proposer/src/"))).toBe(
      true,
    );
    expect(
      violations.some((v) => v.includes("node_modules/@google/generative-ai/")),
    ).toBe(true);
    expect(
      violations.some((v) =>
        v.includes("src/lib/content/changelog/releases.json"),
      ),
    ).toBe(true);
  });

  it("rejects deferred solo-session-engine and solo-session-instance modules when statically imported", () => {
    const f = fixture({
      pageImports: ["_a.js"],
      extraFiles: {
        "_app/immutable/chunks/a.js.map": JSON.stringify({
          sources: [
            "../../../packages/solo-session-engine/src/session.ts",
            "../../../src/lib/stores/solo-session-instance.ts",
          ],
        }),
      },
    });

    const violations = findViolations(analyzeEntryGraph(f));
    expect(violations).toHaveLength(2);
    expect(
      violations.some((v) => v.includes("packages/solo-session-engine/src/")),
    ).toBe(true);
    expect(
      violations.some((v) =>
        v.includes("src/lib/stores/solo-session-instance.ts"),
      ),
    ).toBe(true);
  });

  it("rejects deferred oracle, random-source, guest-chat, audio-engine, and vault-tools modules when statically imported", () => {
    const f = fixture({
      pageImports: ["_a.js"],
      extraFiles: {
        "_app/immutable/chunks/a.js.map": JSON.stringify({
          sources: [
            "../../../packages/oracle-engine/src/index.ts",
            "../../../src/lib/stores/oracle.svelte.ts",
            "../../../packages/random-source-engine/src/index.ts",
            "../../../src/lib/features/random/index.ts",
            "../../../src/lib/stores/guest-chat.svelte.ts",
            "../../../packages/audio-engine/src/index.ts",
            "../../../packages/ai-engine/src/vault-tools.ts",
          ],
        }),
      },
    });

    const violations = findViolations(analyzeEntryGraph(f));
    expect(violations).toHaveLength(7);
    for (const pattern of [
      "packages/oracle-engine/src/",
      "src/lib/stores/oracle.svelte.ts",
      "packages/random-source-engine/src/",
      "src/lib/features/random/index.ts",
      "src/lib/stores/guest-chat.svelte.ts",
      "packages/audio-engine/src/",
      "packages/ai-engine/src/vault-tools.ts",
    ]) {
      expect(violations.some((v) => v.includes(pattern))).toBe(true);
    }
  });

  it("rejects deferred root modules when they re-enter the static closure", () => {
    const modules = new Map([
      ["src/lib/config/help-articles.ts", ["help.js"]],
      ["packages/ai-engine/src/client-manager.ts", ["ai.js"]],
      ["packages/graph-engine/src/index.ts", ["graph.js"]],
      ["packages/adventure-engine/src/index.ts", ["adventure.js"]],
      ["src/lib/stores/oracle/adventure-manager.svelte.ts", ["oracle.js"]],
      ["packages/gdrive-sync/src/index.ts", ["drive.js"]],
      ["@tiptap/core/dist/index.js", ["editor.js"]],
      ["prosemirror-model/dist/index.js", ["editor.js"]],
      ["cytoscape/dist/cytoscape.esm.js", ["graph.js"]],
    ]);
    const graph = {
      modules,
      workers: new Map([["workers/layout.worker-abc.js", ["graph.js"]]]),
    };

    expect(findViolations(graph)).toHaveLength(10);
  });
});

describe("generator route entry graphs", () => {
  it("checks the four public generator routes", () => {
    expect(GENERATOR_ROUTE_CHECKS.map(({ route }) => route)).toEqual([
      "/(marketing)/generators/[slug=generator_slug]",
      "/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]",
      "/(marketing)/tools/session-prep-builder",
      "/(marketing)/tools/idea-developer",
    ]);
  });

  it("rejects heavy modules reached through a route's transitive static imports", () => {
    const routePath = "/(marketing)/tools/session-prep-builder";
    const f = fixture({
      extraRoutes: [{ routePath, node: 10, imports: ["_a.js"] }],
      extraFiles: {
        "_app/immutable/chunks/a.js.map": JSON.stringify({
          sources: [
            "../../../packages/generator-engine/src/campaign-generator-registry.ts",
          ],
        }),
      },
    });
    const graph = analyzeRouteEntryGraph({
      manifest: f.manifest,
      readText: f.readText,
      routePath,
    });
    expect(findViolations(graph, ["campaign-generator-registry"])).toHaveLength(
      1,
    );
  });

  it("allows heavy modules reachable only through a dynamic import", () => {
    const routePath = "/(marketing)/tools/idea-developer";
    const f = fixture({
      extraRoutes: [{ routePath, node: 11, imports: ["_a.js"] }],
      extraFiles: {
        "_app/immutable/chunks/b.js.map": JSON.stringify({
          sources: ["../../../packages/ai-engine/src/index.ts"],
        }),
      },
    });
    f.manifest["_a.js"].dynamicImports = ["_b.js"];
    const graph = analyzeRouteEntryGraph({
      manifest: f.manifest,
      readText: f.readText,
      routePath,
    });
    expect(findViolations(graph, ["packages/ai-engine/src/"])).toEqual([]);
  });
  it("includes /for/[slug] and /answers/[slug] in MARKETING_ROUTE_CHECKS", () => {
    expect(MARKETING_ROUTE_CHECKS.map(({ route }) => route)).toEqual([
      "/(marketing)/for/[slug]",
      "/(marketing)/answers/[slug]",
      "/(marketing)/generators/[slug=generator_slug]",
      "/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]",
      "/(marketing)/tools/session-prep-builder",
      "/(marketing)/tools/idea-developer",
    ]);
  });

  it("rejects forbidden eager imports on /for/[slug] while allowing dynamic imports", () => {
    const routePath = "/(marketing)/for/[slug]";
    const eager = fixture({
      extraRoutes: [{ routePath, node: 12, imports: ["_a.js"] }],
      extraFiles: {
        "_app/immutable/chunks/a.js.map": JSON.stringify({
          sources: ["../../../packages/graph-engine/src/index.ts"],
        }),
      },
    });
    const eagerGraph = analyzeRouteEntryGraph({
      manifest: eager.manifest,
      readText: eager.readText,
      routePath,
    });
    const violations = findViolations(eagerGraph, [
      "packages/graph-engine/src/",
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain(routePath);
    expect(violations[0]).toContain("packages/graph-engine/src/index.ts");

    const lazy = fixture({
      extraRoutes: [{ routePath, node: 12, imports: ["_a.js"] }],
      extraFiles: {
        "_app/immutable/chunks/b.js.map": JSON.stringify({
          sources: ["../../../packages/graph-engine/src/index.ts"],
        }),
      },
    });
    lazy.manifest["_a.js"].dynamicImports = ["_b.js"];
    const lazyGraph = analyzeRouteEntryGraph({
      manifest: lazy.manifest,
      readText: lazy.readText,
      routePath,
    });
    expect(findViolations(lazyGraph, ["packages/graph-engine/src/"])).toEqual(
      [],
    );
  });

  it("applies GENERATOR_SLUG_DENYLIST to both [slug=generator_slug] routes and rejects all-slug data, QuickNamesPanel, and bootstrap modules", () => {
    const slugRoutes = [
      "/(marketing)/generators/[slug=generator_slug]",
      "/(marketing)/generators/[theme=theme_hub]/[slug=generator_slug]",
    ];
    for (const route of slugRoutes) {
      const check = GENERATOR_ROUTE_CHECKS.find(
        (entry) => entry.route === route,
      );
      expect(check?.denylist).toBe(GENERATOR_SLUG_DENYLIST);
    }

    const forbiddenSources = [
      "../../../src/lib/components/seo/generator-page-meta.ts",
      "../../../src/lib/components/seo/generator-page-guides.ts",
      "../../../src/lib/components/seo/generator-page-drafts.ts",
      "../../../src/lib/components/seo/generator-page-drafts-extended.ts",
      "../../../src/lib/components/seo/QuickNamesPanel.svelte",
      "../../../src/lib/components/seo/generator-page-bootstrap.ts",
      "../../../src/lib/components/seo/generator-page-server-data.ts",
      "../../../src/lib/services/seo/generator-config.ts",
      "../../../src/lib/components/seo/generator-page-character-defaults.ts",
      "../../../src/lib/components/seo/generator-page-setting-defaults.ts",
      "../../../src/lib/components/seo/generator-page-adventure-defaults.ts",
      "../../../packages/generator-engine/src/public-adventure.ts",
      "../../../packages/generator-engine/src/public-one-shot.ts",
      "../../../packages/generator-engine/src/public-business.ts",
      "../../../packages/generator-engine/src/public-dungeon.ts",
      "../../../packages/generator-engine/src/public-faction.ts",
      "../../../packages/generator-engine/src/public-quest.ts",
      "../../../packages/generator-engine/src/public-names.ts",
      "../../../packages/generator-engine/src/public-point-crawl.ts",
    ];

    for (const [index, routePath] of slugRoutes.entries()) {
      const leaky = fixture({
        extraRoutes: [{ routePath, node: 15 + index, imports: ["_a.js"] }],
        extraFiles: {
          "_app/immutable/chunks/a.js.map": JSON.stringify({
            sources: forbiddenSources,
          }),
        },
      });
      const leakyGraph = analyzeRouteEntryGraph({
        manifest: leaky.manifest,
        readText: leaky.readText,
        routePath,
      });
      const violations = findViolations(leakyGraph, GENERATOR_SLUG_DENYLIST);
      expect(violations).toHaveLength(forbiddenSources.length);
      for (const pattern of [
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
      ]) {
        expect(violations.some((msg) => msg.includes(pattern))).toBe(true);
      }

      const clean = fixture({
        extraRoutes: [{ routePath, node: 15 + index, imports: ["_a.js"] }],
        extraFiles: {
          "_app/immutable/chunks/a.js.map": JSON.stringify({
            sources: [
              "../../../src/lib/components/seo/GeneratorPageContent.svelte",
            ],
          }),
        },
      });
      const cleanGraph = analyzeRouteEntryGraph({
        manifest: clean.manifest,
        readText: clean.readText,
        routePath,
      });
      expect(findViolations(cleanGraph, GENERATOR_SLUG_DENYLIST)).toEqual([]);
    }
  });

  it("keeps decoupled shared SEO helpers, loaders, and forms free of heavy generator-engine barrel imports", () => {
    const seoDir = resolve(process.cwd(), "src/lib/components/seo");
    const forbiddenStaticImports = [
      /from\s+["']#lib\/services\/seo\/generator-config\.js["']/,
      /from\s+["']generator-engine\/public-(?:dungeon|faction|quest|names|point-crawl)["']/,
    ];
    const decoupledFiles = [
      "generator-page-local-generation.ts",
      "generator-page-generation.ts",
      "generator-theme-maps.ts",
      "generator-page-mount.ts",
      "generator-page-form-theme.ts",
      "generator-page-hub-state.ts",
      "quick-names.ts",
      "GeneratorPageContent.svelte",
      "GeneratorPageFormFields.svelte",
      "generator-page-form-loader.ts",
      "generator-page-defaults-loader.ts",
    ];
    for (const file of decoupledFiles) {
      const source = readFileSync(join(seoDir, file), "utf8");
      for (const pattern of forbiddenStaticImports) {
        expect(
          source,
          `${file} must not statically import ${pattern}`,
        ).not.toMatch(pattern);
      }
    }
  });

  it("decodes negative and ~node server-load indexes in app.js route dictionaries", () => {
    const routePath = "/(marketing)/generators/[slug=generator_slug]";
    for (const encodedNode of ["-35", "~34"]) {
      const f = fixture({
        extraRoutes: [{ routePath, node: 34, imports: ["_a.js"] }],
      });
      f.files["_app/immutable/entry/app.js"] =
        `x={"/(app)":[4,[2]],${JSON.stringify(routePath)}:[${encodedNode},[3]]}`;

      const graph = analyzeRouteEntryGraph({
        manifest: f.manifest,
        readText: f.readText,
        routePath,
      });
      expect(graph.chunks).toContain("_app/immutable/nodes/34.js");
      expect(graph.chunks).toContain("_app/immutable/nodes/3.js");
      expect(graph.chunks).toContain("_app/immutable/chunks/a.js");
    }
  });

  it("applies ANSWER_DETAIL_ROUTE_DENYLIST to /(marketing)/answers/[slug] and catches each forbidden module", () => {
    const answerRouteCheck = MARKETING_ROUTE_CHECKS.find(
      ({ route }) => route === "/(marketing)/answers/[slug]",
    );
    expect(answerRouteCheck?.denylist).toBe(ANSWER_DETAIL_ROUTE_DENYLIST);

    const forbiddenSources = [
      "../../../src/lib/content/answers/discover-metadata.vite.ts",
      "../../../src/lib/content/answers/pages/metadata.ts",
      "../../../src/lib/content/answers/metadata-registry.ts",
      "../../../src/lib/content/answers/pages/related.ts",
      "../../../src/lib/content/answers/loader.ts",
    ];
    const leaky = fixture({
      extraRoutes: [
        {
          routePath: "/(marketing)/answers/[slug]",
          node: 15,
          imports: ["_a.js"],
        },
      ],
      extraFiles: {
        "_app/immutable/chunks/a.js.map": JSON.stringify({
          sources: forbiddenSources,
        }),
      },
    });
    const leakyGraph = analyzeRouteEntryGraph({
      manifest: leaky.manifest,
      readText: leaky.readText,
      routePath: "/(marketing)/answers/[slug]",
    });
    const violations = findViolations(leakyGraph, ANSWER_DETAIL_ROUTE_DENYLIST);
    expect(violations).toHaveLength(forbiddenSources.length);
    for (const pattern of [
      "discover-metadata.vite.ts",
      "answers/pages/metadata",
      "answers/metadata-registry.ts",
      "answers/pages/related.ts",
      "answers/loader.ts",
    ]) {
      expect(violations.some((msg) => msg.includes(pattern))).toBe(true);
    }

    const clean = fixture({
      extraRoutes: [
        {
          routePath: "/(marketing)/answers/[slug]",
          node: 15,
          imports: ["_a.js"],
        },
      ],
      extraFiles: {
        "_app/immutable/chunks/a.js.map": JSON.stringify({
          sources: [
            "../../../src/lib/content/answers/path.ts",
            "../../../src/lib/content/answers/json-ld.ts",
          ],
        }),
      },
    });
    const cleanGraph = analyzeRouteEntryGraph({
      manifest: clean.manifest,
      readText: clean.readText,
      routePath: "/(marketing)/answers/[slug]",
    });
    expect(findViolations(cleanGraph, ANSWER_DETAIL_ROUTE_DENYLIST)).toEqual(
      [],
    );
  });

  it("enforces LIGHT_ROUTE_SCHEMA_DENYLIST on /for/[slug] and keeps heavy schema modules off /answers/[slug] and /for/[slug]", () => {
    const forCheck = MARKETING_ROUTE_CHECKS.find(
      ({ route }) => route === "/(marketing)/for/[slug]",
    );
    const answersCheck = MARKETING_ROUTE_CHECKS.find(
      ({ route }) => route === "/(marketing)/answers/[slug]",
    );
    expect(forCheck?.denylist).toBe(LIGHT_ROUTE_SCHEMA_DENYLIST);
    expect(answersCheck?.denylist).toBe(ANSWER_DETAIL_ROUTE_DENYLIST);

    const sharedForbidden = [
      "../../../packages/schema/src/art-direction-catalogue.ts",
      "../../../packages/schema/src/silhouettes/loader.ts",
      "../../../packages/schema/src/game-system.ts",
    ];
    for (const routePath of [
      "/(marketing)/for/[slug]",
      "/(marketing)/answers/[slug]",
    ]) {
      const denylist =
        routePath === "/(marketing)/answers/[slug]"
          ? ANSWER_DETAIL_ROUTE_DENYLIST
          : LIGHT_ROUTE_SCHEMA_DENYLIST;
      const leaky = fixture({
        extraRoutes: [{ routePath, node: 16, imports: ["_a.js"] }],
        extraFiles: {
          "_app/immutable/chunks/a.js.map": JSON.stringify({
            sources: [
              ...sharedForbidden,
              ...(routePath === "/(marketing)/answers/[slug]"
                ? ["../../../packages/schema/src/stat-sheet.ts"]
                : []),
            ],
          }),
        },
      });
      const leakyGraph = analyzeRouteEntryGraph({
        manifest: leaky.manifest,
        readText: leaky.readText,
        routePath,
      });
      const violations = findViolations(leakyGraph, denylist);
      expect(violations).toHaveLength(
        routePath === "/(marketing)/answers/[slug]" ? 4 : 3,
      );
      expect(
        violations.some((m) => m.includes("art-direction-catalogue.ts")),
      ).toBe(true);
      expect(violations.some((m) => m.includes("silhouettes/"))).toBe(true);
      expect(violations.some((m) => m.includes("game-system.ts"))).toBe(true);

      const clean = fixture({
        extraRoutes: [{ routePath, node: 16, imports: ["_a.js"] }],
        extraFiles: {
          "_app/immutable/chunks/a.js.map": JSON.stringify({
            sources: [
              "../../../packages/schema/src/theme.ts",
              "../../../packages/schema/src/theme-templates.ts",
            ],
          }),
        },
      });
      const cleanGraph = analyzeRouteEntryGraph({
        manifest: clean.manifest,
        readText: clean.readText,
        routePath,
      });
      expect(findViolations(cleanGraph, denylist)).toEqual([]);
    }
  });

  it("enforces GENERATOR_TOOLS_DENYLIST on /tools/session-prep-builder and /tools/idea-developer", () => {
    for (const routePath of [
      "/(marketing)/tools/session-prep-builder",
      "/(marketing)/tools/idea-developer",
    ]) {
      const check = GENERATOR_ROUTE_CHECKS.find(
        (entry) => entry.route === routePath,
      );
      expect(check?.denylist).toBe(GENERATOR_TOOLS_DENYLIST);

      const leaky = fixture({
        extraRoutes: [{ routePath, node: 17, imports: ["_a.js"] }],
        extraFiles: {
          "_app/immutable/chunks/a.js.map": JSON.stringify({
            sources: [
              "../../../packages/adventure-artwork-engine/src/catalogue.ts",
              "../../../packages/adventure-artwork-engine/src/matching.ts",
            ],
          }),
        },
      });
      const leakyGraph = analyzeRouteEntryGraph({
        manifest: leaky.manifest,
        readText: leaky.readText,
        routePath,
      });
      const violations = findViolations(leakyGraph, GENERATOR_TOOLS_DENYLIST);
      expect(violations).toHaveLength(2);
      expect(violations.some((m) => m.includes("catalogue.ts"))).toBe(true);
      expect(violations.some((m) => m.includes("matching.ts"))).toBe(true);

      const clean = fixture({
        extraRoutes: [{ routePath, node: 17, imports: ["_a.js"] }],
        extraFiles: {
          "_app/immutable/chunks/a.js.map": JSON.stringify({
            sources: [
              "../../../packages/adventure-artwork-engine/src/cues.ts",
              "../../../packages/adventure-artwork-engine/src/public-generator-cues.ts",
            ],
          }),
        },
      });
      const cleanGraph = analyzeRouteEntryGraph({
        manifest: clean.manifest,
        readText: clean.readText,
        routePath,
      });
      expect(findViolations(cleanGraph, GENERATOR_TOOLS_DENYLIST)).toEqual([]);
    }
  });

  it("places schema subpath aliases before bare schema in vite.config.ts and resolves narrow artwork subpath", async () => {
    const viteConfig = readFileSync(
      resolve(process.cwd(), "vite.config.ts"),
      "utf8",
    );
    const bareSchemaIdx = viteConfig.search(/\bschema:\s*resolve\(/);
    expect(bareSchemaIdx).toBeGreaterThan(-1);
    for (const subpath of [
      "schema/theme",
      "schema/theme-templates",
      "schema/jargon",
    ]) {
      const idx = viteConfig.indexOf(JSON.stringify(subpath));
      expect(
        idx,
        `${subpath} alias must exist in vite.config.ts`,
      ).toBeGreaterThan(-1);
      expect(
        idx,
        `${subpath} alias must precede bare schema prefix alias`,
      ).toBeLessThan(bareSchemaIdx);
    }

    const cuesMod =
      await import("@codex/adventure-artwork-engine/public-generator-cues");
    expect(typeof cuesMod.sanitizePublicGeneratorCues).toBe("function");
    expect(typeof cuesMod.suppressCoveredComponentCues).toBe("function");
  });

  it("decodes negative ~node server-load indexes in app.js route dictionaries", () => {
    const routePath = "/(marketing)/answers/[slug]";
    const f = fixture({
      extraRoutes: [{ routePath, node: 34, imports: ["_a.js"] }],
    });
    // SvelteKit encodes routes with +page.server.ts using bitwise-NOT `~34 === -35`.
    f.files["_app/immutable/entry/app.js"] =
      `x={"/(app)":[4,[2]],${JSON.stringify(routePath)}:[-35,[3]]}`;

    const graph = analyzeRouteEntryGraph({
      manifest: f.manifest,
      readText: f.readText,
      routePath,
    });
    expect(graph.chunks).toContain("_app/immutable/nodes/34.js");
    expect(graph.chunks).toContain("_app/immutable/nodes/3.js");
    expect(graph.chunks).toContain("_app/immutable/chunks/a.js");
  });

  it("fails clearly when a configured route cannot be resolved from app.js", () => {
    const f = fixture();
    expect(() =>
      analyzeRouteEntryGraph({
        manifest: f.manifest,
        readText: f.readText,
        routePath: "/(marketing)/does-not-exist",
      }),
    ).toThrow(
      'Could not find the "/(marketing)/does-not-exist" route in the built app.js',
    );
  });
});

describe("gzip budget enforcement", () => {
  it("defines calibrated budgets for / and every checked marketing route", () => {
    expect(ROUTE_GZIP_BUDGETS_KB["/(app)"]).toBeGreaterThan(0);
    for (const { route } of MARKETING_ROUTE_CHECKS) {
      expect(ROUTE_GZIP_BUDGETS_KB[route]).toBeGreaterThan(0);
    }
  });

  it("counts shared JS and CSS assets once per route and passes within budget", () => {
    const routePath = "/(marketing)/answers/[slug]";
    const f = fixture({
      extraRoutes: [{ routePath, node: 13, imports: ["_a.js", "_b.js"] }],
      extraFiles: {
        "_app/immutable/assets/shared.css": "body { color: white; }",
      },
    });
    f.manifest["_a.js"].css = ["_app/immutable/assets/shared.css"];
    f.manifest["_b.js"].css = ["_app/immutable/assets/shared.css"];
    f.manifest["_b.js"].imports = ["_a.js"];

    const graph = analyzeRouteEntryGraph({
      manifest: f.manifest,
      readText: f.readText,
      routePath,
    });
    expect(graph.cssFiles).toEqual(["_app/immutable/assets/shared.css"]);
    expect(graph.jsGzipBytes).toBeGreaterThan(0);
    expect(graph.cssGzipBytes).toBeGreaterThan(0);
    expect(graph.totalGzipBytes).toBe(graph.jsGzipBytes + graph.cssGzipBytes);
    expect(findBudgetViolations(graph, { [routePath]: 10 })).toEqual([]);
  });

  it("fails clearly when a route exceeds its gzip budget", () => {
    const routePath = "/(marketing)/for/[slug]";
    // Deterministic LCG payload so gzipped size reliably exceeds 1 KiB.
    let state = 0x12345678;
    const incompressible = Array.from({ length: 4096 }, () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return String.fromCharCode(33 + (state % 90));
    }).join("");
    const f = fixture({
      extraRoutes: [{ routePath, node: 14, imports: ["_a.js"] }],
      extraFiles: {
        "_app/immutable/chunks/a.js": `export const blob = ${JSON.stringify(incompressible)};`,
      },
    });

    const { errors } = checkEntryGraph({
      appDir: "/app",
      generatorRouteChecks: [{ route: routePath, denylist: [] }],
      routeBudgetsKb: { "/(app)": 100, [routePath]: 1 },
      exists: () => true,
      read: (path) =>
        path.endsWith("manifest.json")
          ? JSON.stringify(f.manifest)
          : f.readText(path.replace("/app/build/", "")),
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(routePath);
    expect(errors[0]).toContain("budget 1.00 KB");
    expect(errors[0]).toContain("ROUTE_GZIP_BUDGETS_KB");
  });
});

describe("checkEntryGraph", () => {
  it("uses the default root and public-route denylist for editor and graph leaks", () => {
    const publicRoutes = MARKETING_ROUTE_CHECKS.map(({ route }, index) => ({
      routePath: route,
      node: 20 + index,
      imports: ["_editor-graph.js"],
    }));
    const f = fixture({ extraRoutes: publicRoutes });
    f.manifest["_editor-graph.js"] = {
      file: "_app/immutable/chunks/editor-graph.js",
    };
    f.files["_app/immutable/chunks/editor-graph.js"] = "export {}";
    f.files["_app/immutable/chunks/editor-graph.js.map"] = JSON.stringify({
      sources: [
        "../../node_modules/@tiptap/core/dist/index.js",
        "../../packages/graph-engine/src/index.ts",
      ],
    });

    const { errors } = checkEntryGraph({
      appDir: "/app",
      exists: () => true,
      read: (path) =>
        path.endsWith("manifest.json")
          ? JSON.stringify(f.manifest)
          : f.readText(path.replace("/app/build/", "")),
    });

    expect(errors).toHaveLength(publicRoutes.length * 2);
    expect(errors.every((message) => message.includes("/(marketing)/"))).toBe(
      true,
    );
    expect(errors.some((message) => message.includes("@tiptap/core"))).toBe(
      true,
    );
    expect(
      errors.some((message) => message.includes("packages/graph-engine/src/")),
    ).toBe(true);
  });

  it("rejects vault, canvas registry, vault-engine, and dexie on marketing routes", () => {
    const publicRoutes = MARKETING_ROUTE_CHECKS.map(({ route }, index) => ({
      routePath: route,
      node: 20 + index,
      imports: ["_vault-leak.js"],
    }));
    const f = fixture({ extraRoutes: publicRoutes });
    f.manifest["_vault-leak.js"] = {
      file: "_app/immutable/chunks/vault-leak.js",
    };
    f.files["_app/immutable/chunks/vault-leak.js"] = "export {}";
    f.files["_app/immutable/chunks/vault-leak.js.map"] = JSON.stringify({
      sources: [
        "../../../src/lib/stores/vault.svelte.ts",
        "../../../src/lib/stores/canvas-registry.svelte.ts",
        "../../packages/vault-engine/src/repository.svelte.ts",
        "../../node_modules/dexie/dist/dexie.mjs",
      ],
    });

    const { errors } = checkEntryGraph({
      appDir: "/app",
      exists: () => true,
      read: (path) =>
        path.endsWith("manifest.json")
          ? JSON.stringify(f.manifest)
          : f.readText(path.replace("/app/build/", "")),
    });

    expect(errors).toHaveLength(publicRoutes.length * 4);
    expect(
      errors.some((m) => m.includes("src/lib/stores/vault.svelte.ts")),
    ).toBe(true);
    expect(errors.some((m) => m.includes("node_modules/dexie/"))).toBe(true);
  });

  it("reports a missing manifest as an error", () => {
    const { errors } = checkEntryGraph({
      appDir: "/nowhere",
      exists: () => false,
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("manifest not found");
  });

  it("reports a missing build directory as an error", () => {
    const manifest = join(
      "/app",
      ".svelte-kit/output/client/.vite/manifest.json",
    );
    const { errors } = checkEntryGraph({
      appDir: "/app",
      exists: (p) => p === manifest,
    });
    expect(errors[0]).toContain("Build output not found");
  });

  it("returns violations and a report for a build", () => {
    const f = fixture();
    const { errors, report } = checkEntryGraph({
      appDir: "/app",
      denylist: ["src/a.js"],
      generatorRouteChecks: [],
      exists: () => true,
      read: (path) =>
        path.endsWith("manifest.json")
          ? JSON.stringify(f.manifest)
          : f.readText(path.replace("/app/build/", "")),
    });
    expect(errors).toHaveLength(1);
    expect(report).toContain("Chunks on the entry graph");
  });

  it("fails loudly when a route graph has JS chunks but zero sourcemaps exist", () => {
    const f = fixture();
    const { errors } = checkEntryGraph({
      appDir: "/app",
      generatorRouteChecks: [],
      exists: (path) => !path.endsWith(".map"),
      read: (path) =>
        path.endsWith("manifest.json")
          ? JSON.stringify(f.manifest)
          : f.readText(path.replace("/app/build/", "")),
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("No sourcemaps found");
    expect(errors[0]).toContain("/(app)");
  });

  it("falls back to .svelte-kit/output/client/ when .map files are stripped from build/", () => {
    const f = fixture({
      pageImports: ["_a.js"],
      extraFiles: {
        "_app/immutable/chunks/a.js.map": JSON.stringify({
          sources: ["../../../src/lib/workers/oracle.worker.ts"],
        }),
      },
    });
    const { errors } = checkEntryGraph({
      appDir: "/app",
      generatorRouteChecks: [],
      exists: (path) => {
        if (path.startsWith("/app/build/") && path.endsWith(".map")) {
          return false;
        }
        return true;
      },
      read: (path) => {
        if (path.endsWith("manifest.json")) {
          return JSON.stringify(f.manifest);
        }
        const rel = path
          .replace("/app/build/", "")
          .replace("/app/.svelte-kit/output/client/", "");
        return f.readText(rel);
      },
    });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("src/lib/workers/oracle.worker.ts");
  });
});
