/** @vitest-environment jsdom */

import { render, screen, fireEvent } from "@testing-library/svelte";
import { beforeAll, describe, expect, it, vi, beforeEach } from "vitest";

(global as any).$state = (v: any) => v;
(global as any).$derived = (fn: () => any) => fn();
(global as any).$effect = (_fn: () => any) => {};

// jsdom lacks Web Animations API — stub it so Svelte transitions don't throw
(global as any).Element.prototype.animate ??= () => ({
  finished: Promise.resolve(),
  cancel: () => {},
});

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => {
  const workflow = {
    open: true,
    launchMode: "workspace" as "workspace" | "contextual",
    sourceEntityId: null as string | null,
    generatorId: null as string | null,
  };
  return {
    modalUIStore: {
      get generatorWorkflow() {
        return workflow;
      },
      closeGeneratorWorkflow: vi.fn(),
      _workflow: workflow,
    },
  };
});

const captureMocks = vi.hoisted(() => ({
  result: vi.fn(),
  saved: vi.fn(),
}));
vi.mock("#lib/services/generator-journal-capture.js", () => ({
  publishGeneratedCapture: captureMocks.result,
  publishGeneratedSaved: captureMocks.saved,
}));

const soloMock = vi.hoisted(() => ({ isActive: false }));
vi.mock("#lib/stores/solo-session-instance.js", () => ({
  soloSessionStore: soloMock,
}));

const pageMock = vi.hoisted(() => ({
  url: new URL("http://localhost/"),
}));
vi.mock("$app/state", () => ({
  page: pageMock,
}));

const draftOverrides = vi.hoisted(
  () => ({}) as Partial<import("generator-engine").GeneratedDraft>,
);
const streamMock = vi.hoisted(() => ({
  events: [] as Array<{ type: "field"; key: string; value: string }>,
  waitForRelease: null as Promise<void> | null,
  release: null as (() => void) | null,
}));
const campaignServiceMocks = vi.hoisted(() => ({
  onDungeonStagedStats: null as
    | ((stats: import("generator-engine").DungeonStagedStats) => void)
    | null,
  onAdventureStagedStats: null as
    | ((stats: import("generator-engine").AdventureStagedStats) => void)
    | null,
}));

vi.mock("#lib/actions/focusTrap.js", () => ({
  focusTrap: () => ({ destroy: () => {} }),
}));

const { vaultMock, saveDraftMock, notifyMock } = vi.hoisted(() => {
  const vaultMock = {
    isGuest: false,
    entities: {} as Record<string, unknown>,
    createEntity: vi.fn(async () => "new-id"),
    addConnection: vi.fn(),
    throwOnSelect: false,
    _selectedEntityId: null as string | null,
    get selectedEntityId() {
      return this._selectedEntityId;
    },
    set selectedEntityId(id: string | null) {
      if (this.throwOnSelect) {
        throw new Error("editor pane unavailable");
      }
      this._selectedEntityId = id;
    },
  };
  const saveDraftMock = vi.fn(async () => ({
    entityId: "new-id",
    relationshipCreated: false,
  }));
  const notifyMock = vi.fn();
  return { vaultMock, saveDraftMock, notifyMock };
});

vi.mock("#lib/stores/vault.svelte.js", async () => {
  const { createSubscriber } = await import("svelte/reactivity");
  let notifyVault: (() => void) | null = null;
  const subscribeVault = createSubscriber((update) => {
    notifyVault = update;
    return () => {
      notifyVault = null;
    };
  });
  const proxy = new Proxy(vaultMock, {
    get(target, prop, receiver) {
      if (prop === "activeVaultId") subscribeVault();
      return Reflect.get(target, prop, receiver);
    },
    set(target, prop, value, receiver) {
      const ok = Reflect.set(target, prop, value, receiver);
      if (prop === "activeVaultId") notifyVault?.();
      return ok;
    },
  });
  return { vault: proxy };
});

vi.mock("#lib/stores/categories.svelte.js", () => ({
  categories: {
    getCategory: (id: string) => ({ id, icon: "user" }),
    list: [
      { id: "character", label: "Character" },
      { id: "location", label: "Location" },
    ],
  },
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: {
    notify: notifyMock,
  },
}));

vi.mock("generator-engine/campaign-generator-service", async () => {
  const actual = await vi.importActual<
    typeof import("generator-engine/campaign-generator-service")
  >("generator-engine/campaign-generator-service");
  const draft: import("generator-engine").GeneratedDraft = {
    title: "The Observatory of Weeping Veins",
    entityType: "location",
    summary: "A contested subterranean sanctuary.",
    content: "",
    lore: "",
    labels: ["dungeon", "location"],
    sourceGeneratorId: "dungeon",
    templateApplied: false,
  };
  class FakeCampaignGeneratorService extends actual.CampaignGeneratorService {
    constructor(
      ...args: ConstructorParameters<typeof actual.CampaignGeneratorService>
    ) {
      super(...args);
      campaignServiceMocks.onDungeonStagedStats =
        args.at(0)?.onDungeonStagedStats ?? null;
      campaignServiceMocks.onAdventureStagedStats =
        args.at(0)?.onAdventureStagedStats ?? null;
    }

    async *generateDraftStream() {
      for (const event of streamMock.events) yield event;
      if (streamMock.waitForRelease) await streamMock.waitForRelease;
      yield {
        type: "draft" as const,
        draft: { ...draft, ...draftOverrides },
      };
    }
    saveDraft = saveDraftMock;
  }
  return { ...actual, CampaignGeneratorService: FakeCampaignGeneratorService };
});

import CampaignGeneratorModal from "./CampaignGeneratorModal.svelte";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

const store = modalUIStore as typeof modalUIStore & {
  _workflow: {
    launchMode: "workspace" | "contextual";
    sourceEntityId: string | null;
    generatorId: string | null;
  };
};

describe("CampaignGeneratorModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    soloMock.isActive = false;
    pageMock.url = new URL("http://localhost/");
    for (const key of Object.keys(draftOverrides)) {
      delete (draftOverrides as Record<string, unknown>)[key];
    }
    streamMock.events = [];
    streamMock.waitForRelease = null;
    streamMock.release = null;
    campaignServiceMocks.onDungeonStagedStats = null;
    campaignServiceMocks.onAdventureStagedStats = null;
    store._workflow.launchMode = "workspace";
    store._workflow.sourceEntityId = null;
    store._workflow.generatorId = null;
    vaultMock.throwOnSelect = false;
    vaultMock._selectedEntityId = null;
    saveDraftMock.mockClear();
    saveDraftMock.mockResolvedValue({
      entityId: "new-id",
      relationshipCreated: false,
    });
  });

  // T018: generator selection / config form rendering
  it("renders a dialog with heading and close button", () => {
    render(CampaignGeneratorModal);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /generate/i })).toBeTruthy();
    expect(screen.getByLabelText("Close generator")).toBeTruthy();
  });

  it("logs staged dungeon diagnostics without generated issue text", () => {
    render(CampaignGeneratorModal);
    const logger = vi.spyOn(console, "debug").mockImplementation(() => {});
    const contentSentinel = "PRIVATE_CAMPAIGN_ISSUE_SENTINEL";
    const stats = {
      outcome: "staged" as const,
      aiCalls: 4,
      repairedStages: ["factions" as const],
      reviewIssues: [contentSentinel],
      reviewSkipped: false,
      coherenceRepaired: true,
      remainingIssues: [contentSentinel],
    };

    campaignServiceMocks.onDungeonStagedStats?.(stats);

    expect(logger).toHaveBeenCalledWith(
      "[Generator] staged dungeon run",
      expect.objectContaining({
        outcome: "staged",
        aiCalls: 4,
        repairedStageCount: 1,
        reviewIssueCount: 1,
        remainingIssueCount: 1,
      }),
    );
    expect(JSON.stringify(logger.mock.calls)).not.toContain(contentSentinel);
    logger.mockRestore();
  });

  it("logs staged adventure diagnostics without generated issue text", () => {
    render(CampaignGeneratorModal);
    const logger = vi.spyOn(console, "debug").mockImplementation(() => {});
    const contentSentinel = "PRIVATE_ADVENTURE_ISSUE_SENTINEL";

    campaignServiceMocks.onAdventureStagedStats?.({
      outcome: "fell-back",
      stoppedAt: "cast",
      aiCalls: 3,
      elapsedMs: 1200,
      repairedStages: ["situation"],
      remainingIssues: [contentSentinel],
    });

    expect(logger).toHaveBeenCalledWith(
      "[Generator] staged adventure run",
      expect.objectContaining({
        outcome: "fell-back",
        stoppedAt: "cast",
        aiCalls: 3,
        elapsedMs: 1200,
        repairedStageCount: 1,
        remainingIssueCount: 1,
      }),
    );
    expect(JSON.stringify(logger.mock.calls)).not.toContain(contentSentinel);
    logger.mockRestore();
  });

  // T019: cancel/close leaves campaign data unchanged
  it("calls closeGeneratorWorkflow when close button is clicked", async () => {
    render(CampaignGeneratorModal);
    await fireEvent.click(screen.getByLabelText("Close generator"));
    expect(modalUIStore.closeGeneratorWorkflow).toHaveBeenCalledOnce();
  });

  // T020: contextual launch shows source entity hint
  it("shows contextual hint when launched from an entity", () => {
    store._workflow.launchMode = "contextual";
    store._workflow.sourceEntityId = "entity-99";
    render(CampaignGeneratorModal);
    expect(screen.getByTestId("contextual-hint")).toBeTruthy();
    expect(screen.getByText("entity-99")).toBeTruthy();
  });

  it("does not show contextual hint in workspace mode", () => {
    render(CampaignGeneratorModal);
    expect(screen.queryByTestId("contextual-hint")).toBeNull();
  });

  // T033: AI unavailable messaging — non-AI generation must remain accessible
  it("configure stage shows a Generate button regardless of AI availability", () => {
    render(CampaignGeneratorModal);
    // The config form must always offer a way to generate (non-AI path).
    expect(screen.getByRole("button", { name: /generate/i })).toBeTruthy();
  });

  it("workspace launch keeps chrome modal styling", () => {
    render(CampaignGeneratorModal);
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("data-themed")).toBe("chrome");
    expect(dialog.className).toContain("bg-chrome-surface");
    expect(dialog.className).toContain("border-chrome-border");
    const heading = screen.getByRole("heading", { name: /generate/i });
    expect(heading.className).toContain("text-chrome-accent");
  });

  it("contextual launch remaps chrome tokens to the active theme", () => {
    store._workflow.launchMode = "contextual";
    store._workflow.sourceEntityId = "entity-99";

    render(CampaignGeneratorModal);

    const dialog = screen.getByRole("dialog");
    const style = dialog.getAttribute("style") ?? "";
    expect(dialog.getAttribute("data-themed")).toBe("theme");
    expect(style).toContain(
      "--color-chrome-surface: var(--color-theme-surface)",
    );
    expect(style).toContain("--color-chrome-border: var(--color-theme-border)");
    expect(style).toContain(
      "--color-chrome-accent: var(--color-theme-primary)",
    );
    expect(style).toContain("--color-chrome-text: var(--color-theme-text)");
    expect(style).toContain(
      "--color-chrome-muted: color-mix(in srgb, var(--color-theme-text) 85%, var(--color-theme-surface))",
    );
  });

  // Regression for #2742: with a vault open, generating a result and
  // clicking "Open in Editor" must create the entity and select it.
  it("saves the generated draft and opens it in the editor", async () => {
    store._workflow.generatorId = "dungeon";
    render(CampaignGeneratorModal);

    await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByRole("button", { name: "Open in Editor" });

    await fireEvent.click(
      screen.getByRole("button", { name: "Open in Editor" }),
    );

    await vi.waitFor(() => {
      expect(saveDraftMock).toHaveBeenCalledOnce();
      expect(vaultMock._selectedEntityId).toBe("new-id");
    });
    expect(modalUIStore.closeGeneratorWorkflow).toHaveBeenCalledOnce();
    expect(notificationStore.notify).not.toHaveBeenCalled();
  });

  // Regression for #2742: the entity must already be saved and the modal
  // must still close (with a visible error) even if opening it in the
  // editor fails — the draft must never silently vanish.
  it("still closes and surfaces an error if opening the saved entity fails", async () => {
    store._workflow.generatorId = "dungeon";
    vaultMock.throwOnSelect = true;
    render(CampaignGeneratorModal);

    await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByRole("button", { name: "Open in Editor" });

    await fireEvent.click(
      screen.getByRole("button", { name: "Open in Editor" }),
    );

    await vi.waitFor(() => {
      expect(saveDraftMock).toHaveBeenCalledOnce();
      expect(modalUIStore.closeGeneratorWorkflow).toHaveBeenCalledOnce();
    });
    expect(notificationStore.notify).toHaveBeenCalledWith(
      expect.stringContaining("couldn't be opened automatically"),
      "error",
      true,
    );
  });

  describe("journal capture (Solo Play Loop, FR-008)", () => {
    beforeEach(() => {
      captureMocks.result.mockClear();
      captureMocks.saved.mockClear();
      saveDraftMock.mockClear();
    });

    it("records the generated result when the draft reaches review", async () => {
      store._workflow.generatorId = "dungeon";
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByRole("button", { name: "Open in Editor" });

      expect(captureMocks.result).toHaveBeenCalledTimes(1);
      expect(captureMocks.result.mock.calls[0][0]).toEqual(
        expect.objectContaining({ generatorId: "dungeon" }),
      );
    });

    it("records a follow-up entry after a successful save", async () => {
      store._workflow.generatorId = "dungeon";
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByRole("button", { name: "Open in Editor" });
      await fireEvent.click(
        screen.getByRole("button", { name: "Open in Editor" }),
      );

      await vi.waitFor(() =>
        expect(captureMocks.saved).toHaveBeenCalledTimes(1),
      );
    });

    it("does not record a save when saving fails", async () => {
      store._workflow.generatorId = "dungeon";
      saveDraftMock.mockRejectedValueOnce(new Error("disk full"));
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByRole("button", { name: "Open in Editor" });
      await fireEvent.click(
        screen.getByRole("button", { name: "Open in Editor" }),
      );

      await vi.waitFor(() => expect(saveDraftMock).toHaveBeenCalledOnce());
      expect(captureMocks.saved).not.toHaveBeenCalled();
    });

    it("still reaches review when the journal publisher throws", async () => {
      store._workflow.generatorId = "dungeon";
      captureMocks.result.mockImplementationOnce(() => {
        throw new Error("journal unavailable");
      });
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      expect(
        await screen.findByRole("button", { name: "Open in Editor" }),
      ).toBeTruthy();
    });
  });

  describe("spoiler shield (solo play)", () => {
    const generateAdventure = async (generatorId: string) => {
      store._workflow.generatorId = generatorId;
      Object.assign(draftOverrides, {
        sourceGeneratorId: generatorId,
        content: "The harbourmaster is the cultist.",
      });
      render(CampaignGeneratorModal);
      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByRole("button", { name: "Open in Editor" });
    };

    it("hides an adventure's plot during a solo session", async () => {
      soloMock.isActive = true;
      await generateAdventure("adventure");

      expect(screen.getByTestId("spoiler-shield")).toBeTruthy();
      expect(
        screen.queryByText("The harbourmaster is the cultist."),
      ).toBeNull();
    });

    it("does not show streamed adventure lore during a solo session", async () => {
      soloMock.isActive = true;
      store._workflow.generatorId = "adventure";
      streamMock.events = [
        {
          type: "field",
          key: "lore",
          value: "The harbourmaster is the cultist.",
        },
      ];
      streamMock.waitForRelease = new Promise<void>((resolve) => {
        streamMock.release = resolve;
      });
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByTestId("generator-stream-preview");

      expect(
        screen.queryByText("The harbourmaster is the cultist."),
      ).toBeNull();

      streamMock.release?.();
      await screen.findByRole("button", { name: "Open in Editor" });
    });

    it("shows the adventure in full outside a solo session", async () => {
      await generateAdventure("adventure");

      expect(screen.queryByTestId("spoiler-shield")).toBeNull();
      expect(
        screen.getByText("The harbourmaster is the cultist."),
      ).toBeTruthy();
    });

    it("leaves other generators unshielded during a solo session", async () => {
      soloMock.isActive = true;
      await generateAdventure("dungeon");

      expect(screen.queryByTestId("spoiler-shield")).toBeNull();
      expect(
        screen.getByText("The harbourmaster is the cultist."),
      ).toBeTruthy();
    });

    it("hides a one-shot draft's central truth and GM notes in solo-session mode until revealed", async () => {
      soloMock.isActive = true;
      store._workflow.generatorId = "one-shot";
      Object.assign(draftOverrides, {
        sourceGeneratorId: "one-shot",
        entityType: "note",
        summary: "A winter storm traps travellers at the relay.",
        content: "ONE_SHOT_CENTRAL_TRUTH",
        lore: "ONE_SHOT_GM_CHEAT_SHEET",
      });
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByRole("button", { name: "Open in Editor" });

      expect(screen.getByTestId("spoiler-shield")).toBeTruthy();
      expect(
        screen.getByText("A winter storm traps travellers at the relay."),
      ).toBeTruthy();
      expect(screen.queryByText("ONE_SHOT_CENTRAL_TRUTH")).toBeNull();
      expect(screen.queryByText("ONE_SHOT_GM_CHEAT_SHEET")).toBeNull();

      await fireEvent.click(screen.getByTestId("spoiler-reveal"));
      expect(screen.getByText("ONE_SHOT_CENTRAL_TRUTH")).toBeTruthy();
      expect(screen.getByText("ONE_SHOT_GM_CHEAT_SHEET")).toBeTruthy();
    });

    it("hides a one-shot draft's central truth and GM notes on the Adventure route until revealed", async () => {
      pageMock.url = new URL("http://localhost/adventure");
      store._workflow.generatorId = "one-shot";
      Object.assign(draftOverrides, {
        sourceGeneratorId: "one-shot",
        entityType: "note",
        summary: "A winter storm traps travellers at the relay.",
        content: "ADVENTURE_ROUTE_CENTRAL_TRUTH",
        lore: "ADVENTURE_ROUTE_GM_NOTES",
      });
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByRole("button", { name: "Open in Editor" });

      expect(screen.getByTestId("spoiler-shield")).toBeTruthy();
      expect(screen.queryByText("ADVENTURE_ROUTE_CENTRAL_TRUTH")).toBeNull();
      expect(screen.queryByText("ADVENTURE_ROUTE_GM_NOTES")).toBeNull();

      await fireEvent.click(screen.getByTestId("spoiler-reveal"));
      expect(screen.getByText("ADVENTURE_ROUTE_CENTRAL_TRUTH")).toBeTruthy();
      expect(screen.getByText("ADVENTURE_ROUTE_GM_NOTES")).toBeTruthy();
    });

    it("shields hidden contextProvenance titles until Reveal the full adventure is clicked", async () => {
      soloMock.isActive = true;
      store._workflow.generatorId = "one-shot";
      Object.assign(draftOverrides, {
        sourceGeneratorId: "one-shot",
        entityType: "note",
        summary: "A winter storm traps travellers at the relay.",
        content: "ONE_SHOT_CENTRAL_TRUTH",
        lore: "ONE_SHOT_GM_CHEAT_SHEET",
        contextProvenance: [
          { id: "pub-1", title: "Silver Keep", visibility: "visible" },
          {
            id: "hid-1",
            title: "SECRET_CULT_PROVENANCE",
            visibility: "hidden",
          },
        ],
      });
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByRole("button", { name: "Open in Editor" });

      expect(screen.getByTestId("in-vault-provenance").textContent).toContain(
        "Silver Keep",
      );
      expect(
        screen.getByTestId("in-vault-provenance").textContent,
      ).not.toContain("SECRET_CULT_PROVENANCE");
      expect(screen.queryByText("SECRET_CULT_PROVENANCE")).toBeNull();

      await fireEvent.click(screen.getByTestId("spoiler-reveal"));
      expect(screen.getByTestId("in-vault-provenance").textContent).toContain(
        "SECRET_CULT_PROVENANCE",
      );
    });

    it("shields hidden primaryLanguageTitle until Reveal the full adventure is clicked", async () => {
      soloMock.isActive = true;
      store._workflow.generatorId = "one-shot";
      Object.assign(draftOverrides, {
        sourceGeneratorId: "one-shot",
        entityType: "note",
        summary: "A winter storm traps travellers at the relay.",
        content: "ONE_SHOT_CENTRAL_TRUTH",
        lore: "ONE_SHOT_GM_CHEAT_SHEET",
        primaryLanguageId: "lang-hidden",
        primaryLanguageTitle: "SECRET_CIPHER_TONGUE",
        primaryLanguageVisibility: "hidden",
      });
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByRole("button", { name: "Open in Editor" });

      expect(screen.queryByTestId("primary-language-context")).toBeNull();
      expect(screen.queryByText("SECRET_CIPHER_TONGUE")).toBeNull();

      await fireEvent.click(screen.getByTestId("spoiler-reveal"));
      expect(
        screen.getByTestId("primary-language-context").textContent,
      ).toContain("SECRET_CIPHER_TONGUE");
    });
  });

  describe("rumour play", () => {
    async function rumourDraft() {
      const { generateRumourLocal } =
        await vi.importActual<typeof import("generator-engine")>(
          "generator-engine",
        );
      let seed = 11;
      const output = generateRumourLocal({}, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0x100000000;
      });
      return {
        title: output.title,
        summary: output.summary ?? "",
        content: output.content,
        lore: output.lore,
        labels: ["rumour"],
        entityType: "note",
        sourceGeneratorId: "rumour" as const,
        templateApplied: false,
      };
    }

    it("hides streamed rumour GM notes even outside a solo session", async () => {
      store._workflow.generatorId = "rumour";
      streamMock.events = [
        { type: "field", key: "title", value: "Word Around Town" },
        { type: "field", key: "lore", value: "The miller hides the grain." },
      ];
      streamMock.waitForRelease = new Promise<void>((resolve) => {
        streamMock.release = resolve;
      });
      render(CampaignGeneratorModal);
      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByTestId("generator-stream-preview");
      expect(screen.queryByText("The miller hides the grain.")).toBeNull();
      expect(screen.getByText("Word Around Town")).toBeTruthy();
      streamMock.release?.();
    });

    it("disables rumour play and explains why while AI Disabled is on", async () => {
      const { discoveryPolicyStore } =
        await import("#lib/stores/ui/discovery-policy.svelte.js");
      discoveryPolicyStore.aiDisabled = true;
      try {
        store._workflow.generatorId = "rumour";
        Object.assign(draftOverrides, await rumourDraft());
        render(CampaignGeneratorModal);
        await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
        await screen.findByTestId("rumour-play-actions");
        expect(screen.getByTestId("rumour-play-ai-disabled")).toBeTruthy();
        for (const button of screen.getAllByRole("button", {
          name: "Play with Oracle",
        })) {
          expect((button as HTMLButtonElement).disabled).toBe(true);
        }
      } finally {
        discoveryPolicyStore.aiDisabled = false;
      }
    });

    it("reopens on the kept rumour batch after a cancelled start", async () => {
      const { rumourAdventureHandoff } =
        await import("#lib/stores/oracle/rumour-adventure-handoff.svelte.js");
      (vaultMock as any).activeVaultId = "vault-1";
      try {
        const kept = await rumourDraft();
        rumourAdventureHandoff.prepare("vault-1", {} as any, {} as any, kept);
        expect(rumourAdventureHandoff.cancel("vault-1")).toBe(true);
        store._workflow.generatorId = "rumour";
        render(CampaignGeneratorModal);
        // Straight to review on the same batch, without generating again.
        expect(await screen.findByTestId("rumour-play-actions")).toBeTruthy();
        expect(screen.getByDisplayValue(kept.title)).toBeTruthy();
        expect(rumourAdventureHandoff.takeSourceDraft("vault-1")).toBeNull();
      } finally {
        delete (vaultMock as any).activeVaultId;
        rumourAdventureHandoff.clear();
      }
    });
  });

  describe("ready-made adventure play", () => {
    async function adventureDraft() {
      const { generateAdventureLocal } =
        await vi.importActual<typeof import("generator-engine")>(
          "generator-engine",
        );
      let seed = 42;
      const output = generateAdventureLocal({ themeId: "fantasy" }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 0x100000000;
      });
      return {
        title: output.title,
        summary: output.summary ?? "",
        content: output.content,
        lore: output.lore,
        labels: ["adventure"],
        entityType: "note",
        sourceGeneratorId: "adventure" as const,
        templateApplied: false,
      };
    }

    it("renders adventure-play-action when reviewing an adventure draft", async () => {
      store._workflow.generatorId = "adventure";
      Object.assign(draftOverrides, await adventureDraft());
      render(CampaignGeneratorModal);
      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));

      expect(await screen.findByTestId("adventure-play-action")).toBeTruthy();
      expect(screen.getByTestId("play-generated-adventure")).toBeTruthy();
      expect(screen.getByTestId("save-play-full-module")).toBeTruthy();
      expect(screen.getByTestId("export-adventure-v1-json")).toBeTruthy();
    });

    it("keeps Export .v1.json available in Guest mode inside the modal", async () => {
      vaultMock.isGuest = true;
      try {
        store._workflow.generatorId = "adventure";
        Object.assign(draftOverrides, await adventureDraft());
        render(CampaignGeneratorModal);
        await fireEvent.click(screen.getByRole("button", { name: "Generate" }));

        expect(await screen.findByTestId("adventure-play-action")).toBeTruthy();
        expect(screen.getByTestId("export-adventure-v1-json")).toBeTruthy();
        expect(screen.queryByTestId("save-play-full-module")).toBeNull();
      } finally {
        vaultMock.isGuest = false;
      }
    });

    it("reopens on the kept adventure draft after a cancelled start", async () => {
      const { rumourAdventureHandoff } =
        await import("#lib/stores/oracle/rumour-adventure-handoff.svelte.js");
      (vaultMock as any).activeVaultId = "vault-1";
      try {
        const kept = await adventureDraft();
        rumourAdventureHandoff.prepareAdventure(
          "vault-1",
          { playerVisible: { title: kept.title } } as any,
          {} as any,
          kept,
        );
        expect(rumourAdventureHandoff.cancel("vault-1")).toBe(true);
        store._workflow.generatorId = "adventure";

        render(CampaignGeneratorModal);
        expect(await screen.findByTestId("adventure-play-action")).toBeTruthy();
        expect(screen.getByDisplayValue(kept.title)).toBeTruthy();
        expect(rumourAdventureHandoff.takeSourceDraft("vault-1")).toBeNull();
      } finally {
        delete (vaultMock as any).activeVaultId;
        rumourAdventureHandoff.clear();
      }
    });

    it("passes edited title/labels snapshot and locks review inputs while Save & Play Full Module compiles", async () => {
      const pkgMod = await import("./campaign-adventure-package.js");
      let resolveSave!: () => void;
      let rejectSave!: (reason?: unknown) => void;
      const savePromise = new Promise<void>((res, rej) => {
        resolveSave = res;
        rejectSave = rej;
      });
      const savePlaySpy = vi
        .spyOn(pkgMod, "saveAndPlayCampaignAdventureModule")
        .mockImplementation(() => savePromise);
      store._workflow.generatorId = "adventure";
      Object.assign(draftOverrides, await adventureDraft());

      try {
        render(CampaignGeneratorModal);
        await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
        await screen.findByTestId("save-play-full-module");

        const titleInput = screen.getByLabelText("Title") as HTMLInputElement;
        const labelsInput = screen.getByLabelText("Labels") as HTMLInputElement;
        await fireEvent.input(titleInput, {
          target: { value: "Edited Bell Module" },
        });
        await fireEvent.input(labelsInput, {
          target: { value: "adventure, edited-label" },
        });

        await fireEvent.click(screen.getByTestId("save-play-full-module"));

        await vi.waitFor(() => expect(savePlaySpy).toHaveBeenCalledOnce());
        expect(savePlaySpy.mock.calls[0]?.[0].draft.title).toBe(
          "Edited Bell Module",
        );
        expect(savePlaySpy.mock.calls[0]?.[0].draft.labels).toEqual([
          "adventure",
          "edited-label",
        ]);
        expect(savePlaySpy.mock.calls[0]?.[0].isStale?.()).toBe(false);
        expect(titleInput.disabled).toBe(true);
        expect(labelsInput.disabled).toBe(true);

        rejectSave(new Error("Compilation failed"));
        await screen.findByText("Compilation failed");
        expect(titleInput.disabled).toBe(false);
        expect(labelsInput.disabled).toBe(false);
        resolveSave();
      } finally {
        savePlaySpy.mockRestore();
      }
    });
  });

  it("passes themeId and generatorOptions through to campaignGeneratorSaver on save", async () => {
    const { campaignGeneratorSaver } =
      await import("./campaign-generator-save.js");
    const saveSpy = vi.spyOn(campaignGeneratorSaver, "save");
    store._workflow.generatorId = "npc";
    Object.assign(draftOverrides, {
      title: "Bram",
      entityType: "character",
      sourceGeneratorId: "npc",
      labels: ["innkeeper"],
    });
    render(CampaignGeneratorModal);

    await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByRole("button", { name: "Open in Editor" });
    await fireEvent.click(
      screen.getByRole("button", { name: "Open in Editor" }),
    );

    await vi.waitFor(() => expect(saveSpy).toHaveBeenCalledOnce());
    expect(saveSpy.mock.calls[0]?.[2]).toEqual(
      expect.objectContaining({
        themeId: expect.any(String),
        generatorOptions: expect.any(Object),
      }),
    );
    saveSpy.mockRestore();
  });

  describe("one-shot review and save step", () => {
    // The first load of the planner is slow; do it outside the tests' waits.
    beforeAll(async () => {
      await import("@codex/adventure-engine/materialiser");
    });

    async function oneShotDraft(matchedNpcTitle?: string) {
      const { generateOneShotLocal } =
        await vi.importActual<typeof import("generator-engine")>(
          "generator-engine",
        );
      const out = generateOneShotLocal({ durationHours: 3 });
      if (matchedNpcTitle && out.oneShot?.npcs[0]) {
        out.oneShot.npcs[0].name = matchedNpcTitle;
      }
      return {
        title: out.title,
        summary: out.summary ?? "",
        content: out.content,
        lore: out.lore ?? "",
        labels: out.labels,
        entityType: "note",
        sourceGeneratorId: "one-shot" as const,
        oneShot: out.oneShot,
        oneShotMeta: { aiFallback: true },
        templateApplied: false,
      };
    }

    it("renders OneShotReviewPanel + OneShotSaveStep and commits zero entities on Cancel", async () => {
      store._workflow.generatorId = "one-shot";
      Object.assign(draftOverrides, await oneShotDraft());
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByTestId("one-shot-review-panel");
      expect(screen.getByTestId("one-shot-save-step")).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: /Open in Editor/ }),
      ).toBeNull();

      await fireEvent.click(screen.getByRole("button", { name: /^Cancel$/i }));
      expect(vaultMock.createEntity).not.toHaveBeenCalled();
      expect(vaultMock.addConnection).not.toHaveBeenCalled();
      expect(saveDraftMock).not.toHaveBeenCalled();
      expect(
        await screen.findByRole("button", { name: "Generate" }),
      ).toBeTruthy();
    });

    it("propagates edited title, confirmedReuse, and requestVaultId on Save, transitioning to completion summary", async () => {
      const { campaignGeneratorSaver } =
        await import("./campaign-generator-save.js");
      const saveSpy = vi
        .spyOn(campaignGeneratorSaver, "save")
        .mockResolvedValue({
          rootEntityId: "root-1",
          rootTitle: "Edited Vault One-Shot",
          adventureLabel: "adventure:edited-vault-one-shot",
          packageId: "one-shot-pkg-1",
          packageHash: "hash-1",
          createdCount: 5,
          reusedCount: 1,
          edgesCreated: 4,
          edgesSkipped: 0,
          hiddenCount: 3,
          warnings: [],
          reusedEntityIds: ["npc-1"],
          createdEntityIds: ["root-1"],
        });
      (vaultMock as any).activeVaultId = "vault-1";
      vaultMock.entities = {
        "npc-1": { id: "npc-1", title: "Captain Vance", type: "character" },
      };
      try {
        store._workflow.generatorId = "one-shot";
        const matchedDraft = await oneShotDraft("Captain Vance");
        const npcSourceId = matchedDraft.oneShot!.npcs[0]!.id;
        Object.assign(draftOverrides, matchedDraft);
        render(CampaignGeneratorModal);

        await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
        await screen.findByTestId("one-shot-review-panel");

        const titleInput = screen.getByLabelText("Title") as HTMLInputElement;
        await fireEvent.input(titleInput, {
          target: { value: "Edited Vault One-Shot" },
        });
        const reuseSelect = (await screen.findByLabelText(
          "Match action for Captain Vance",
        )) as HTMLSelectElement;
        expect(reuseSelect.value).toBe("");
        await fireEvent.change(reuseSelect, { target: { value: "npc-1" } });

        const saveBtn = screen.getByRole("button", {
          name: /^Save$/i,
        }) as HTMLButtonElement;
        await vi.waitFor(() => expect(saveBtn.disabled).toBe(false));
        await fireEvent.click(saveBtn);
        await vi.waitFor(() => expect(saveSpy).toHaveBeenCalledOnce());

        expect(saveSpy.mock.calls[0]?.[0].title).toBe("Edited Vault One-Shot");
        expect(saveSpy.mock.calls[0]?.[2]).toEqual(
          expect.objectContaining({
            requestVaultId: "vault-1",
            useGraphMaterialiser: true,
            deferNavigation: true,
            options: expect.objectContaining({
              oneShotChoices: expect.objectContaining({
                noteTitle: "Edited Vault One-Shot",
                gmOnly: true,
                confirmedReuse: { [npcSourceId]: "npc-1" },
                requestVaultId: "vault-1",
              }),
            }),
          }),
        );
        expect(
          await screen.findByTestId("one-shot-save-completion"),
        ).toBeTruthy();
      } finally {
        saveSpy.mockRestore();
        vaultMock.entities = {};
        delete (vaultMock as any).activeVaultId;
      }
    });

    it("hides Revise controls in OneShotReviewPanel when discoveryPolicyStore.aiDisabled is true (Finding 5)", async () => {
      const { discoveryPolicyStore } =
        await import("#lib/stores/ui/discovery-policy.svelte.js");
      discoveryPolicyStore.aiDisabled = true;
      try {
        store._workflow.generatorId = "one-shot";
        Object.assign(draftOverrides, await oneShotDraft());
        render(CampaignGeneratorModal);

        await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
        await screen.findByTestId("one-shot-review-panel");

        expect(screen.queryByRole("button", { name: /^Revise /i })).toBeNull();
      } finally {
        discoveryPolicyStore.aiDisabled = false;
      }
    });

    it("clears stale one-shot review on vault switch without displaying or matching Vault B entities (Finding 6)", async () => {
      const { vault } = await import("#lib/stores/vault.svelte.js");
      (vault as any).activeVaultId = "vault-1";
      vaultMock.entities = {};
      try {
        store._workflow.generatorId = "one-shot";
        Object.assign(draftOverrides, await oneShotDraft("Captain Vance"));
        render(CampaignGeneratorModal);

        await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
        await screen.findByTestId("one-shot-review-panel");

        const vaultBEntitiesSpy = vi.fn(() => ({
          "vb-npc": { id: "vb-npc", title: "Captain Vance", type: "character" },
        }));
        Object.defineProperty(vaultMock, "entities", {
          configurable: true,
          get: vaultBEntitiesSpy,
        });

        (vault as any).activeVaultId = "vault-2";

        await vi.waitFor(() =>
          expect(screen.queryByTestId("one-shot-review-panel")).toBeNull(),
        );
        expect(
          screen.queryByLabelText("Match action for Captain Vance"),
        ).toBeNull();
        expect(
          await screen.findByRole("button", { name: "Generate" }),
        ).toBeTruthy();
      } finally {
        Object.defineProperty(vaultMock, "entities", {
          configurable: true,
          writable: true,
          value: {},
        });
        (vault as any).activeVaultId = undefined;
      }
    });

    it("provides --color-chrome-on-accent on the shared contextual dialog container for both OneShotSaveStep and OneShotRefineSection", async () => {
      store._workflow.launchMode = "contextual";
      store._workflow.sourceEntityId = "src-1";
      store._workflow.generatorId = "one-shot";
      Object.assign(draftOverrides, await oneShotDraft());
      render(CampaignGeneratorModal);

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      const reviewPanel = await screen.findByTestId("one-shot-review-panel");
      const refinePanel = screen.getByTestId("one-shot-refine-panel");
      const saveStep = screen.getByTestId("one-shot-save-step");
      const dialog = screen.getByRole("dialog");

      expect(dialog.getAttribute("data-themed")).toBe("theme");
      expect(dialog.style.getPropertyValue("--color-chrome-accent")).toBe(
        "var(--color-theme-primary)",
      );
      expect(dialog.style.getPropertyValue("--color-chrome-on-accent")).toBe(
        "var(--color-theme-on-primary)",
      );
      expect(dialog.contains(saveStep)).toBe(true);
      expect(dialog.contains(refinePanel)).toBe(true);
      expect(
        reviewPanel.style.getPropertyValue("--color-chrome-on-accent"),
      ).toBe("");
    });
  });
});
