/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEntity as createVaultEntity } from "#lib/stores/vault/entities.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { IncompleteMaterialisationRollbackError } from "#lib/services/adventure/adventure-graph-materialiser-types.js";

(global as any).$state = (v: any) => v;
(global as any).$derived = (fn: () => any) => fn();
(global as any).$effect = (_fn: () => any) => {};
(global as any).Element.prototype.animate ??= () => ({
  finished: Promise.resolve(),
  cancel: () => {},
});

vi.mock("#lib/actions/focusTrap.js", () => ({
  focusTrap: () => ({ destroy: () => {} }),
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => {
  const workflow = {
    open: true,
    launchMode: "workspace" as "workspace" | "contextual",
    sourceEntityId: null as string | null,
    generatorId: "one-shot" as string | null,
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

vi.mock("#lib/services/generator-journal-capture.js", () => ({
  publishGeneratedCapture: vi.fn(),
  publishGeneratedSaved: vi.fn(),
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

const { vaultMock, explorerMock, layoutMock } = vi.hoisted(() => {
  const vaultMock = {
    activeVaultId: "vault-1" as string | null,
    isGuest: false,
    entities: {} as Record<string, LocalEntity>,
    selectedEntityId: null as string | null,
    createEntity: vi.fn(
      async (
        type: LocalEntity["type"],
        title: string,
        data: Partial<LocalEntity> = {},
      ) => {
        const created = createVaultEntity(
          title,
          type,
          data,
          vaultMock.entities,
        );
        vaultMock.entities = { ...vaultMock.entities, [created.id]: created };
        return created.id;
      },
    ),
    addConnection: vi.fn(
      async (
        sourceId: string,
        targetId: string,
        type: string,
        label?: string,
        strength = 1,
        options?: { hidden?: boolean },
      ) => {
        const src = vaultMock.entities[sourceId];
        if (!src) return false;
        src.connections = [
          ...(src.connections ?? []),
          {
            target: targetId,
            type,
            strength,
            ...(label !== undefined ? { label } : {}),
            ...(options?.hidden ? { hidden: true } : {}),
          },
        ];
        return true;
      },
    ),
    updateEntity: vi.fn(
      async (
        id: string,
        updates: {
          labels?: string[];
          connections?: LocalEntity["connections"];
        },
      ) => {
        const target = vaultMock.entities[id];
        if (!target) return false;
        vaultMock.entities = {
          ...vaultMock.entities,
          [id]: {
            ...target,
            ...(updates.labels !== undefined ? { labels: updates.labels } : {}),
            ...(updates.connections !== undefined
              ? { connections: updates.connections }
              : {}),
          },
        };
        return true;
      },
    ),
    bulkDelete: vi.fn(async (ids: string[]) => {
      const next = { ...vaultMock.entities };
      for (const id of ids) delete next[id];
      vaultMock.entities = next;
      return { failedIds: [], cancelledIds: [] };
    }),
  };

  const explorerMock = {
    labelFilters: new Set<string>(),
    toggleLabelFilter: vi.fn((label: string, isMulti = false) => {
      if (isMulti) {
        const next = new Set(explorerMock.labelFilters);
        if (next.has(label)) next.delete(label);
        else next.add(label);
        explorerMock.labelFilters = next;
      } else if (
        explorerMock.labelFilters.has(label) &&
        explorerMock.labelFilters.size === 1
      ) {
        explorerMock.labelFilters = new Set();
      } else {
        explorerMock.labelFilters = new Set([label]);
      }
    }),
  };

  const layoutMock = {
    mainViewMode: "visualization" as "visualization" | "focus",
    isMobile: false,
    leftSidebarOpen: false,
    activeSidebarTool: "none" as "none" | "explorer" | "oracle" | "shelf",
  };

  return { vaultMock, explorerMock, layoutMock };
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
      if (prop === "activeVaultId" || prop === "entities") subscribeVault();
      return Reflect.get(target, prop, receiver);
    },
    set(target, prop, value, receiver) {
      const ok = Reflect.set(target, prop, value, receiver);
      if (prop === "activeVaultId" || prop === "entities") notifyVault?.();
      return ok;
    },
  });
  return { vault: proxy };
});

vi.mock("#lib/stores/ui/explorer-ui.svelte.js", () => ({
  explorerUIStore: explorerMock,
}));

vi.mock("#lib/stores/ui/layout-ui.svelte.js", () => ({
  layoutUIStore: layoutMock,
}));

vi.mock("#lib/stores/categories.svelte.js", () => ({
  categories: {
    getCategory: (id: string) => ({ id, icon: "user" }),
    list: [
      { id: "note", label: "Note" },
      { id: "character", label: "Character" },
      { id: "location", label: "Location" },
    ],
  },
}));

vi.mock("generator-engine/campaign-generator-service", async () => {
  const actual = await vi.importActual<
    typeof import("generator-engine/campaign-generator-service")
  >("generator-engine/campaign-generator-service");
  const { generateOneShotLocal } =
    await vi.importActual<typeof import("generator-engine")>(
      "generator-engine",
    );

  class FakeCampaignGeneratorService extends actual.CampaignGeneratorService {
    async *generateDraftStream() {
      const out = generateOneShotLocal({ durationHours: 3 });
      yield {
        type: "draft" as const,
        draft: {
          title: out.title,
          entityType: "note",
          summary: out.summary ?? "",
          content: out.content,
          lore: out.lore ?? "",
          labels: out.labels,
          sourceGeneratorId: "one-shot" as const,
          oneShot: out.oneShot,
          oneShotMeta: { aiFallback: true },
          templateApplied: false,
        },
      };
    }
  }
  return { ...actual, CampaignGeneratorService: FakeCampaignGeneratorService };
});

import CampaignGeneratorModal from "./CampaignGeneratorModal.svelte";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

const store = modalUIStore as typeof modalUIStore & {
  _workflow: {
    open: boolean;
    launchMode: "workspace" | "contextual";
    sourceEntityId: string | null;
    generatorId: string | null;
  };
};

describe("CampaignGeneratorModal one-shot materialisation integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    soloMock.isActive = false;
    pageMock.url = new URL("http://localhost/");
    store._workflow.open = true;
    store._workflow.launchMode = "workspace";
    store._workflow.sourceEntityId = null;
    store._workflow.generatorId = "one-shot";
    vaultMock.activeVaultId = "vault-1";
    vaultMock.entities = {};
    vaultMock.selectedEntityId = null;
    explorerMock.labelFilters = new Set();
    layoutMock.mainViewMode = "visualization";
    layoutMock.leftSidebarOpen = false;
    layoutMock.activeSidebarTool = "none";
  });

  it("completes generate -> preview -> save -> completion summary -> Open root and Filter by label", async () => {
    render(CampaignGeneratorModal);

    await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByTestId("one-shot-review-panel");
    await screen.findByTestId("one-shot-preview-summary");

    const saveBtn = screen.getByRole("button", {
      name: /^Save$/i,
    }) as HTMLButtonElement;
    await waitFor(() => expect(saveBtn.disabled).toBe(false));
    await fireEvent.click(saveBtn);

    const completion = await screen.findByTestId("one-shot-save-completion");
    const adventureLabel = screen
      .getByTestId("one-shot-completion-label")
      .textContent!.trim();
    expect(adventureLabel).toMatch(/^adventure:/);
    expect(completion.textContent).toContain("New entries");

    const entities = Object.values(vaultMock.entities);
    const root = entities.find(
      (e) => e.type === "note" && e.kind === "adventure",
    );
    expect(root).toBeTruthy();
    expect(root!.labels).toEqual(
      expect.arrayContaining(["one-shot", adventureLabel]),
    );
    expect(
      entities.some(
        (e) => e.kind === "gm-briefing" && e.visibility === "hidden",
      ),
    ).toBe(true);
    expect(
      entities.some((e) => e.kind === "ending" && e.visibility === "hidden"),
    ).toBe(true);
    expect(entities.some((e) => e.kind === "scene")).toBe(true);

    // Pre-arm both toggle traps: label already sole active + explorer selected while sidebar closed
    explorerMock.labelFilters = new Set([adventureLabel]);
    layoutMock.leftSidebarOpen = false;
    layoutMock.activeSidebarTool = "explorer";

    await fireEvent.click(
      screen.getByRole("button", { name: /Filter by adventure label/i }),
    );
    expect(explorerMock.labelFilters.has(adventureLabel)).toBe(true);
    expect(layoutMock.leftSidebarOpen).toBe(true);
    expect(layoutMock.activeSidebarTool).toBe("explorer");
    expect(modalUIStore.closeGeneratorWorkflow).toHaveBeenCalledOnce();
  });

  it("opens adventure root from completion summary", async () => {
    render(CampaignGeneratorModal);

    await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByTestId("one-shot-preview-summary");

    const saveBtn = screen.getByRole("button", {
      name: /^Save$/i,
    }) as HTMLButtonElement;
    await waitFor(() => expect(saveBtn.disabled).toBe(false));
    await fireEvent.click(saveBtn);

    await screen.findByTestId("one-shot-save-completion");
    const root = Object.values(vaultMock.entities).find(
      (e) => e.type === "note" && e.kind === "adventure",
    )!;

    await fireEvent.click(
      screen.getByRole("button", { name: /Open adventure root/i }),
    );
    expect(vaultMock.selectedEntityId).toBe(root.id);
    expect(modalUIStore.closeGeneratorWorkflow).toHaveBeenCalledOnce();
  });

  it("preserves draft, pinned packageId, and user choices on failure so retry creates zero duplicates", async () => {
    vaultMock.entities = {
      "parent-arc": {
        id: "parent-arc",
        title: "Harbour Arc",
        type: "note",
        content: "",
        lore: "",
        labels: [],
        aliases: [],
        status: "active",
        visibility: "visible",
        createdAt: 1,
        updatedAt: 1,
      },
    };
    render(CampaignGeneratorModal);

    await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByTestId("one-shot-preview-summary");

    const parentSelect = screen.getByTestId(
      "one-shot-parent-select",
    ) as HTMLSelectElement;
    await fireEvent.change(parentSelect, { target: { value: "parent-arc" } });

    // Fail the 3rd entity creation to force rollback on first save attempt
    let callCount = 0;
    const origCreate = vaultMock.createEntity.getMockImplementation()!;
    vaultMock.createEntity.mockImplementation(async (type, title, data) => {
      callCount += 1;
      if (callCount === 3) {
        throw new Error("Transient OPFS write failure");
      }
      return origCreate(type, title, data);
    });

    const saveBtn = screen.getByRole("button", {
      name: /^Save$/i,
    }) as HTMLButtonElement;
    await waitFor(() => expect(saveBtn.disabled).toBe(false));
    await fireEvent.click(saveBtn);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Transient OPFS write failure");
    // Draft & user parent choice remain intact, and rollback cleaned partial entities
    expect(Object.keys(vaultMock.entities)).toEqual(["parent-arc"]);
    expect(
      (screen.getByTestId("one-shot-parent-select") as HTMLSelectElement).value,
    ).toBe("parent-arc");

    // Retry succeeds cleanly with zero duplicates and respects parent-arc
    vaultMock.createEntity.mockImplementation(origCreate);
    await fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    await screen.findByTestId("one-shot-save-completion");

    const createdRoots = Object.values(vaultMock.entities).filter(
      (e) => e.type === "note" && e.kind === "adventure",
    );
    expect(createdRoots).toHaveLength(1);
    expect(createdRoots[0]!.parent).toBe("parent-arc");
  });

  it("displays spoiler-safe role=alert message on IncompleteMaterialisationRollbackError", async () => {
    const { campaignGeneratorSaver } =
      await import("./campaign-generator-save.js");
    const saveSpy = vi
      .spyOn(campaignGeneratorSaver, "save")
      .mockRejectedValueOnce(
        new IncompleteMaterialisationRollbackError({
          message: "Rollback incomplete for SECRET_NPC_NAME",
          expectedVaultId: "vault-1",
          remainingCreatedIds: ["c-1", "c-2"],
          unrevertedLabelEntityIds: ["r-1"],
        }),
      );
    soloMock.isActive = true;
    try {
      render(CampaignGeneratorModal);
      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByTestId("one-shot-preview-summary");
      const saveBtn = screen.getByRole("button", {
        name: /^Save$/i,
      }) as HTMLButtonElement;
      await waitFor(() => expect(saveBtn.disabled).toBe(false));
      await fireEvent.click(saveBtn);

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("2 created entries");
      expect(alert.textContent).toContain("1 reused-entry label update");
      expect(alert.textContent).not.toContain("SECRET_NPC_NAME");
    } finally {
      saveSpy.mockRestore();
    }
  });

  it("defers oneShotExistingSummaries and oneShotParentCandidates until one-shot review stage", async () => {
    const gatewayMod =
      await import("#lib/services/adventure/adventure-graph-materialiser-gateway.js");
    const saveMod =
      await import("#lib/services/generators/one-shot-materialise-save.js");
    const summariesSpy = vi.spyOn(gatewayMod, "toExistingEntitySummaries");
    const parentsSpy = vi.spyOn(saveMod, "buildOneShotParentCandidates");
    try {
      vaultMock.entities = {
        "arc-1": {
          id: "arc-1",
          title: "Harbour Arc",
          type: "note",
          content: "",
          lore: "",
          labels: [],
          aliases: [],
          status: "active",
          visibility: "visible",
          createdAt: 1,
          updatedAt: 1,
        },
      };

      render(CampaignGeneratorModal);
      expect(summariesSpy).not.toHaveBeenCalled();
      expect(parentsSpy).not.toHaveBeenCalled();

      await fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      await screen.findByTestId("one-shot-preview-summary");

      expect(summariesSpy).toHaveBeenCalled();
      expect(parentsSpy).toHaveBeenCalled();

      // Leaving review (Cancel -> configure) or closing stops computing summaries
      summariesSpy.mockClear();
      parentsSpy.mockClear();
      await fireEvent.click(screen.getByRole("button", { name: /^Cancel$/i }));
      await screen.findByRole("button", { name: "Generate" });
      expect(summariesSpy).not.toHaveBeenCalled();
      expect(parentsSpy).not.toHaveBeenCalled();
    } finally {
      summariesSpy.mockRestore();
      parentsSpy.mockRestore();
    }
  });
});
