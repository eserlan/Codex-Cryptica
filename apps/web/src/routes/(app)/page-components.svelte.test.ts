import { beforeEach, describe, expect, it, vi } from "vitest";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { PageComponents } from "./page-components.svelte.js";
import Stub from "./__tests__/FrontPageStub.svelte";

vi.mock("#lib/stores/ui/onboarding.svelte.js", () => ({
  onboardingStore: { dismissedWorldPage: false },
}));

function loaders() {
  return {
    GraphView: vi.fn(async () => ({ default: Stub })),
    FrontPage: vi.fn(async () => ({ default: Stub })),
    EntityDetailPanel: vi.fn(async () => ({ default: Stub })),
    EmbeddedEntityView: vi.fn(async () => ({ default: Stub })),
    GuestChatPanel: vi.fn(async () => ({ default: Stub })),
    logError: vi.fn(),
  };
}
function createComponents(deps: ReturnType<typeof loaders>) {
  return new PageComponents(
    deps as unknown as ConstructorParameters<typeof PageComponents>[0],
  );
}

beforeEach(() => {
  onboardingStore.dismissedWorldPage = false;
  vi.restoreAllMocks();
});

describe("PageComponents", () => {
  it("loads each component and stops requesting loaded panels", async () => {
    const deps = loaders();
    const components = createComponents(deps);
    expect(components.needsLoading).toBe(true);
    components.loadHeavyComponents();
    await components.graphChunkInFlight;
    expect(components.GraphView).toBe(Stub);
    expect(components.graphChunkStatus).toBe("loaded");
    expect(components.needsLoading).toBe(false);
    components.loadHeavyComponents();
    for (const name of [
      "GraphView",
      "FrontPage",
      "EntityDetailPanel",
      "EmbeddedEntityView",
      "GuestChatPanel",
    ] as const) {
      expect(components[name]).toBe(Stub);
      expect(deps[name]).toHaveBeenCalledOnce();
    }
  });

  it("shares an in-flight graph request", async () => {
    const deps = loaders();
    const components = createComponents(deps);
    components.loadGraphView();
    const inFlight = components.graphChunkInFlight;
    components.loadGraphView();
    expect(components.graphChunkInFlight).toBe(inFlight);
    expect(deps.GraphView).toHaveBeenCalledOnce();
    expect(components.graphChunkStatus).toBe("loading");
    await inFlight;
    expect(components.graphChunkInFlight).toBeNull();
  });

  it.each([
    [false, "Failed to fetch dynamically imported module", "offline"],
    [true, "Failed to fetch dynamically imported module", "version_skew"],
    [true, "Unexpected network failure", "chunk_load_failed"],
  ])(
    "classifies graph failures with online=%s and allows explicit retry",
    async (online, message, reason) => {
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
      const deps = loaders();
      const error = new Error(message);
      deps.GraphView.mockRejectedValueOnce(error);
      const components = createComponents(deps);
      components.loadHeavyComponents();
      await components.graphChunkInFlight;
      expect(components.graphChunkStatus).toBe("error");
      expect(components.graphChunkReason).toBe(reason);
      expect(deps.logError).toHaveBeenCalledWith("GraphView", error);
      components.loadHeavyComponents();
      expect(deps.GraphView).toHaveBeenCalledOnce();
      components.loadGraphView();
      expect(components.graphChunkReason).toBeUndefined();
      await components.graphChunkInFlight;
      expect(components.graphChunkStatus).toBe("loaded");
    },
  );

  it("treats a graph module without a default export as a load failure", async () => {
    const deps = loaders();
    deps.GraphView.mockResolvedValueOnce({
      default: null as unknown as typeof Stub,
    });
    const components = createComponents(deps);
    components.loadGraphView();
    await components.graphChunkInFlight;
    expect(components.graphChunkStatus).toBe("error");
    expect(components.graphChunkReason).toBe("chunk_load_failed");
  });

  it.each([
    "FrontPage",
    "EntityDetailPanel",
    "EmbeddedEntityView",
    "GuestChatPanel",
  ] as const)(
    "logs %s failure and releases the world invitation only for FrontPage",
    async (name) => {
      const deps = loaders();
      const error = new Error("chunk missing");
      deps[name].mockRejectedValueOnce(error);
      const components = createComponents(deps);
      components.loadHeavyComponents();
      await components.graphChunkInFlight;
      expect(deps.logError).toHaveBeenCalledWith(name, error);
      expect(components[name]).toBeNull();
      expect(onboardingStore.dismissedWorldPage).toBe(name === "FrontPage");
      expect(components.needsLoading).toBe(true);
    },
  );

  it("keeps component and failure state isolated between route instances", async () => {
    const first = createComponents(loaders());
    const second = createComponents(loaders());
    first.loadGraphView();
    await first.graphChunkInFlight;
    expect(second.GraphView).toBeNull();
    expect(second.graphChunkStatus).toBe("idle");
  });
});
