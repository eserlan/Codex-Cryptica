import { describe, expect, it, vi } from "vitest";
import {
  buildMagicSystemSavePlan,
  generateMagicSystemLocal,
} from "generator-engine/public-magic-system";
import {
  applyMagicSystemChoices,
  saveMagicSystemToVault,
  type MagicSystemVaultGateway,
} from "./magic-system-vault-save";

function makePlan() {
  const out = generateMagicSystemLocal(
    {
      genre: "Classic Fantasy",
      designApproach: "Hard (Explicit Rules & Limits)",
    },
    () => 0,
  );
  return buildMagicSystemSavePlan(out.magicSystem!, {
    existingTitles: new Map([["harbour watch", "src-1"]]),
    source: { entityId: "src-1", entityType: "location" },
  });
}

describe("magic-system-vault-save", () => {
  it("creates the system Note, linked Faction and Resource and connects them", async () => {
    const plan = makePlan();
    let seq = 0;
    const vault: MagicSystemVaultGateway = {
      createEntity: vi.fn(async () => ({ id: `ent-${++seq}` })),
      addConnection: vi.fn(async () => undefined),
      bulkDelete: vi.fn(async () => ({ failedIds: [], cancelledIds: [] })),
    };

    const res = await saveMagicSystemToVault(plan, vault, {
      renames: { system: "Renamed Tally" },
    });

    expect(res).toEqual({
      systemId: "ent-1",
      institutionId: "ent-2",
      resourceId: "ent-3",
    });
    expect(vault.createEntity).toHaveBeenCalledTimes(3);
    expect(vault.createEntity).toHaveBeenNthCalledWith(
      1,
      "note",
      "Renamed Tally",
      expect.objectContaining({ kind: "magic-system", status: "active" }),
    );
    expect(vault.addConnection).toHaveBeenCalledWith(
      "ent-1",
      "ent-2",
      plan.institution.link,
      plan.institution.link,
    );
    expect(vault.addConnection).toHaveBeenCalledWith(
      "ent-1",
      "ent-3",
      plan.resource.link,
      plan.resource.link,
    );
    expect(vault.addConnection).toHaveBeenCalledWith(
      "ent-1",
      "src-1",
      "practised in",
    );
  });

  it("propagates institution renames into the system body and allows unticking linked entities", () => {
    const plan = makePlan();
    const updated = applyMagicSystemChoices(plan, {
      saveInstitution: false,
      saveResource: true,
      renames: { institution: "Wardens of the New Scale" },
    });

    expect(updated.institution.ticked).toBe(false);
    expect(updated.resource.ticked).toBe(true);
    expect(updated.system.content).toContain("Wardens of the New Scale");
    expect(updated.system.content).not.toContain(plan.institution.draft.title);
  });

  it("rolls back all created entities when a subsequent creation fails", async () => {
    const plan = makePlan();
    let calls = 0;
    const vault: MagicSystemVaultGateway = {
      createEntity: vi.fn(async () => {
        calls += 1;
        if (calls === 2) throw new Error("Disk quota full");
        return `id-${calls}`;
      }),
      addConnection: vi.fn(async () => undefined),
      bulkDelete: vi.fn(async () => ({ failedIds: [], cancelledIds: [] })),
    };

    await expect(saveMagicSystemToVault(plan, vault)).rejects.toThrow(
      "Disk quota full",
    );
    expect(vault.bulkDelete).toHaveBeenCalledWith(["id-1"]);
  });

  it("reports incomplete rollback when bulkDelete fails to remove partial entities", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const plan = makePlan();
    let calls = 0;
    const vault: MagicSystemVaultGateway = {
      createEntity: vi.fn(async () => {
        calls += 1;
        if (calls === 2) throw new Error("Write error");
        return `id-${calls}`;
      }),
      addConnection: vi.fn(async () => undefined),
      bulkDelete: vi.fn(async () => ({
        failedIds: ["id-1"],
        cancelledIds: [],
      })),
    };

    await expect(saveMagicSystemToVault(plan, vault)).rejects.toThrow(
      /rollback was incomplete/,
    );
    errorSpy.mockRestore();
  });

  it("aborts immediately before writing when signal is already aborted", async () => {
    const plan = makePlan();
    const controller = new AbortController();
    controller.abort();
    const vault: MagicSystemVaultGateway = {
      createEntity: vi.fn(),
      addConnection: vi.fn(),
      bulkDelete: vi.fn(),
    };

    await expect(
      saveMagicSystemToVault(plan, vault, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(vault.createEntity).not.toHaveBeenCalled();
  });
});
