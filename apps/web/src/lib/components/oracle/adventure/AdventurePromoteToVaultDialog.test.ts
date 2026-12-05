// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import type { AdventureSession } from "@codex/adventure-engine";
import AdventurePromoteToVaultDialog from "./AdventurePromoteToVaultDialog.svelte";
import type {
  VaultPromotionDeps,
  VaultPromotionEntity,
} from "#lib/services/adventure/adventure-vault-promotion.js";

function makeSession(
  overrides: Partial<AdventureSession> = {},
): AdventureSession {
  return {
    schemaVersion: 3,
    id: "adv-1",
    vaultId: "vault-1",
    title: "The Sunken Belfry",
    status: "active",
    revision: 2,
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:15:00.000Z",
    turns: [],
    visibleState: {
      location: { id: "loc-1", text: "Drowned Nave" },
      situation: [],
      threads: [],
    },
    hiddenState: {
      secrets: [],
      unresolvedThreats: [],
      activeClocks: [],
    },
    provisionalFacts: [],
    people: [],
    places: [],
    ...overrides,
  } as AdventureSession;
}

function makeDeps(
  entities: VaultPromotionEntity[] = [],
  overrides: Partial<VaultPromotionDeps> = {},
): VaultPromotionDeps {
  return {
    isCurrent: () => true,
    getEntities: () => entities,
    createEntity: vi.fn(async (_type, title) => `new-${title}`),
    updateEntity: vi.fn(async () => true),
    linkPlaceRecord: vi.fn(async () => {}),
    linkPersonRecord: vi.fn(async () => {}),
    ...overrides,
  };
}

describe("AdventurePromoteToVaultDialog", () => {
  it("cancels without mutating Vault or session", async () => {
    const session = makeSession({
      people: [
        { id: "p-1", name: "Captain Vane", aliases: [], linkedFactIds: [] },
      ],
      storySoFar: {
        text: "We reached the belfry.",
        throughSequence: 1,
        updatedAt: "2026-04-20T00:00:00.000Z",
      },
    });
    const deps = makeDeps();
    const onClose = vi.fn();

    render(AdventurePromoteToVaultDialog, {
      props: {
        open: true,
        session,
        existingEntities: [],
        deps,
        onClose,
      },
    });

    expect(screen.getByText("Captain Vane")).toBeTruthy();
    expect(screen.getByText("The Sunken Belfry — Chronicle")).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(deps.createEntity).not.toHaveBeenCalled();
    expect(deps.updateEntity).not.toHaveBeenCalled();
    expect(deps.linkPersonRecord).not.toHaveBeenCalled();
    expect(deps.linkPlaceRecord).not.toHaveBeenCalled();
  });

  it("lets the user switch a conflicting candidate to Keep Separate and confirms", async () => {
    const existing: VaultPromotionEntity[] = [
      {
        id: "ent-1",
        title: "Drowned Nave",
        type: "location",
        content: "Existing nave.",
        aliases: [],
      },
    ];
    const session = makeSession({
      places: [{ id: "pl-1", name: "Drowned Nave" }],
    });
    const deps = makeDeps(existing);
    const onClose = vi.fn();
    const onCompleted = vi.fn();

    render(AdventurePromoteToVaultDialog, {
      props: {
        open: true,
        session,
        existingEntities: existing,
        deps,
        onClose,
        onCompleted,
      },
    });

    expect(screen.getByText(/Matches “Drowned Nave”/)).toBeTruthy();
    await fireEvent.click(screen.getByRole("radio", { name: "Keep Separate" }));
    await fireEvent.click(screen.getByTestId("promote-confirm-button"));

    await waitFor(() => {
      expect(deps.createEntity).toHaveBeenCalledTimes(1);
    });
    expect(deps.updateEntity).not.toHaveBeenCalled();
    expect(deps.linkPlaceRecord).toHaveBeenCalledWith(
      "Drowned Nave",
      "new-Drowned Nave",
    );
    expect(onCompleted).toHaveBeenCalledWith(
      expect.objectContaining({ created: 1, merged: 0 }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows an accessible empty state when there are no candidates", () => {
    const session = makeSession();
    const deps = makeDeps();

    render(AdventurePromoteToVaultDialog, {
      props: {
        open: true,
        session,
        existingEntities: [],
        deps,
        onClose: vi.fn(),
      },
    });

    expect(screen.getByTestId("promote-empty-state")).toBeTruthy();
    expect(
      screen.getByText("Nothing new to promote from this adventure yet."),
    ).toBeTruthy();
    expect(screen.queryByTestId("promote-confirm-button")).toBeNull();
  });
});
