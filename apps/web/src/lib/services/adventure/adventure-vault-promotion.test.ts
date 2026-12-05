import { describe, expect, it, vi } from "vitest";
import type { AdventureSession } from "@codex/adventure-engine";
import {
  appendAdventurePromotionContent,
  buildVaultPromotionCandidates,
  executeVaultPromotion,
  promotionMarker,
  type VaultPromotionDeps,
  type VaultPromotionEntity,
} from "./adventure-vault-promotion.js";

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

describe("adventure-vault-promotion", () => {
  it("extracts unlinked people, places, player-visible facts, and chronicle while excluding secrets and linked records", () => {
    const session = makeSession({
      people: [
        {
          id: "p-1",
          name: "Captain Vane",
          aliases: ["Vane", "The Bellkeeper"],
          linkedFactIds: ["f-person"],
        },
        {
          id: "p-linked",
          name: "Existing Ally",
          aliases: [],
          linkedFactIds: [],
          sourceRecordId: "vault-ally",
        },
      ],
      places: [
        {
          id: "pl-1",
          name: "Drowned Nave",
          aliases: ["Sunken Nave"],
          relation: "Flooded cathedral hall beneath the harbour.",
        },
        {
          id: "pl-linked",
          name: "Known Tavern",
          sourceRecordId: "vault-tavern",
        },
      ],
      provisionalFacts: [
        {
          id: "f-person",
          kind: "person",
          name: "Captain Vane",
          summary: "Guards the iron diving bell.",
          visibility: "player-visible",
          firstSeenTurnId: "t-1",
        },
        {
          id: "f-place",
          kind: "place",
          name: "Drowned Nave",
          summary: "Echoes with brass chimes at low tide.",
          visibility: "player-visible",
          firstSeenTurnId: "t-1",
        },
        {
          id: "f-item",
          kind: "item",
          name: "Salt-Etched Key",
          summary: "Opens the belfry sluice gate.",
          visibility: "player-visible",
          firstSeenTurnId: "t-2",
        },
        {
          id: "f-secret",
          kind: "clue",
          name: "Hidden Cult",
          summary: "GM-only secret.",
          visibility: "gm-only",
          firstSeenTurnId: "t-2",
        },
        {
          id: "f-dismissed",
          kind: "clue",
          name: "Old Lead",
          summary: "Dismissed by player.",
          visibility: "player-visible",
          firstSeenTurnId: "t-2",
        },
      ],
      dismissedProvisionalFactIds: ["f-dismissed"],
      storySoFar: {
        text: "We descended into the Drowned Nave and struck a bargain with Captain Vane.",
        throughSequence: 2,
      },
    });

    const candidates = buildVaultPromotionCandidates(session, []);
    expect(candidates.map((c) => `${c.category}:${c.title}`)).toEqual([
      "person:Captain Vane",
      "place:Drowned Nave",
      "fact:Salt-Etched Key",
      "chronicle:The Sunken Belfry — Chronicle",
    ]);

    expect(candidates[0]?.summary).toContain("Guards the iron diving bell.");
    expect(candidates[1]?.summary).toContain("Flooded cathedral hall");
    expect(candidates[1]?.summary).toContain("Echoes with brass chimes");
    expect(candidates[2]?.entityType).toBe("item");
    expect(candidates[3]?.entityType).toBe("note");
  });

  it("detects conflicts against existing Vault entity titles and aliases (case- and whitespace-insensitive)", () => {
    const session = makeSession({
      people: [
        {
          id: "p-1",
          name: "  captain   vane ",
          aliases: ["Bellkeeper"],
          linkedFactIds: [],
        },
      ],
      places: [
        {
          id: "pl-1",
          name: "Harbour Crypt",
          aliases: ["The   Old  Vault"],
        },
      ],
    });

    const existing: VaultPromotionEntity[] = [
      {
        id: "ent-1",
        title: "Captain Vane",
        type: "character",
        content: "Existing bio.",
        aliases: [],
      },
      {
        id: "ent-2",
        title: "Sunken Catacombs",
        type: "location",
        content: "Existing location.",
        aliases: ["the old vault"],
      },
    ];

    const candidates = buildVaultPromotionCandidates(session, existing);
    expect(candidates[0]?.conflict).toEqual({
      entityId: "ent-1",
      title: "Captain Vane",
      type: "character",
      matchedOn: "Captain Vane",
    });
    expect(candidates[1]?.conflict).toEqual({
      entityId: "ent-2",
      title: "Sunken Catacombs",
      type: "location",
      matchedOn: "the old vault",
    });
  });

  it("appends attributed adventure notes idempotently without overwriting existing prose", () => {
    const candidate = {
      sessionId: "adv-1",
      key: "place:pl-1",
      adventureTitle: "The Sunken Belfry",
      summary: "Echoes with brass chimes at low tide.",
    };

    const first = appendAdventurePromotionContent(
      "Original keeper notes.",
      candidate,
    );
    expect(first).toContain("Original keeper notes.");
    expect(first).toContain("## Adventure Notes — The Sunken Belfry");
    expect(first).toContain(promotionMarker("adv-1", "place:pl-1"));
    expect(first).toContain("Echoes with brass chimes at low tide.");

    const second = appendAdventurePromotionContent(first, candidate);
    expect(second).toBe(first);
  });

  it("executes create, merge, and back-linking for selected candidates", async () => {
    const existing: VaultPromotionEntity[] = [
      {
        id: "ent-place",
        title: "Drowned Nave",
        type: "location",
        content: "Existing nave notes.",
        aliases: ["Nave"],
      },
    ];
    const session = makeSession({
      people: [
        {
          id: "p-1",
          name: "Captain Vane",
          aliases: ["Vane"],
          linkedFactIds: [],
        },
      ],
      places: [
        {
          id: "pl-1",
          name: "Drowned Nave",
          aliases: ["Sunken Nave"],
          relation: "Beneath the harbour.",
        },
      ],
      storySoFar: {
        text: "We recovered the brass clapper.",
        throughSequence: 3,
      },
    });

    const candidates = buildVaultPromotionCandidates(session, existing);
    const deps = makeDeps(existing);

    const result = await executeVaultPromotion(
      candidates,
      {
        "person:p-1": { selected: true },
        "place:pl-1": { selected: true, resolution: "merge" },
        "chronicle:adv-1": { selected: true },
      },
      deps,
    );

    expect(result).toEqual({
      created: 2,
      merged: 1,
      skipped: 0,
      failed: [],
      interrupted: false,
    });
    expect(deps.createEntity).toHaveBeenCalledTimes(2);
    expect(deps.updateEntity).toHaveBeenCalledWith(
      "ent-place",
      expect.objectContaining({
        content: expect.stringContaining("Existing nave notes."),
        aliases: ["Nave", "Sunken Nave"],
      }),
    );
    expect(deps.linkPersonRecord).toHaveBeenCalledWith(
      "p-1",
      "new-Captain Vane",
    );
    expect(deps.linkPlaceRecord).toHaveBeenCalledWith(
      "Drowned Nave",
      "ent-place",
    );
  });

  it("supports Keep Separate on a conflicting candidate", async () => {
    const existing: VaultPromotionEntity[] = [
      {
        id: "ent-1",
        title: "Captain Vane",
        type: "character",
        content: "Different Vane.",
        aliases: [],
      },
    ];
    const session = makeSession({
      people: [
        {
          id: "p-1",
          name: "Captain Vane",
          aliases: [],
          linkedFactIds: [],
        },
      ],
    });
    const candidates = buildVaultPromotionCandidates(session, existing);
    const deps = makeDeps(existing);

    const result = await executeVaultPromotion(
      candidates,
      { "person:p-1": { selected: true, resolution: "separate" } },
      deps,
    );

    expect(result.created).toBe(1);
    expect(result.merged).toBe(0);
    expect(deps.updateEntity).not.toHaveBeenCalled();
    expect(deps.createEntity).toHaveBeenCalledTimes(1);
  });

  it("records write failures without linking sourceRecordId and leaves unselected items untouched", async () => {
    const session = makeSession({
      people: [
        {
          id: "p-1",
          name: "Captain Vane",
          aliases: [],
          linkedFactIds: [],
        },
      ],
      places: [{ id: "pl-1", name: "Drowned Nave" }],
    });
    const candidates = buildVaultPromotionCandidates(session, []);
    const deps = makeDeps([], {
      createEntity: vi.fn(async () => {
        throw new Error("OPFS quota exceeded");
      }),
    });

    const result = await executeVaultPromotion(
      candidates,
      {
        "person:p-1": { selected: true },
        "place:pl-1": { selected: false },
      },
      deps,
    );

    expect(result.created).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.failed).toEqual([
      {
        key: "person:p-1",
        title: "Captain Vane",
        reason: "OPFS quota exceeded",
      },
    ]);
    expect(deps.linkPersonRecord).not.toHaveBeenCalled();
    expect(deps.linkPlaceRecord).not.toHaveBeenCalled();
  });

  it("aborts remaining writes cleanly when the active adventure or Vault changes mid-batch", async () => {
    const session = makeSession({
      people: [
        { id: "p-1", name: "Captain Vane", aliases: [], linkedFactIds: [] },
      ],
      places: [{ id: "pl-1", name: "Drowned Nave" }],
    });
    const candidates = buildVaultPromotionCandidates(session, []);
    let current = true;
    const deps = makeDeps([], {
      isCurrent: () => current,
      createEntity: vi.fn(async (_type, title) => {
        current = false;
        return `new-${title}`;
      }),
    });

    const result = await executeVaultPromotion(
      candidates,
      {
        "person:p-1": { selected: true },
        "place:pl-1": { selected: true },
      },
      deps,
    );

    expect(result.interrupted).toBe(true);
    expect(result.created).toBe(1);
    expect(deps.createEntity).toHaveBeenCalledTimes(1);
    expect(deps.linkPersonRecord).not.toHaveBeenCalled();
    expect(deps.linkPlaceRecord).not.toHaveBeenCalled();
  });
});
