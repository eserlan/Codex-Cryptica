/** @vitest-environment jsdom */

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { THEMES, type WorldThemeId } from "schema";
import {
  factionConfig,
  oneShotConfig,
} from "#lib/services/seo/generator-config.js";
import { UIPersistence, UI_STORAGE_KEYS } from "#lib/stores/ui/persistence.js";
import {
  applyThemeTokensToDocument,
  resolveStylingTemplate,
} from "./theme-dom";
import { themeBootstrapScript } from "./theme-bootstrap";
import { GENERATOR_SLUGS } from "../components/seo/generator-slugs";
import {
  HUB_SLUG_TO_THEME_ID,
  SOCIAL_HUB_GENRE_TO_THEME,
  mapAlienRaceGenreToTheme,
  mapStarSystemGenreToTheme,
  mapWorldGenreToTheme,
  mapOneShotGenreToTheme,
  resolveHubGeneratorGenre,
  shouldSyncGeneratorTheme,
} from "../components/seo/generator-theme-maps";
import { themeToQuestGenre } from "#lib/services/seo/generator-config.js";
import { resolveWorldThemeId } from "../components/seo/generator-page-identity";
import {
  resolveInitialActiveTheme,
  resolveOneShotGenre,
} from "../components/seo/generator-page-hub-state";
import { resolveGeneratorBootstrapConfig } from "../components/seo/generator-page-bootstrap";
import { createCharacterDefaults } from "../components/seo/generator-page-character-defaults";
import { createSettingDefaults } from "../components/seo/generator-page-setting-defaults";
import { createAdventureDefaults } from "../components/seo/generator-page-adventure-defaults";
import { mountGeneratorPage } from "../components/seo/generator-page-mount";
import { syncGeneratorTheme } from "../components/seo/generator-theme-sync";

const WEB_ROOT = path.resolve(process.cwd());
const APP_CSS_PATH = path.resolve(WEB_ROOT, "src/app.css");
const APP_HTML_PATH = path.resolve(WEB_ROOT, "src/app.html");
const MARKETING_DIR = path.resolve(WEB_ROOT, "src/routes/(marketing)");
const APP_CSS = fs.readFileSync(APP_CSS_PATH, "utf-8");
const APP_HTML = fs.readFileSync(APP_HTML_PATH, "utf-8");

const [HEAD_BEFORE_SK, HEAD_AFTER_SK] = APP_HTML.split("%sveltekit.head%");

function extractFoucScript(): string {
  const scripts = [
    ...HEAD_BEFORE_SK.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g),
  ].map((m) => m[1]);
  const fouc = scripts.find((s) => s.includes("window.__codexApplyTheme"));
  if (!fouc) {
    throw new Error(
      "Missing window.__codexApplyTheme inline script in app.html",
    );
  }
  return fouc;
}

function extractFlushScript(): string {
  const headOnly = HEAD_AFTER_SK.split("</head>")[0] ?? "";
  const scripts = [
    ...headOnly.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g),
  ].map((m) => m[1]);
  const flush = scripts.find((s) => s.includes("__codexFlushThemeFonts"));
  if (!flush) {
    throw new Error(
      "Missing __codexFlushThemeFonts inline script after %sveltekit.head%",
    );
  }
  return flush;
}

function runHeadScriptTag(scriptHtml: string): void {
  if (!scriptHtml) return;
  expect(scriptHtml.startsWith("<script>")).toBe(true);
  expect(scriptHtml.endsWith("</script>")).toBe(true);
  const inner = scriptHtml.slice("<script>".length, -"</script>".length);
  expect(inner).not.toContain("</script>");
  new Function(inner)();
}

function bootFirstPaint({
  pathname = "/",
  isDark = false,
  bootstrapHtml = "",
  flush = true,
}: {
  pathname?: string;
  isDark?: boolean;
  bootstrapHtml?: string;
  flush?: boolean;
} = {}) {
  window.history.replaceState(null, "", pathname);
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("prefers-color-scheme: dark") ? isDark : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );

  const foucScript = extractFoucScript();
  new Function(foucScript)();

  if (bootstrapHtml) {
    runHeadScriptTag(bootstrapHtml);
  }
  if (flush) {
    const flushScript = extractFlushScript();
    new Function(flushScript)();
  }
}

const activeObservers: MutationObserver[] = [];
const NativeMutationObserver = globalThis.MutationObserver;

function installObserverTracker(): void {
  globalThis.MutationObserver = class TrackedMutationObserver extends NativeMutationObserver {
    constructor(callback: MutationCallback) {
      super(callback);
      activeObservers.push(this);
    }
  };
}

function resetDomAndStorage(): void {
  while (activeObservers.length > 0) {
    activeObservers.pop()?.disconnect();
  }
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.className = "";
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-world-theme");
  document.documentElement.removeAttribute("data-app-appearance");
  document.documentElement.removeAttribute("data-app-appearance-choice");
  document.documentElement.style.cssText = "";
  document.head.innerHTML = "";
  delete window.__codexApplyTheme;
  delete window.__codexFlushThemeFonts;
}

function collectCssCustomProperties(el: HTMLElement): Record<string, string> {
  const vars: Record<string, string> = {};
  for (let i = 0; i < el.style.length; i++) {
    const name = el.style[i];
    if (name.startsWith("--")) {
      vars[name] = el.style.getPropertyValue(name);
    }
  }
  return vars;
}

function settleGeneratorThemeWithRealModules({
  slug,
  urlHubTheme = null,
  publicThemeId = null,
  storedThemeId = null,
}: {
  slug: string;
  urlHubTheme?: string | null;
  publicThemeId?: string | null;
  storedThemeId?: string | null;
}): string {
  const initialPublicHub = publicThemeId
    ? Object.entries(HUB_SLUG_TO_THEME_ID).find(
        ([, id]) => id === publicThemeId,
      )?.[0]
    : undefined;
  const initialHubTheme = urlHubTheme ?? initialPublicHub ?? null;
  const initialHubGenre = resolveHubGeneratorGenre(initialHubTheme);

  const persistence = new UIPersistence({
    storage: {
      getItem: (key) =>
        key === UI_STORAGE_KEYS.ACTIVE_THEME ? storedThemeId : null,
      setItem: () => {},
      removeItem: () => {},
    },
  });

  const forms = {
    ...createCharacterDefaults(slug, { npcContext: "", factionContext: "" }),
    ...createSettingDefaults(initialHubGenre),
    ...createAdventureDefaults({ questPremise: "" }),
  };

  let activeTheme = resolveInitialActiveTheme({
    urlHubTheme,
    publicThemeId,
    slug,
    persistence,
    browser: true,
    fallbackTheme: factionConfig.themes[0],
  });

  forms.oneShot.genre = resolveOneShotGenre(
    slug,
    activeTheme,
    oneShotConfig.genres,
    forms.oneShot.genre,
  );

  const setActiveTheme = (next: string) => {
    activeTheme = next;
  };

  const runSync = () => {
    syncGeneratorTheme({
      slug,
      activeTheme,
      setActiveTheme,
      ...forms,
      mapOneShotGenre: mapOneShotGenreToTheme,
      themeToQuestGenre,
      mapSocialHubGenre: (genre) =>
        SOCIAL_HUB_GENRE_TO_THEME[genre] ?? "Classic Fantasy",
      mapWorldGenre: mapWorldGenreToTheme,
      mapStarSystemGenre: mapStarSystemGenreToTheme,
      mapAlienRaceGenre: mapAlienRaceGenreToTheme,
    });
  };

  runSync();

  mountGeneratorPage({
    slug,
    hubTheme: initialHubTheme,
    urlHubTheme: urlHubTheme ?? undefined,
    publicThemeId,
    persistence,
    browser: true,
    forms,
    setActiveTheme,
    applyWorldHandoff: () => {},
  });

  runSync();
  runSync();

  return resolveWorldThemeId(activeTheme);
}

describe("First-paint theme & font contract", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetDomAndStorage();
    installObserverTracker();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetDomAndStorage();
    globalThis.MutationObserver = NativeMutationObserver;
  });

  it("matches theme-dom.ts across all 38 theme variants (dataset + every CSS custom property)", () => {
    const baseIds = Object.keys(THEMES) as WorldThemeId[];
    expect(baseIds).toHaveLength(19);

    for (const baseId of baseIds) {
      for (const appearance of ["neutral-light", "neutral-dark"] as const) {
        resetDomAndStorage();
        const refRoot = document.createElement("div");
        const expectedTemplate = resolveStylingTemplate(baseId, appearance);
        applyThemeTokensToDocument({
          theme: expectedTemplate,
          worldThemeId: baseId,
          appearance,
          appearanceChoice: "system",
          root: refRoot,
        });

        bootFirstPaint({
          pathname: "/",
          isDark: appearance === "neutral-dark",
          flush: false,
        });
        window.__codexApplyTheme!(baseId);

        const actualRoot = document.documentElement;
        expect(
          actualRoot.dataset.theme,
          `${baseId} (${appearance}) data-theme`,
        ).toBe(refRoot.dataset.theme);
        expect(
          actualRoot.dataset.worldTheme,
          `${baseId} (${appearance}) data-world-theme`,
        ).toBe(refRoot.dataset.worldTheme);
        expect(
          actualRoot.dataset.appAppearance,
          `${baseId} (${appearance}) data-app-appearance`,
        ).toBe(refRoot.dataset.appAppearance);

        const expectedVars = collectCssCustomProperties(refRoot);
        const actualVars = collectCssCustomProperties(actualRoot);
        expect(
          actualVars,
          `${baseId} (${appearance}) CSS custom properties`,
        ).toEqual(expectedVars);

        expect(actualRoot.style.backgroundColor).not.toBe("");
        expect(actualRoot.style.color).not.toBe("");
      }
    }
  });

  it("isolates app routes from cc-public-genre while honoring it on every (marketing) route", () => {
    const appRoutes = [
      "/",
      "/vault",
      "/canvas",
      "/map",
      "/oracle",
      "/adventure",
      "/adventure/123",
      "/import",
      "/import/",
      "/join",
      "/play",
      "/admin/vaults",
      "/cif",
    ];

    for (const pathname of appRoutes) {
      resetDomAndStorage();
      localStorage.setItem("codex-cryptica-active-theme", "pirate");
      sessionStorage.setItem("cc-public-genre", "cyberpunk");
      const sessionGetSpy = vi.spyOn(Storage.prototype, "getItem");

      bootFirstPaint({ pathname, flush: false });

      expect(
        document.documentElement.dataset.worldTheme,
        `app route ${pathname} must ignore cc-public-genre`,
      ).toBe("pirate");
      const readPublicGenre = sessionGetSpy.mock.calls.some(
        ([key]) => key === "cc-public-genre",
      );
      expect(
        readPublicGenre,
        `app route ${pathname} must not read cc-public-genre`,
      ).toBe(false);
      sessionGetSpy.mockRestore();
    }

    const marketingSubdirs = fs
      .readdirSync(MARKETING_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    expect(marketingSubdirs.length).toBe(31);

    for (const dir of marketingSubdirs) {
      const samplePaths =
        dir === "import" ? ["/import/notion"] : [`/${dir}`, `/${dir}/sample`];
      for (const pathname of samplePaths) {
        resetDomAndStorage();
        localStorage.setItem("codex-cryptica-active-theme", "pirate");
        sessionStorage.setItem("cc-public-genre", "cyberpunk");

        bootFirstPaint({ pathname, flush: false });

        expect(
          document.documentElement.dataset.worldTheme,
          `marketing route ${pathname} must read cc-public-genre`,
        ).toBe("cyberpunk");
      }
    }
  });

  it("aligns first-paint theme with settled post-hydration theme across all 52 generator slugs", () => {
    const slugs = GENERATOR_SLUGS.filter((slug) => slug !== "random");
    expect(slugs).toHaveLength(52);

    const storageScenarios: Array<{
      label: string;
      publicThemeId: string | null;
      storedThemeId: string | null;
    }> = [
      { label: "empty", publicThemeId: null, storedThemeId: null },
      {
        label: "localStorage=pirate",
        publicThemeId: null,
        storedThemeId: "pirate",
      },
      {
        label: "public=cyberpunk,local=pirate",
        publicThemeId: "cyberpunk",
        storedThemeId: "pirate",
      },
      {
        label: "public=fallout,local=pirate",
        publicThemeId: "fallout",
        storedThemeId: "pirate",
      },
      {
        label: "public=space-western,local=pirate",
        publicThemeId: "space-western",
        storedThemeId: "pirate",
      },
      {
        label: "public=space-opera-resistance,local=pirate",
        publicThemeId: "space-opera-resistance",
        storedThemeId: "pirate",
      },
      {
        label: "public=starwars,local=pirate",
        publicThemeId: "starwars",
        storedThemeId: "pirate",
      },
      {
        label: "public=workspace,local=pirate",
        publicThemeId: "workspace",
        storedThemeId: "pirate",
      },
    ];

    for (const slug of slugs) {
      const isThemeCustomizable = shouldSyncGeneratorTheme(slug);
      const flatConfig = resolveGeneratorBootstrapConfig({
        slug,
        isThemeCustomizable,
      });
      const flatBootstrap =
        flatConfig.mode === "none"
          ? ""
          : flatConfig.mode === "force"
            ? themeBootstrapScript(flatConfig.themeId)
            : themeBootstrapScript(flatConfig.themeId, {
                fallback: true,
                allowStored: flatConfig.allowStored,
                publicMap: flatConfig.publicMap,
              });

      for (const scenario of storageScenarios) {
        resetDomAndStorage();
        if (scenario.storedThemeId) {
          localStorage.setItem(
            "codex-cryptica-active-theme",
            scenario.storedThemeId,
          );
        }
        if (scenario.publicThemeId) {
          sessionStorage.setItem("cc-public-genre", scenario.publicThemeId);
        }

        bootFirstPaint({
          pathname: `/generators/${slug}`,
          bootstrapHtml: flatBootstrap,
          flush: false,
        });

        const settled = isThemeCustomizable
          ? settleGeneratorThemeWithRealModules({
              slug,
              publicThemeId: scenario.publicThemeId,
              storedThemeId: scenario.storedThemeId,
            })
          : (scenario.publicThemeId ?? scenario.storedThemeId ?? "workspace");

        expect(
          document.documentElement.dataset.worldTheme,
          `flat /generators/${slug} [${scenario.label}]`,
        ).toBe(settled);
      }

      for (const urlHubTheme of [
        "sci-fi",
        "cyberpunk",
        "western",
        "space-western",
        "space-opera-resistance",
      ]) {
        const hubConfig = resolveGeneratorBootstrapConfig({
          slug,
          urlHubTheme,
          isThemeCustomizable,
        });
        const hubBootstrap =
          hubConfig.mode === "none"
            ? ""
            : hubConfig.mode === "force"
              ? themeBootstrapScript(hubConfig.themeId)
              : themeBootstrapScript(hubConfig.themeId, {
                  fallback: true,
                  allowStored: hubConfig.allowStored,
                  publicMap: hubConfig.publicMap,
                });

        resetDomAndStorage();
        localStorage.setItem("codex-cryptica-active-theme", "pirate");
        sessionStorage.setItem("cc-public-genre", "horror");

        bootFirstPaint({
          pathname: `/generators/${urlHubTheme}/${slug}`,
          bootstrapHtml: hubBootstrap,
          flush: false,
        });

        const settledHub = isThemeCustomizable
          ? settleGeneratorThemeWithRealModules({
              slug,
              urlHubTheme,
              publicThemeId: "horror",
              storedThemeId: "pirate",
            })
          : "horror";

        expect(
          document.documentElement.dataset.worldTheme,
          `themed /generators/${urlHubTheme}/${slug}`,
        ).toBe(settledHub);
      }
    }
  });

  it("handles storage errors, prototype keys, suffixed public genres, and script-tag escaping safely", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });

    expect(() =>
      bootFirstPaint({
        pathname: "/generators/npc",
        bootstrapHtml: themeBootstrapScript("fantasy", { fallback: true }),
      }),
    ).not.toThrow();
    expect(document.documentElement.dataset.worldTheme).toBe("fantasy");

    vi.restoreAllMocks();
    resetDomAndStorage();

    for (const badValue of ["__proto__", "constructor", "toString"]) {
      resetDomAndStorage();
      localStorage.setItem("codex-cryptica-active-theme", badValue);
      sessionStorage.setItem("cc-public-genre", badValue);
      bootFirstPaint({ pathname: "/generators/npc", flush: false });
      expect(document.documentElement.dataset.worldTheme).toBe("workspace");
    }

    resetDomAndStorage();
    localStorage.setItem("codex-cryptica-active-theme", "pirate_dark");
    sessionStorage.setItem("cc-public-genre", "fantasy_dark");
    bootFirstPaint({ pathname: "/blog", flush: false });
    expect(document.documentElement.dataset.worldTheme).toBe("pirate");

    const hostileScript = themeBootstrapScript(
      "fantasy</script><script>alert(1)",
      {
        fallback: true,
        allowStored: false,
        publicMap: {
          cyberpunk: "</script><img src=x onerror=alert(1)>",
        },
      },
    );
    expect(hostileScript).not.toContain("</script><");
    expect(hostileScript).toContain("\\u003C/script>");
  });

  it("flushes per-theme display=optional fonts after %sveltekit.head% and loads display=swap once on post-load switches", async () => {
    // 1. workspace & modern inject zero extra theme font links
    for (const theme of ["workspace", "modern"] as const) {
      resetDomAndStorage();
      localStorage.setItem("codex-cryptica-active-theme", theme);
      bootFirstPaint({ pathname: "/vault", flush: true });
      const links = document.head.querySelectorAll("link");
      expect(links, `${theme} should load zero theme fonts`).toHaveLength(0);
    }

    // 2. Non-workspace fixed override flushes ONLY the final theme font (no wasted pirate fetch)
    resetDomAndStorage();
    localStorage.setItem("codex-cryptica-active-theme", "pirate");
    bootFirstPaint({
      pathname: "/generators/vampire-clan",
      bootstrapHtml: themeBootstrapScript("vampire"),
      flush: true,
    });
    const linksAfterOverride = [...document.head.querySelectorAll("link")];
    expect(linksAfterOverride).toHaveLength(1);
    expect(linksAfterOverride[0].rel).toBe("preload");
    expect(linksAfterOverride[0].as).toBe("style");
    expect(linksAfterOverride[0].href).toContain("Spectral");
    expect(linksAfterOverride[0].href).toContain("display=optional");
    expect(linksAfterOverride[0].href).not.toContain("Alegreya");
    expect(linksAfterOverride[0].href).not.toContain("Bangers");

    // 3. Post-load MutationObserver switch uses display=swap and deduplicates shared font families
    resetDomAndStorage();
    bootFirstPaint({ pathname: "/", flush: true });
    expect(document.head.querySelectorAll("link")).toHaveLength(0);

    document.documentElement.dataset.worldTheme = "vampire";
    await Promise.resolve();
    const afterFirstMutation = [...document.head.querySelectorAll("link")];
    expect(afterFirstMutation).toHaveLength(1);
    expect(afterFirstMutation[0].rel).toBe("stylesheet");
    expect(afterFirstMutation[0].href).toContain("Spectral");
    expect(afterFirstMutation[0].href).toContain("display=swap");

    // Switching to horror also uses Spectral -> should not inject a duplicate request
    document.documentElement.dataset.worldTheme = "horror";
    await Promise.resolve();
    expect(document.head.querySelectorAll("link")).toHaveLength(1);

    // Switching to cyberpunk uses Fira+Code -> injects once with display=swap
    document.documentElement.dataset.worldTheme = "cyberpunk";
    await Promise.resolve();
    const afterThirdMutation = [...document.head.querySelectorAll("link")];
    expect(afterThirdMutation).toHaveLength(2);
    expect(afterThirdMutation[1].rel).toBe("stylesheet");
    expect(afterThirdMutation[1].href).toContain("Fira+Code");
    expect(afterThirdMutation[1].href).toContain("display=swap");
  });

  it("sets all 7 --chrome-* vars inline in app.html and theme-dom.ts matching app.css for both appearances", () => {
    const extractChromeVarsFromCss = (
      appearance: "neutral-light" | "neutral-dark",
    ): Record<string, string> => {
      const match = APP_CSS.match(
        new RegExp(
          `html\\[data-app-appearance="${appearance}"\\]\\s*\\{([^}]*)\\}`,
        ),
      );
      expect(
        match,
        `Missing ${appearance} chrome block in app.css`,
      ).not.toBeNull();
      const vars: Record<string, string> = {};
      for (const [, name, value] of match![1].matchAll(
        /(--chrome-[a-z-]+):\s*([^;]+);/g,
      )) {
        vars[name] = value.trim();
      }
      expect(Object.keys(vars).sort()).toEqual([
        "--chrome-accent",
        "--chrome-bg",
        "--chrome-border",
        "--chrome-danger",
        "--chrome-muted",
        "--chrome-surface",
        "--chrome-text",
      ]);
      return vars;
    };

    const pickChromeVars = (el: HTMLElement): Record<string, string> => {
      const all = collectCssCustomProperties(el);
      return Object.fromEntries(
        Object.entries(all).filter(([k]) => k.startsWith("--chrome-")),
      );
    };

    const expectedLight = extractChromeVarsFromCss("neutral-light");
    const expectedDark = extractChromeVarsFromCss("neutral-dark");

    // 1. app.html inline first-paint script sets all 7 --chrome-* vars for both appearances
    for (const [appearance, expected] of [
      ["neutral-light", expectedLight],
      ["neutral-dark", expectedDark],
    ] as const) {
      resetDomAndStorage();
      bootFirstPaint({
        pathname: "/generators/npc",
        isDark: appearance === "neutral-dark",
        flush: false,
      });
      expect(
        pickChromeVars(document.documentElement),
        `app.html first-paint --chrome-* (${appearance})`,
      ).toEqual(expected);

      resetDomAndStorage();
      localStorage.setItem("codex-cryptica-app-appearance", appearance);
      bootFirstPaint({
        pathname: "/generators/npc",
        isDark: appearance !== "neutral-dark",
        flush: false,
      });
      expect(
        pickChromeVars(document.documentElement),
        `app.html stored --chrome-* (${appearance})`,
      ).toEqual(expected);
    }

    // 2. applyThemeTokensToDocument() updates all 7 --chrome-* vars when toggling light <-> dark
    const toggleRoot = document.createElement("div");
    applyThemeTokensToDocument({
      theme: resolveStylingTemplate("workspace", "neutral-light"),
      worldThemeId: "workspace",
      appearance: "neutral-light",
      appearanceChoice: "neutral-light",
      root: toggleRoot,
    });
    expect(pickChromeVars(toggleRoot)).toEqual(expectedLight);

    applyThemeTokensToDocument({
      theme: resolveStylingTemplate("workspace", "neutral-dark"),
      worldThemeId: "workspace",
      appearance: "neutral-dark",
      appearanceChoice: "neutral-dark",
      root: toggleRoot,
    });
    expect(pickChromeVars(toggleRoot)).toEqual(expectedDark);

    applyThemeTokensToDocument({
      theme: resolveStylingTemplate("workspace", "neutral-light"),
      worldThemeId: "workspace",
      appearance: "neutral-light",
      appearanceChoice: "neutral-light",
      root: toggleRoot,
    });
    expect(pickChromeVars(toggleRoot)).toEqual(expectedLight);
  });
});
