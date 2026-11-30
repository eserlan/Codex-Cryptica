import { flushSync } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdventureSession } from "@codex/adventure-engine";
import { ArtworkDemandReporter } from "#lib/services/adventure/artwork/artwork-demand-reporter";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { assessArtworkSummary } from "#lib/services/adventure/artwork/artwork-cue-assessment";
import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import type { ArtworkBlobHandle } from "#lib/services/adventure/artwork/ports.js";
import type { ArtworkDisplayService } from "#lib/services/adventure/artwork/artwork-display-service.js";
import type { NpcPortraitSelection } from "#lib/services/adventure/artwork/npc-portrait-selection.js";
import { ArtworkPreferences } from "#lib/services/adventure/artwork/artwork-preferences.js";
import { AdventureFocusArtwork } from "./adventure-focus-artwork.svelte.js";

const disposers: Array<() => void> = [];
afterEach(() => disposers.splice(0).forEach((dispose) => dispose()));

function setup(
  overrides: NonNullable<
    ConstructorParameters<typeof AdventureFocusArtwork>[1]
  > = {},
  readOnly: () => boolean = () => false,
  session: AdventureSession | null = null,
) {
  const preferences = new ArtworkPreferences(null);
  const destroy = vi.fn();
  const load = vi.fn().mockResolvedValue(null);
  const selectPortrait = vi
    .fn<() => NpcPortraitSelection | null>()
    .mockReturnValue(null);
  const resolveImage = vi.fn().mockResolvedValue("vault:portrait");
  const getCatalogue = vi.fn().mockResolvedValue(null);
  const dependencies = {
    preferences,
    createDisplay: vi.fn().mockReturnValue({ display: { load }, destroy }),
    getCatalogue,
    versionCatalogue: async () => ({
      status: "ready" as const,
      catalogueVersion: "a".repeat(64),
      publicAssetIds: new Set<string>(),
    }),
    selectPortrait,
    resolveImage,
    isEnabled: () => true,
    summarize: vi.fn().mockReturnValue(null),
    report: vi.fn(),
    ...overrides,
  };
  let artwork!: AdventureFocusArtwork;
  const dispose = $effect.root(() => {
    artwork = new AdventureFocusArtwork(
      () => ({
        session,
        activeVaultId: "vault-1",
        entities: {},
        theme: "fantasy",
        readOnly: readOnly(),
      }),
      dependencies,
    );
  });
  disposers.push(dispose);
  flushSync();
  return {
    artwork,
    dependencies,
    dispose,
    load,
    destroy,
    selectPortrait,
    resolveImage,
    preferences,
  };
}

const privatePortrait: NpcPortraitSelection = {
  kind: "vault",
  name: "Mira",
  image: "images/mira.webp",
  alt: "Mira",
  subjectKey: "mira",
  description: "The ferryman",
};

describe("AdventureFocusArtwork", () => {
  it("resolves private portraits and releases its preference and resource subscriptions", async () => {
    const preferences = new ArtworkPreferences(null);
    const unsubscribe = vi.fn();
    vi.spyOn(preferences, "subscribe").mockReturnValue(unsubscribe);
    const { artwork, dispose, destroy, resolveImage } = setup({
      preferences,
      selectPortrait: () => privatePortrait,
    });
    await vi.waitFor(() =>
      expect(artwork.portrait?.src).toBe("vault:portrait"),
    );
    expect(resolveImage).toHaveBeenCalledWith("images/mira.webp");
    expect(artwork.portrait?.description).toBe("The ferryman");
    dispose();
    expect(destroy).toHaveBeenCalledOnce();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("loads a catalogue preview, provides the full image loader and releases owned URLs", async () => {
    const preview = { url: "blob:preview", release: vi.fn() };
    const full = { url: "blob:full", release: vi.fn() };
    const load = vi.fn().mockResolvedValueOnce(preview).mockResolvedValue(full);
    const asset = { id: "portrait-1" } as ArtworkAsset;
    const { artwork, dispose } = setup({
      selectPortrait: () => ({
        ...privatePortrait,
        kind: "catalogue",
        asset,
        aiLabel: "AI illustration",
        credits: "Credit",
      }),
      createDisplay: vi
        .fn()
        .mockReturnValue({ display: { load }, destroy: vi.fn() }),
    });
    await vi.waitFor(() => expect(artwork.portrait?.src).toBe("blob:preview"));
    expect(load).toHaveBeenCalledWith(
      asset,
      expect.any(AbortSignal),
      "preview",
    );
    const signal = new AbortController().signal;
    expect(await artwork.portrait?.loadFull?.(signal)).toBe(full);
    expect(load).toHaveBeenLastCalledWith(asset, signal, "display");
    expect(artwork.portrait?.credits).toBe("Credit");
    dispose();
    expect(preview.release).toHaveBeenCalledOnce();
    expect(full.release).not.toHaveBeenCalled();
  });

  it("releases late public image results after the view is destroyed", async () => {
    let resolve!: (handle: ArtworkBlobHandle) => void;
    const load = vi.fn<ArtworkDisplayService["load"]>(
      () => new Promise<ArtworkBlobHandle>((done) => (resolve = done)),
    );
    const { artwork, dispose } = setup({
      selectPortrait: () => ({
        ...privatePortrait,
        kind: "catalogue",
        asset: {} as ArtworkAsset,
        aiLabel: "AI illustration",
        credits: "Credit",
      }),
      createDisplay: vi
        .fn()
        .mockReturnValue({ display: { load }, destroy: vi.fn() }),
    });
    dispose();
    const handle = { url: "blob:late", release: vi.fn() };
    resolve(handle);
    await vi.waitFor(() => expect(handle.release).toHaveBeenCalledOnce());
    expect(artwork.portrait).toBeNull();
    expect(load.mock.calls[0]?.[1].aborted).toBe(true);
  });

  it("ignores private portrait results that arrive after unmount", async () => {
    let resolve!: (url: string) => void;
    const { artwork, dispose } = setup({
      selectPortrait: () => privatePortrait,
      resolveImage: () => new Promise<string>((done) => (resolve = done)),
    });
    dispose();
    resolve("vault:late");
    await Promise.resolve();
    expect(artwork.portrait).toBeNull();
  });

  it("keeps private portraits available when public artwork services are unavailable", async () => {
    const { artwork } = setup({
      selectPortrait: () => privatePortrait,
      createDisplay: () => {
        throw new Error("cache unavailable");
      },
    });
    await vi.waitFor(() =>
      expect(artwork.portrait?.src).toBe("vault:portrait"),
    );
  });

  it("does not initialise artwork resources when the feature flag is off", () => {
    const { artwork, dependencies } = setup({ isEnabled: () => false });
    expect(artwork.flagEnabled).toBe(false);
    expect(artwork.cueSummary).toBeNull();
    expect(dependencies.getCatalogue).not.toHaveBeenCalled();
    expect(dependencies.createDisplay).not.toHaveBeenCalled();
    expect(dependencies.selectPortrait).not.toHaveBeenCalled();
    expect(dependencies.report).not.toHaveBeenCalled();
  });

  it("updates matching when the device illustration preference changes", () => {
    const { preferences, selectPortrait } = setup();
    expect(selectPortrait).toHaveBeenLastCalledWith(
      null,
      "vault-1",
      {},
      true,
      "fantasy",
      [],
    );
    preferences.setEnabled(false);
    flushSync();
    expect(selectPortrait).toHaveBeenLastCalledWith(
      null,
      "vault-1",
      {},
      false,
      "fantasy",
      [],
    );
  });

  it("leaves the portrait empty when image resolution fails", async () => {
    const { artwork } = setup({
      selectPortrait: () => privatePortrait,
      resolveImage: vi.fn().mockRejectedValue(new Error("missing image")),
    });
    await Promise.resolve();
    expect(artwork.portrait).toBeNull();
  });
});

it("keeps artwork visible in read-only mode without reporting demand until writable", async () => {
  let readOnly = $state(true);
  const summary = { genre: "fantasy", place: null, npcs: [] };
  const { artwork, dependencies } = setup(
    {
      selectPortrait: () => privatePortrait,
      summarize: () => summary,
      getCatalogue: async () => [],
    },
    () => readOnly,
  );
  await vi.waitFor(() => expect(artwork.portrait?.src).toBe("vault:portrait"));
  expect(artwork.cueSummary).toMatchObject(summary);
  expect(dependencies.report).not.toHaveBeenCalled();
  readOnly = false;
  flushSync();
  expect(dependencies.report).toHaveBeenCalledWith(
    expect.objectContaining(summary),
    null,
    expect.objectContaining({ status: "ready" }),
  );
});

it("emits exactly one eligible matched observation after a deferred catalogue load", async () => {
  let resolve!: (assets: readonly ArtworkAsset[]) => void;
  const asset = seedArtwork.find(
    (asset) => asset.id === "loc-fantasy-forest-01",
  )!;
  const fetchFn = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify({ ok: true, protocolVersion: 3 })),
  );
  const reporter = new ArtworkDemandReporter({
    fetchFn,
    isOnline: () => true,
    isEnabled: () => true,
    resolveProxyUrl: () => "https://test",
  });
  const { artwork, dispose } = setup(
    {
      getCatalogue: () =>
        new Promise((done) => {
          resolve = done;
        }),
      versionCatalogue: async () => ({
        status: "ready",
        catalogueVersion: "a".repeat(64),
        publicAssetIds: new Set([asset.id]),
        publicAssets: new Map([[asset.id, asset]]),
      }),
      summarize: (...args) =>
        assessArtworkSummary(
          {
            genre: "fantasy",
            place: {
              name: "Private forest name",
              cues: ["forest"],
              match: args[5].length ? asset.id : null,
            },
            npcs: [],
          },
          "fantasy",
          args[5],
          true,
        ),
      report: (...args) => reporter.reportFromSummary(...args),
    },
    () => false,
    { id: "private-session" } as AdventureSession,
  );
  expect(artwork.cueSummary?.catalogueStatus).toBe("loading");
  expect(fetchFn).not.toHaveBeenCalled();
  resolve([asset]);
  await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
  expect(artwork.cueSummary?.catalogueStatus).toBe("ready");
  expect(JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body))).toMatchObject({
    matchedAssetId: asset.id,
    resolutionStatus: "catalogue-match",
  });
  expect(JSON.stringify(fetchFn.mock.calls)).not.toContain("private-session");
  window.dispatchEvent(new Event("online"));
  expect(fetchFn).toHaveBeenCalledTimes(1);
  dispose();
  window.dispatchEvent(new Event("online"));
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

it("reports neither a failed catalogue nor a failed version calculation; private previews remain available", async () => {
  const summary = {
    genre: "fantasy",
    place: { name: "Forest", cues: ["forest"], match: null },
    npcs: [],
  };
  for (const getCatalogue of [async () => null, async () => []]) {
    const { artwork, dependencies, dispose } = setup({
      getCatalogue,
      versionCatalogue: async () => {
        throw new Error("hash unavailable");
      },
      summarize: () => summary,
      selectPortrait: () => privatePortrait,
    });
    await vi.waitFor(() => {
      expect(artwork.cueSummary?.catalogueStatus).toBe("failed");
      expect(artwork.portrait?.src).toBe("vault:portrait");
    });
    expect(dependencies.report).not.toHaveBeenCalled();
    dispose();
  }
});

it("records a failed current preview against the correct local selection without inventing a gap", async () => {
  const summary = assessArtworkSummary(
    {
      genre: "fantasy",
      place: null,
      npcs: [
        {
          name: "Mira",
          subjectKey: privatePortrait.subjectKey,
          cues: ["scholar"],
          match: "vault:custom",
          reason: "vault-image",
        },
      ],
    },
    "fantasy",
    [],
    true,
  );
  const { artwork } = setup(
    {
      summarize: () => summary,
      selectPortrait: () => privatePortrait,
      resolveImage: vi.fn().mockRejectedValue(new Error("unavailable")),
      getCatalogue: async () => [],
    },
    () => false,
    { id: "current-session" } as AdventureSession,
  );
  await vi.waitFor(() =>
    expect(artwork.cueSummary?.npcs[0]?.assessment).toMatchObject({
      outcome: "private",
      gap: "not-evaluable",
      displayStatus: "failed",
    }),
  );
  artwork.recordLocationDisplay("previous-session", {
    subjectKey: privatePortrait.subjectKey,
    match: "vault:custom",
    status: "loaded",
  });
  flushSync();
  expect(artwork.cueSummary?.npcs[0]?.assessment?.displayStatus).toBe("failed");
});
