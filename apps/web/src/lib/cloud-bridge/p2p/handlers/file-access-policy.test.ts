import { describe, it, expect } from "vitest";
import {
  buildGuestFileAllowlist,
  isGuestFileAllowed,
  normalizeRequestedVaultPath,
  resolveAllowedGuestFilePaths,
  type FileAccessPolicyContext,
} from "./file-access-policy";

function makeContext(
  overrides: Partial<FileAccessPolicyContext> = {},
): FileAccessPolicyContext {
  return {
    vault: {
      defaultVisibility: "visible",
      entities: {
        hero: {
          id: "hero",
          labels: [],
          image: "images/hero.webp",
          thumbnail: "images/hero_thumb.webp",
          soundBite: { audioFile: "audio/hero_soundbite.wav" },
        },
        secret: {
          id: "secret",
          labels: ["hidden"],
          image: "images/secret.webp",
          thumbnail: "images/secret_thumb.webp",
          soundBite: { audioFile: "audio/secret_soundbite.wav" },
        },
        gmOnlyVis: {
          id: "gmOnlyVis",
          labels: [],
          visibility: "gm-only" as "hidden",
          image: "images/gm_only.webp",
        },
        draftEntity: {
          id: "draftEntity",
          status: "draft",
          labels: [],
          image: "images/draft.webp",
        },
        privateArt: {
          id: "privateArt",
          labels: [],
          image: "images/artwork_snap123.webp",
          thumbnail: "images/artwork_snap123_thumb.webp",
        },
      },
      maps: {
        "map-active": { assetPath: "maps/tavern.webp" },
        "map-other": { assetPath: "maps/secret-lair.webp" },
      },
    },
    sessionModeStore: {
      sharedMode: false,
    },
    mapStore: {
      activeMap: { assetPath: "maps/tavern.webp" },
    },
    mapSession: {
      mapId: "map-active",
      tokens: {
        t1: { visibleTo: "all", imageUrl: "images/goblin-token.webp" },
        t2: { visibleTo: "gm-only", imageUrl: "images/hidden-trap.webp" },
      },
      sharedTokenImage: null,
      activeSharedImagePath: null,
    },
    ...overrides,
  };
}

describe("file-access-policy", () => {
  describe("normalizeRequestedVaultPath", () => {
    it("normalizes valid relative paths and leading ./", () => {
      expect(normalizeRequestedVaultPath("images/hero.webp")).toBe(
        "images/hero.webp",
      );
      expect(normalizeRequestedVaultPath("./images/hero.webp")).toBe(
        "images/hero.webp",
      );
      expect(normalizeRequestedVaultPath("audio/hero_soundbite.wav")).toBe(
        "audio/hero_soundbite.wav",
      );
    });

    it.each([
      ["empty string", ""],
      ["whitespace", "   "],
      ["leading slash", "/images/secret.webp"],
      ["double leading slash", "//images/secret.webp"],
      ["parent traversal", "../images/secret.webp"],
      ["mid-path traversal", "images/../.codex/maps.json"],
      ["hidden traversal into allowed dir", "images/../images/hero.webp"],
      ["backslash", "images\\secret.webp"],
      ["null byte", "images/hero.webp\0.png"],
      ["control character", "images/hero\n.webp"],
      ["double slash segment", "images//hero.webp"],
      ["trailing slash", "images/"],
      ["markdown extension", "entities/hero.md"],
      ["uppercase markdown extension", "entities/hero.MD"],
      ["markdown long extension", "entities/hero.markdown"],
      ["json extension", "data/state.json"],
      ["codex directory", ".codex/maps.json"],
      ["codex nested binary", ".codex/cache/preview.webp"],
      ["dotfile directory", ".cache/local_thumbnails/abc.webp"],
      ["external http url", "https://example.com/hero.webp"],
      ["data uri", "data:image/png;base64,AAAA"],
      ["private adventure artwork snapshot", "images/artwork_snap123.webp"],
    ])("rejects %s (%s)", (_label, path) => {
      expect(normalizeRequestedVaultPath(path)).toBeNull();
    });
  });

  describe("allowlist & access decisions", () => {
    it("permits visible entity images, thumbnails, and sound bites even when host sharedMode is false", () => {
      const ctx = makeContext();
      expect(isGuestFileAllowed("images/hero.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("images/hero_thumb.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("./images/hero.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("audio/hero_soundbite.wav", ctx)).toBe(true);
    });

    it("derives _thumb.webp for a visible entity image without an explicit thumbnail field", () => {
      const ctx = makeContext({
        vault: {
          defaultVisibility: "visible",
          entities: {
            npc: { id: "npc", labels: [], image: "images/npc.webp" },
          },
        },
      });
      expect(isGuestFileAllowed("images/npc_thumb.webp", ctx)).toBe(true);
    });

    it("permits active map image and visible session token images", () => {
      const ctx = makeContext();
      expect(isGuestFileAllowed("maps/tavern.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("images/goblin-token.webp", ctx)).toBe(true);
    });

    it("permits active map from mapSession.mapId via vault.maps when mapStore.activeMap is absent", () => {
      const ctx = makeContext({
        mapStore: { activeMap: null },
      });
      expect(isGuestFileAllowed("maps/tavern.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("maps/secret-lair.webp", ctx)).toBe(false);
    });

    it("permits the currently shared image via activeSharedImagePath or sharedTokenImage", () => {
      const ctxWithHostShare = makeContext({
        mapSession: {
          mapId: "map-active",
          tokens: {},
          activeSharedImagePath: "images/handout.webp",
          sharedTokenImage: null,
        },
      });
      expect(isGuestFileAllowed("images/handout.webp", ctxWithHostShare)).toBe(
        true,
      );

      const ctxWithSharedTokenImage = makeContext({
        mapSession: {
          mapId: "map-active",
          tokens: {},
          activeSharedImagePath: null,
          sharedTokenImage: { imagePath: "images/token-handout.webp" },
        },
      });
      expect(
        isGuestFileAllowed(
          "images/token-handout.webp",
          ctxWithSharedTokenImage,
        ),
      ).toBe(true);

      const ctxWithMediaManager = makeContext({
        mapSession: {
          mapId: "map-active",
          tokens: {},
          activeSharedImagePath: null,
          sharedTokenImage: null,
          mediaManager: { activeSharedImagePath: "images/gm-lightbox.webp" },
        },
      });
      expect(
        isGuestFileAllowed("images/gm-lightbox.webp", ctxWithMediaManager),
      ).toBe(true);
    });

    it("refuses hidden, gm-only, draft, and private artwork entity assets", () => {
      const ctx = makeContext();
      expect(isGuestFileAllowed("images/secret.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("images/secret_thumb.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("audio/secret_soundbite.wav", ctx)).toBe(false);
      expect(isGuestFileAllowed("images/gm_only.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("images/draft.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("images/artwork_snap123.webp", ctx)).toBe(
        false,
      );
      expect(isGuestFileAllowed("images/artwork_snap123_thumb.webp", ctx)).toBe(
        false,
      );
    });

    it("refuses gm-only tokens and non-active maps", () => {
      const ctx = makeContext();
      expect(isGuestFileAllowed("images/hidden-trap.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("maps/secret-lair.webp", ctx)).toBe(false);
    });

    it("refuses .md, .json, .codex/*, and path traversal even if listed in vault state", () => {
      const ctx = makeContext({
        vault: {
          defaultVisibility: "visible",
          entities: {
            weird: {
              id: "weird",
              labels: [],
              image: ".codex/maps.json",
              thumbnail: "notes/hero.md",
            },
          },
        },
        mapStore: undefined,
        mapSession: undefined,
      });
      expect(buildGuestFileAllowlist(ctx).size).toBe(0);
      expect(isGuestFileAllowed(".codex/maps.json", ctx)).toBe(false);
      expect(isGuestFileAllowed("notes/hero.md", ctx)).toBe(false);
      expect(isGuestFileAllowed("../images/hero.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("/images/hero.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("images\\hero.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("images/hero.webp\0", ctx)).toBe(false);
    });

    it("supports allowlisted .jpg/.jpeg/.png to .webp fallback without prefix collisions", () => {
      const ctx = makeContext({
        vault: {
          defaultVisibility: "visible",
          entities: {
            a: { id: "a", labels: [], image: "images/a.png" },
            hero: { id: "hero", labels: [], image: "images/hero.webp" },
            assassin: {
              id: "assassin",
              labels: ["hidden"],
              image: "images/assassin.webp",
            },
          },
        },
      });

      // Exact stem .jpg -> .webp allowed because images/hero.webp is allowlisted
      expect(resolveAllowedGuestFilePaths("images/hero.jpg", ctx)).toEqual([
        "images/hero.webp",
      ]);
      expect(resolveAllowedGuestFilePaths("images/hero.JPEG", ctx)).toEqual([
        "images/hero.webp",
      ]);
      expect(resolveAllowedGuestFilePaths("images/hero.png", ctx)).toEqual([
        "images/hero.webp",
      ]);

      // Visible images/a.png must never resolve to hidden images/assassin.webp
      expect(resolveAllowedGuestFilePaths("images/a.png", ctx)).toEqual([
        "images/a.png",
      ]);

      // Hidden images/assassin.webp requested as .jpg/.png must be refused
      expect(resolveAllowedGuestFilePaths("images/assassin.jpg", ctx)).toEqual(
        [],
      );
      expect(resolveAllowedGuestFilePaths("images/assassin.png", ctx)).toEqual(
        [],
      );
    });

    it("respects defaultVisibility: hidden and revealed labels", () => {
      const ctx = makeContext({
        vault: {
          defaultVisibility: "hidden",
          entities: {
            unrevealed: {
              id: "unrevealed",
              labels: [],
              image: "images/u.webp",
            },
            revealed: {
              id: "revealed",
              labels: ["revealed"],
              image: "images/r.webp",
            },
            both: {
              id: "both",
              labels: ["revealed", "hidden"],
              image: "images/b.webp",
            },
          },
        },
      });

      expect(isGuestFileAllowed("images/u.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("images/r.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("images/b.webp", ctx)).toBe(false);
    });

    it("fails closed when vault or defaultVisibility is missing", () => {
      expect(isGuestFileAllowed("images/hero.webp", {})).toBe(false);
      expect(
        isGuestFileAllowed("images/hero.webp", {
          vault: {
            entities: {
              hero: { id: "hero", labels: [], image: "images/hero.webp" },
            },
          },
        }),
      ).toBe(false);
    });

    it("allowlists visible entity.images and blocks hidden or private snapshot attachments (#6598)", () => {
      const ctx = makeContext({
        vault: {
          defaultVisibility: "visible",
          entities: {
            tavern: {
              id: "tavern",
              labels: [],
              image: "images/exterior.webp",
              images: [
                {
                  image: "images/exterior.webp",
                  visibility: "visible",
                },
                {
                  image: "images/floor1.webp",
                  thumbnail: "images/floor1_thumb.webp",
                  visibility: "visible",
                },
                {
                  image: "images/secret_cellar.webp",
                  thumbnail: "images/secret_cellar_thumb.webp",
                  visibility: "hidden",
                },
                {
                  image: "images/artwork_snap.webp",
                  visibility: "visible",
                },
              ],
            },
          },
        },
      });

      expect(isGuestFileAllowed("images/exterior.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("images/exterior_thumb.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("images/floor1.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("images/floor1_thumb.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("images/secret_cellar.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("images/secret_cellar_thumb.webp", ctx)).toBe(
        false,
      );
      expect(isGuestFileAllowed("images/artwork_snap.webp", ctx)).toBe(false);
    });

    it("refuses legacy image/thumbnail paths when they alias a hidden attachment (#6598)", () => {
      const ctx = makeContext({
        vault: {
          defaultVisibility: "visible",
          entities: {
            tavern: {
              id: "tavern",
              labels: [],
              image: "images/secret_cellar.webp",
              thumbnail: "images/secret_cellar_thumb.webp",
              images: [
                {
                  image: "images/secret_cellar.webp",
                  visibility: "hidden",
                },
                {
                  image: "images/public_hall.webp",
                  thumbnail: "images/public_hall_thumb.webp",
                  visibility: "visible",
                },
              ],
            },
          },
        },
      });

      expect(isGuestFileAllowed("images/secret_cellar.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("images/secret_cellar_thumb.webp", ctx)).toBe(
        false,
      );
      expect(isGuestFileAllowed("images/public_hall.webp", ctx)).toBe(true);
      expect(isGuestFileAllowed("images/public_hall_thumb.webp", ctx)).toBe(
        true,
      );
    });

    it("refuses leading-slash legacy aliases of hidden attachments (#6598)", () => {
      const ctx = makeContext({
        vault: {
          defaultVisibility: "visible",
          entities: {
            tavern: {
              id: "tavern",
              labels: [],
              image: "/images/secret_cellar.webp",
              thumbnail: "/images/secret_cellar_thumb.webp",
              images: [
                {
                  image: "images/secret_cellar.webp",
                  visibility: "hidden",
                },
                {
                  image: "/images/reverse_secret.webp",
                  visibility: "hidden",
                },
              ],
            },
            reverseAlias: {
              id: "reverseAlias",
              labels: [],
              image: "images/reverse_secret.webp",
              images: [
                {
                  image: "/images/reverse_secret.webp",
                  visibility: "hidden",
                },
              ],
            },
          },
        },
      });

      const allowlist = buildGuestFileAllowlist(ctx);
      expect(allowlist.has("images/secret_cellar.webp")).toBe(false);
      expect(allowlist.has("images/secret_cellar_thumb.webp")).toBe(false);
      expect(allowlist.has("images/reverse_secret.webp")).toBe(false);
      expect(allowlist.has("images/reverse_secret_thumb.webp")).toBe(false);
      expect(isGuestFileAllowed("images/secret_cellar.webp", ctx)).toBe(false);
      expect(isGuestFileAllowed("images/reverse_secret.webp", ctx)).toBe(false);
    });
  });
});
