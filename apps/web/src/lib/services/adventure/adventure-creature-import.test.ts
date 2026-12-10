import { describe, expect, it, vi } from "vitest";
import type { AdventureJsonV1 } from "@codex/adventure-engine";
import { buildCreatureProposals } from "@codex/adventure-engine";
import {
  importCreatures,
  initialCreatureChoices,
  type CreatureImportDeps,
  type ExistingCreature,
} from "./adventure-creature-import.js";

const pkg = {
  id: "lair",
  version: "1.0.0",
  source: { title: "The Lair", license: "CC BY 4.0" },
  actors: [
    {
      id: "a1",
      name: "Gnoll",
      summary: "s",
      visibility: "player-visible",
      epistemicStatus: "source-stated",
    },
    {
      id: "a2",
      name: "Spider",
      summary: "s",
      visibility: "gm-only",
      epistemicStatus: "source-stated",
    },
    {
      id: "a3",
      name: "Wolf",
      summary: "s",
      visibility: "player-visible",
      epistemicStatus: "source-stated",
    },
  ],
  encounters: [
    {
      id: "e1",
      title: "Gate",
      description: "",
      actorIds: ["a1", "a2", "a3"],
      alternativeSolutions: [],
      visibility: "player-visible",
      epistemicStatus: "source-stated",
    },
  ],
} as unknown as AdventureJsonV1;

function setup(
  creatures: ExistingCreature[] = [],
  overrides: Partial<CreatureImportDeps> = {},
) {
  const createEntity = vi.fn(
    async (_t: string, title: string, _data: Record<string, unknown>) =>
      `id-${title}`,
  );
  const saveImage = vi.fn(async () => ({ ok: true as const }));
  const deps: CreatureImportDeps = {
    getVaultId: () => "v1",
    createEntity,
    saveImage,
    ...overrides,
  };
  const choices = initialCreatureChoices(
    pkg,
    buildCreatureProposals(pkg),
    creatures,
  );
  return { deps, choices, createEntity, saveImage };
}

describe("importCreatures", () => {
  it("indexes existing creatures once before matching many proposals", () => {
    const template = buildCreatureProposals(pkg)[0]!;
    const creatures = Array.from({ length: 3_000 }, (_, index) => {
      const creature = { id: `existing-${index}` } as ExistingCreature;
      Object.defineProperty(creature, "title", {
        get: () => {
          titleReads += 1;
          return `Unmatched ${creature.id}`;
        },
      });
      return creature;
    });
    let titleReads = 0;
    const proposals = Array.from({ length: 3_000 }, (_, index) => ({
      ...template,
      key: `proposal-${index}`,
      name: `Missing ${index}`,
      actorIds: [`missing-${index}`],
    }));

    const choices = initialCreatureChoices(pkg, proposals, creatures);

    expect(choices).toHaveLength(3_000);
    expect(choices.every((choice) => !choice.existing)).toBe(true);
    expect(titleReads).toBe(creatures.length);
  });

  it("creates creatures, hiding concealed ones and recording provenance", async () => {
    const { deps, choices, createEntity, saveImage } = setup();
    const result = await importCreatures(pkg, "h".repeat(64), choices, deps);
    expect(result).toMatchObject({ created: 3, reused: 0, failures: [] });
    expect(createEntity).toHaveBeenCalledTimes(3);
    const spider = createEntity.mock.calls[1] as unknown as [
      string,
      string,
      Record<string, unknown>,
    ];
    expect(spider[0]).toBe("creature");
    expect(spider[2]).toMatchObject({
      labels: ["hidden"],
      visibility: "hidden",
      adventureSource: { packageId: "lair", actorIds: ["a2"] },
    });
    const gnoll = createEntity.mock.calls[0]![2] as Record<string, unknown>;
    expect(gnoll).not.toHaveProperty("labels");
    expect(gnoll).not.toHaveProperty("visibility");
    expect(saveImage).not.toHaveBeenCalled();
  });

  it("copies actor metadata and preserves the hidden label on new creatures", async () => {
    const metadataPackage = {
      ...pkg,
      actors: pkg.actors.map((actor, index) =>
        index === 1
          ? { ...actor, aliases: ["The Spider"], labels: ["venomous"] }
          : actor,
      ),
    } as AdventureJsonV1;
    const choices = initialCreatureChoices(
      metadataPackage,
      buildCreatureProposals(metadataPackage),
      [],
    );
    const { deps, createEntity } = setup();
    await importCreatures(metadataPackage, "h".repeat(64), choices, deps);
    expect(createEntity.mock.calls[1]![2]).toMatchObject({
      aliases: ["The Spider"],
      labels: ["venomous", "hidden"],
      visibility: "hidden",
    });
  });

  it("uses the source hidden label as the default and follows a visible choice", async () => {
    const labeledPackage = {
      ...pkg,
      actors: pkg.actors.map((actor, index) =>
        index === 0 ? { ...actor, labels: ["hidden", "beast"] } : actor,
      ),
    } as AdventureJsonV1;
    const choices = initialCreatureChoices(
      labeledPackage,
      buildCreatureProposals(labeledPackage),
      [],
    );
    expect(choices[0]!.hidden).toBe(true);

    choices[0]!.hidden = false;
    const { deps, createEntity } = setup();
    await importCreatures(labeledPackage, "h".repeat(64), choices, deps);

    expect(createEntity.mock.calls[0]![2]).toMatchObject({ labels: ["beast"] });
    expect(createEntity.mock.calls[0]![2]).not.toHaveProperty("visibility");
  });

  it("skips excluded choices without writing", async () => {
    const { deps, choices, createEntity } = setup();
    for (const choice of choices) choice.include = false;
    const result = await importCreatures(pkg, "h", choices, deps);
    expect(result.created).toBe(0);
    expect(createEntity).not.toHaveBeenCalled();
  });

  it("reuses matches by source actor id or title and writes nothing for them", async () => {
    const { deps, choices, createEntity, saveImage } = setup([
      {
        id: "x",
        title: "Other name",
        adventureSource: {
          packageId: "lair",
          packageVersion: "0.9.0",
          packageHash: "old",
          actorIds: ["a1"],
          encounterIds: [],
          sourceTitle: "The Lair",
        },
      },
      { id: "y", title: "  wolf " },
    ]);
    expect(choices[0]!.existing?.id).toBe("x");
    expect(choices[2]!.existing?.id).toBe("y");
    choices[0]!.file = new File(["x"], "a.png", { type: "image/png" });
    const result = await importCreatures(pkg, "h", choices, deps);
    expect(result).toMatchObject({ created: 1, reused: 2 });
    expect(createEntity).toHaveBeenCalledTimes(1);
    expect(createEntity.mock.calls[0]![1]).toBe("Spider");
    expect(saveImage).not.toHaveBeenCalled();
  });

  it("reuses a title match despite repeated internal whitespace", () => {
    const packageWithSpaces = {
      ...pkg,
      actors: [{ ...pkg.actors[0]!, name: "Guard  Wolf" }],
      encounters: [{ ...pkg.encounters[0]!, actorIds: ["a1"] }],
    } as AdventureJsonV1;
    const choices = initialCreatureChoices(
      packageWithSpaces,
      buildCreatureProposals(packageWithSpaces),
      [{ id: "existing-wolf", title: "Guard Wolf" }],
    );
    expect(choices).toHaveLength(1);
    expect(choices[0]!.existing?.id).toBe("existing-wolf");
  });

  it("does not match a same-actor id from another package", () => {
    const { choices } = setup([
      {
        id: "z",
        title: "Unrelated",
        adventureSource: {
          packageId: "other",
          packageVersion: "1",
          packageHash: "h",
          actorIds: ["a1"],
          encounterIds: [],
          sourceTitle: "Other",
        },
      },
    ]);
    expect(choices[0]!.existing).toBeUndefined();
  });

  it("saves a chosen image with the new id and reports a failed save", async () => {
    const file = new File(["x"], "a.png", { type: "image/png" });
    const saveImage = vi.fn().mockRejectedValue(new Error("nope"));
    const { deps, choices, createEntity } = setup([], { saveImage });
    choices[0]!.file = file;
    choices[0]!.artCredit = "J. Artist";
    const result = await importCreatures(pkg, "h", choices, deps);
    expect(saveImage).toHaveBeenCalledWith("id-Gnoll", file, "v1");
    expect(createEntity).toHaveBeenCalledTimes(3);
    expect(result.created).toBe(3);
    expect(result.failures).toEqual(["Gnoll: created without its image."]);
    const data = createEntity.mock.calls[0]![2] as unknown as {
      content: string;
      adventureSource: { artCredit: string };
    };
    expect(data.content).toContain("Art: J. Artist");
    expect(data.adventureSource.artCredit).toBe("J. Artist");
  });

  it("reports a failed image save when saveImage resolves ok: false", async () => {
    const file = new File(["x"], "a.png", { type: "image/png" });
    const saveImage = vi.fn().mockResolvedValue({
      ok: false as const,
      error: "Failed to save image.",
    });
    const { deps, choices } = setup([], { saveImage });
    choices[0]!.file = file;
    const result = await importCreatures(pkg, "h", choices, deps);
    expect(result.created).toBe(3);
    expect(result.failures).toEqual(["Gnoll: created without its image."]);
  });

  it("stops writing when the Vault changes", async () => {
    let vaultId = "v1";
    const createEntity = vi.fn(
      async (_t: string, title: string, _data: Record<string, unknown>) => {
        vaultId = "v2";
        return `id-${title}`;
      },
    );
    const { deps, choices } = setup([], {
      getVaultId: () => vaultId,
      createEntity,
    });
    const result = await importCreatures(pkg, "h", choices, deps);
    expect(createEntity).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      created: 0,
      interrupted: true,
      failures: ["Gnoll: save could not be confirmed after the Vault changed."],
    });
  });

  it("does not count a final entry when its save resolves after the Vault changes", async () => {
    let vaultId = "v1";
    const { deps, choices } = setup([], {
      getVaultId: () => vaultId,
      createEntity: vi.fn(async () => {
        vaultId = "v2";
        return "id-Gnoll";
      }),
    });
    choices.splice(1);

    const result = await importCreatures(pkg, "h", choices, deps);

    expect(result).toMatchObject({
      created: 0,
      interrupted: true,
      failures: ["Gnoll: save could not be confirmed after the Vault changed."],
    });
  });

  it("reports an in-flight image save interrupted when the Vault changes", async () => {
    let vaultId = "v1";
    const saveImage = vi.fn(async () => {
      vaultId = "v2";
      return { ok: false as const, error: "Vault changed" };
    });
    const { deps, choices, createEntity } = setup([], {
      getVaultId: () => vaultId,
      saveImage,
    });
    choices[0]!.file = new File(["x"], "a.png", { type: "image/png" });
    const result = await importCreatures(pkg, "h", choices, deps);
    expect(saveImage).toHaveBeenCalledWith("id-Gnoll", choices[0]!.file, "v1");
    expect(createEntity).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ created: 1, interrupted: true });
  });

  it("routes gm-only fieldVisibility fields into lore without exposing aliases or labels on visible creatures", async () => {
    const fvPackage = {
      ...pkg,
      actors: [
        {
          id: "a-fv",
          name: "Harpy",
          kind: "creature",
          summary: "Winged scavenger.",
          motivation: "Serves the sea hag.",
          aliases: ["Cliff Spy"],
          labels: ["flying"],
          visibility: "player-visible",
          epistemicStatus: "explicit",
          fieldVisibility: {
            motivation: "gm-only",
            aliases: "gm-only",
            labels: "gm-only",
          },
        },
      ],
      encounters: [
        {
          id: "e-fv",
          title: "Cliff Nest",
          description: "Perched above the surf.",
          actorIds: ["a-fv"],
          alternativeSolutions: [],
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
    } as unknown as AdventureJsonV1;

    const proposals = buildCreatureProposals(fvPackage);
    const choices = initialCreatureChoices(fvPackage, proposals, []);
    expect(choices[0]!.hidden).toBe(false);
    const { deps, createEntity } = setup();
    await importCreatures(fvPackage, "h".repeat(64), choices, deps);
    const data = createEntity.mock.calls[0]![2] as Record<string, unknown>;
    expect(data.visibility).toBeUndefined();
    expect(data.aliases).toBeUndefined();
    expect(data.labels).toBeUndefined();
    expect(data.content).not.toContain("Serves the sea hag.");
    expect(data.lore).toContain("Serves the sea hag.");
    expect(data.lore).toContain("Cliff Spy");
    expect(data.lore).toContain("flying");
  });
});
