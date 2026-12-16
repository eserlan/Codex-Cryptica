import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { ThemeStore, type IThemeStorage } from "./theme.svelte";
import { DEFAULT_JARGON, THEMES } from "schema";

vi.mock("$app/environment", () => ({
  browser: true,
}));

describe("ThemeStore", () => {
  let store: ThemeStore;
  let mockStorage: IThemeStorage;
  let mockUiStore: any;

  beforeEach(() => {
    mockStorage = {
      loadLocal: vi.fn().mockReturnValue(null),
      saveLocal: vi.fn(),
      loadAppAppearance: vi.fn().mockReturnValue(null),
      saveAppAppearance: vi.fn(),
      loadFromCache: vi.fn().mockResolvedValue(null),
      saveToCache: vi.fn().mockResolvedValue(undefined),
      loadFromDisk: vi.fn().mockResolvedValue(null),
      saveToDisk: vi.fn().mockResolvedValue(undefined),
    };
    mockUiStore = { isDemoMode: false };
    const mockVaultGetter = () => ({ activeVaultId: "v1" });

    // Mock window.matchMedia
    if (typeof window !== "undefined") {
      window.matchMedia = vi.fn().mockImplementation((query) => ({
        matches: query.includes("dark"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
    }

    store = new ThemeStore(mockUiStore as any, mockVaultGetter, mockStorage);
  });

  describe("Foundation Split Initial State", () => {
    it("should default appAppearanceId to system, and resolvedAppAppearanceId to dark (since mocked matchMedia matches dark)", () => {
      expect(store.appAppearanceId).toBe("system");
      expect(store.resolvedAppAppearanceId).toBe("neutral-dark");
    });

    it("should default worldThemeId to workspace", () => {
      expect(store.worldThemeId).toBe("workspace");
    });

    it("should have currentThemeId alias get/set worldThemeId", async () => {
      expect(store.currentThemeId).toBe("workspace");
      await store.setTheme("fantasy");
      expect(store.worldThemeId).toBe("fantasy");
      expect(store.currentThemeId).toBe("fantasy");
    });

    it("should fall back old codex-cryptica-active-theme values as worldThemeId only and not set app appearance", () => {
      mockStorage.loadLocal = vi.fn().mockReturnValue("scifi");
      mockStorage.loadAppAppearance = vi.fn().mockReturnValue(null);

      const newStore = new ThemeStore(
        mockUiStore as any,
        () => ({ activeVaultId: "v1" }),
        mockStorage,
      );
      expect(newStore.worldThemeId).toBe("scifi");
      expect(newStore.appAppearanceId).toBe("system");
    });
  });

  describe("Jargon", () => {
    it("should resolve jargon correctly for fantasy theme", async () => {
      await store.setTheme("fantasy");
      expect(store.resolveJargon("entity")).toBe("Chronicle");
    });

    it("should resolve plural jargon", async () => {
      await store.setTheme("fantasy");
      expect(store.resolveJargon("entity", 2)).toBe("Chronicles");
    });

    it("should fallback to default jargon if theme doesn't define it", async () => {
      await store.setTheme("modern");
      expect(store.resolveJargon("entity")).toBe(DEFAULT_JARGON.entity);
    });

    it("should use preview theme jargon if available", async () => {
      await store.setTheme("modern");
      vi.mocked(mockStorage.saveLocal).mockClear();
      store.previewTheme("fantasy");
      expect(store.resolveJargon("entity")).toBe("Chronicle");
      expect(store.worldThemeId).toBe("modern");
      expect(mockStorage.saveLocal).not.toHaveBeenCalled();
    });
  });

  describe("Persistence", () => {
    it("should load world theme from disk if available", async () => {
      mockStorage.loadFromDisk = vi.fn().mockResolvedValue("scifi");
      await store.loadForVault("v1");
      expect(store.worldThemeId).toBe("scifi");
      expect(mockStorage.saveLocal).toHaveBeenCalledWith("scifi");
    });

    it("should fallback to cache if disk is missing", async () => {
      mockStorage.loadFromDisk = vi.fn().mockResolvedValue(null);
      mockStorage.loadFromCache = vi.fn().mockResolvedValue("horror");
      await store.loadForVault("v1");
      expect(store.worldThemeId).toBe("horror");
    });

    it("should report no saved vault theme when disk and cache are missing", async () => {
      expect(await store.hasSavedThemeForVault("v1")).toBe(false);
    });

    it("should report a saved vault theme from disk", async () => {
      mockStorage.loadFromDisk = vi.fn().mockResolvedValue("scifi");

      expect(await store.hasSavedThemeForVault("v1")).toBe(true);
      expect(mockStorage.loadFromCache).not.toHaveBeenCalled();
    });

    it("should report a saved vault theme from cache when disk is missing", async () => {
      mockStorage.loadFromDisk = vi.fn().mockResolvedValue(null);
      mockStorage.loadFromCache = vi.fn().mockResolvedValue("horror");

      expect(await store.hasSavedThemeForVault("v1")).toBe(true);
    });

    it("should save to cache and disk on setTheme", async () => {
      await store.setTheme("cyberpunk");
      expect(store.worldThemeId).toBe("cyberpunk");
      expect(mockStorage.saveLocal).toHaveBeenCalledWith("cyberpunk");
      expect(mockStorage.saveToCache).toHaveBeenCalledWith("v1", "cyberpunk");
      expect(mockStorage.saveToDisk).toHaveBeenCalledWith("v1", "cyberpunk");
    });

    it("should persist app appearance separately", () => {
      store.setAppAppearance("neutral-light");
      expect(store.appAppearanceId).toBe("neutral-light");
      expect(store.resolvedAppAppearanceId).toBe("neutral-light");
      expect(mockStorage.saveAppAppearance).toHaveBeenCalledWith(
        "neutral-light",
      );
    });
  });

  describe("Dynamic Theme Resolution", () => {
    it("should resolve workspace to workspace_dark when appearance is neutral-dark", async () => {
      store.setAppAppearance("neutral-dark");
      await store.setTheme("workspace");
      expect(store.activeTheme.id).toBe("workspace_dark");
    });

    it("should resolve workspace_dark to workspace when appearance is neutral-light", async () => {
      store.setAppAppearance("neutral-light");
      await store.setTheme("workspace_dark" as any);
      expect(store.activeTheme.id).toBe("workspace");
    });

    it("should resolve light world themes to dark variants in neutral-dark", async () => {
      store.setAppAppearance("neutral-dark");

      await store.setTheme("fantasy");
      expect(store.activeTheme.id).toBe("fantasy_dark");

      await store.setTheme("modern");
      expect(store.activeTheme.id).toBe("modern_dark");
    });

    it("should resolve dark world themes to light variants in neutral-light", async () => {
      store.setAppAppearance("neutral-light");

      const darkThemes = [
        "scifi",
        "cyberpunk",
        "apocalyptic",
        "horror",
        "vampire",
        "cosmic_horror",
        "fallout",
        "starwars",
        "startrek",
      ];
      for (const id of darkThemes) {
        await store.setTheme(id);
        expect(store.activeTheme.id).toBe(`${id}_light`);
      }
    });

    it("should resolve horror to horror_light with Archival Dossier tokens in neutral-light", async () => {
      store.setAppAppearance("neutral-light");
      await store.setTheme("horror");

      expect(store.activeTheme.id).toBe("horror_light");
      expect(store.activeTheme.tokens.primary).toBe("#801414");
      expect(store.activeTheme.tokens.background).toBe("#e4dfd5");
      expect(store.activeTheme.tokens.accent).toBe("#801414");
    });

    it("should resolve vampire to Crimson Velvet / Nocturne Dossier tokens", async () => {
      store.setAppAppearance("neutral-dark");
      await store.setTheme("vampire");
      expect(store.activeTheme.id).toBe("vampire");
      expect(store.activeTheme.name).toBe("Crimson Velvet");

      store.setAppAppearance("neutral-light");
      expect(store.activeTheme.id).toBe("vampire_light");
      expect(store.activeTheme.name).toBe("Nocturne Dossier");
      expect(store.activeTheme.tokens.primary).toBe("#881337");
    });

    it("keeps cosmic horror separate from the gothic-noir horror theme", async () => {
      store.setAppAppearance("neutral-dark");
      await store.setTheme("cosmic_horror");

      expect(store.activeTheme.name).toBe("Cosmic Horror");
      expect(store.activeTheme.description).toContain("impossible geometry");
      expect(store.activeTheme.description).not.toContain("vampires");
    });

    it("should keep natively light themes as light in neutral-light, and natively dark as dark in neutral-dark", async () => {
      store.setAppAppearance("neutral-light");
      await store.setTheme("fantasy");
      expect(store.activeTheme.id).toBe("fantasy");

      store.setAppAppearance("neutral-dark");
      await store.setTheme("scifi");
      expect(store.activeTheme.id).toBe("scifi");
    });
  });

  describe("Semantic Contrast Tokens & Fantasy Dark Mode", () => {
    it("should apply accessible metaText and semantic tokens to documentElement when in fantasy_dark", async () => {
      store.setAppAppearance("neutral-dark");
      await store.setTheme("fantasy");

      expect(store.activeTheme.id).toBe("fantasy_dark");
      const root = document.documentElement;

      // Primary body text and muted text
      expect(root.style.getPropertyValue("--color-text-primary")).toBe(
        "#e8ddc4",
      );
      expect(root.style.getPropertyValue("--color-text-muted")).toBe("#bfa68b");
      expect(root.style.getPropertyValue("--color-text-dim")).toBe("#bfa68b");

      // Semantic tokens
      expect(root.style.getPropertyValue("--text-primary")).toBe("#e8ddc4");
      expect(root.style.getPropertyValue("--text-secondary")).toBe("#d4a85a");
      expect(root.style.getPropertyValue("--text-muted")).toBe("#bfa68b");
      expect(root.style.getPropertyValue("--link")).toBe("#d4a85a");
      expect(root.style.getPropertyValue("--icon-interactive")).toBe("#d4a85a");
      expect(root.style.getPropertyValue("--border-interactive")).toBe(
        "#d4a85a",
      );
    });

    it("should fall back to tokens.secondary for --color-text-muted when metaText is not provided", async () => {
      store.setAppAppearance("neutral-light");
      await store.setTheme("workspace");

      const root = document.documentElement;
      expect(root.style.getPropertyValue("--color-text-muted")).toBe("#78716c");
      expect(root.style.getPropertyValue("--text-muted")).toBe("#78716c");
    });

    it("should apply accessible metaText, link, and semantic tokens for superhero (light)", async () => {
      store.setAppAppearance("neutral-light");
      await store.setTheme("superhero");

      expect(store.activeTheme.id).toBe("superhero");
      const root = document.documentElement;

      expect(root.style.getPropertyValue("--color-text-primary")).toBe(
        "#182033",
      );
      expect(root.style.getPropertyValue("--color-text-muted")).toBe("#4b5568");
      expect(root.style.getPropertyValue("--text-primary")).toBe("#182033");
      expect(root.style.getPropertyValue("--text-muted")).toBe("#4b5568");
      expect(root.style.getPropertyValue("--link")).toBe("#1d4ed8");
      expect(root.style.getPropertyValue("--border-interactive")).toBe(
        "#dc2626",
      );
      // #3145 hierarchy: Oswald functional headings, Bangers display-only.
      expect(root.style.getPropertyValue("--font-header-val")).toContain(
        "Oswald",
      );
      expect(root.style.getPropertyValue("--font-display-val")).toContain(
        "Bangers",
      );
      expect(root.style.getPropertyValue("--font-body-val")).toContain(
        "Comic Neue",
      );
    });

    it("should apply accessible dark navy, pale blue-grey meta, link, and semantic tokens for superhero_dark", async () => {
      store.setAppAppearance("neutral-dark");
      await store.setTheme("superhero");

      expect(store.activeTheme.id).toBe("superhero_dark");
      const root = document.documentElement;

      expect(root.style.getPropertyValue("--color-bg-primary")).toBe("#090b16");
      expect(root.style.getPropertyValue("--color-bg-surface")).toBe("#121629");
      expect(root.style.getPropertyValue("--color-text-primary")).toBe(
        "#f4f1e8",
      );
      expect(root.style.getPropertyValue("--color-text-muted")).toBe("#bac5dd");
      expect(root.style.getPropertyValue("--text-primary")).toBe("#f4f1e8");
      expect(root.style.getPropertyValue("--text-muted")).toBe("#bac5dd");
      expect(root.style.getPropertyValue("--link")).toBe("#4f8cff");
      expect(root.style.getPropertyValue("--border-interactive")).toBe(
        "#f0444b",
      );
      // #3145 hierarchy holds in dark mode as well.
      expect(root.style.getPropertyValue("--font-header-val")).toContain(
        "Oswald",
      );
      expect(root.style.getPropertyValue("--font-display-val")).toContain(
        "Bangers",
      );
    });

    it("should fall back to fontHeader for --font-display-val when a theme defines no display face", async () => {
      store.setAppAppearance("neutral-light");
      await store.setTheme("workspace");

      const root = document.documentElement;
      const header = root.style.getPropertyValue("--font-header-val");
      expect(header).toContain("Fraunces");
      expect(root.style.getPropertyValue("--font-display-val")).toBe(header);
    });
  });

  describe("Texture & Overlay Optimization", () => {
    it("keeps the welcome wash above 4.5:1 contrast for Workspace light muted text", () => {
      const stylesheet = readFileSync("src/app.css", "utf8");
      const marketingLayer = stylesheet.match(
        /^\s*\.marketing-layer\s*\{([^}]+)\}/m,
      )?.[1];
      const washOpacity = marketingLayer?.match(
        /color-mix\(in srgb, var\(--color-accent-primary\)\s+([\d.]+)%,\s*transparent\)/,
      )?.[1];

      expect(washOpacity).toBeDefined();

      const toRgb = (hex: string) =>
        hex
          .match(/[\da-f]{2}/gi)!
          .map((channel) => Number.parseInt(channel, 16));
      const linearize = (channel: number) => {
        const normalized = channel / 255;
        return normalized <= 0.04045
          ? normalized / 12.92
          : ((normalized + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (channels: number[]) =>
        channels
          .map(linearize)
          .reduce(
            (sum, channel, index) =>
              sum + channel * [0.2126, 0.7152, 0.0722][index],
            0,
          );

      const tokens = THEMES.workspace.tokens;
      const opacity = Number(washOpacity) / 100;
      const background = toRgb(tokens.background).map(
        (channel, index) =>
          channel * (1 - opacity) + toRgb(tokens.primary)[index] * opacity,
      );
      const text = toRgb(tokens.secondary);
      const [lighter, darker] = [luminance(background), luminance(text)].sort(
        (a, b) => b - a,
      );

      expect((lighter + 0.05) / (darker + 0.05)).toBeGreaterThanOrEqual(4.5);
    });

    it("emits a pure-CSS radial-gradient wash instead of url('/themes/workspace_grain.svg') for workspace and workspace_dark", async () => {
      const root = document.documentElement;

      store.setAppAppearance("neutral-light");
      await store.setTheme("workspace");
      expect(store.activeTheme.id).toBe("workspace");
      expect(root.style.getPropertyValue("--bg-texture")).toBe("none");
      const lightOverlay = root.style.getPropertyValue("--bg-texture-overlay");
      expect(lightOverlay).not.toBe("");
      expect(lightOverlay).toContain("radial-gradient(");
      expect(lightOverlay).not.toContain("url(");
      expect(lightOverlay).not.toContain("workspace_grain.svg");

      store.setAppAppearance("neutral-dark");
      await store.setTheme("workspace");
      expect(store.activeTheme.id).toBe("workspace_dark");
      expect(root.style.getPropertyValue("--bg-texture")).toBe("none");
      const darkOverlay = root.style.getPropertyValue("--bg-texture-overlay");
      expect(darkOverlay).not.toBe("");
      expect(darkOverlay).toContain("radial-gradient(");
      expect(darkOverlay).not.toContain("url(");
      expect(darkOverlay).not.toContain("workspace_grain.svg");
    });

    it("preserves SVG texture overlays for genre themes, clears textures on textureless themes, and restores gradient when switching back to workspace", async () => {
      const root = document.documentElement;

      store.setAppAppearance("neutral-light");
      await store.setTheme("fantasy");
      expect(root.style.getPropertyValue("--bg-texture")).toContain(
        "url('/themes/parchment.svg')",
      );
      expect(root.style.getPropertyValue("--bg-texture-overlay")).toContain(
        "url('/themes/parchment.svg')",
      );

      // Switching directly from a textured theme back to workspace must clear url(...)
      await store.setTheme("workspace");
      expect(root.style.getPropertyValue("--bg-texture")).toBe("none");
      const restoredOverlay = root.style.getPropertyValue(
        "--bg-texture-overlay",
      );
      expect(restoredOverlay).toContain("radial-gradient(");
      expect(restoredOverlay).not.toContain("url(");

      store.setAppAppearance("neutral-dark");
      await store.setTheme("fantasy");
      expect(store.activeTheme.id).toBe("fantasy_dark");
      expect(root.style.getPropertyValue("--bg-texture-overlay")).toContain(
        "url('/themes/leather.svg')",
      );

      await store.setTheme("fallout");
      const falloutOverlay = root.style.getPropertyValue(
        "--bg-texture-overlay",
      );
      expect(falloutOverlay).toContain("radial-gradient(");
      expect(falloutOverlay).toContain("url('/themes/crt.svg')");

      store.setAppAppearance("neutral-light");
      await store.setTheme("scifi");
      expect(store.activeTheme.id).toBe("scifi_light");
      expect(root.style.getPropertyValue("--bg-texture")).toBe("none");
      expect(root.style.getPropertyValue("--bg-texture-overlay")).toBe("none");
    });
  });

  describe("Marketing -> App Reset", () => {
    it("unconditionally re-applies theme tokens on init() even when worldThemeId is unchanged", async () => {
      store.setAppAppearance("neutral-light");
      document.documentElement.dataset.worldTheme = "pirate";
      document.documentElement.style.setProperty(
        "--color-accent-primary",
        "#123456",
      );

      mockStorage.loadFromDisk = vi.fn().mockResolvedValue("workspace");
      await store.init();

      expect(store.worldThemeId).toBe("workspace");
      expect(document.documentElement.dataset.worldTheme).toBe("workspace");
      expect(
        document.documentElement.style.getPropertyValue(
          "--color-accent-primary",
        ),
      ).toBe(THEMES.workspace.tokens.primary);
    });
  });
});
