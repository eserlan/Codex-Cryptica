import { readFileSync } from "node:fs";
import { EntitySchema } from "schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_VAULT_NAME, SampleVault } from "./sample-vault";

// The real file, so that a change to it cannot break the sample unnoticed.
const file = readFileSync("static/vault-samples/fantasy.json", "utf8");
const picture = () =>
  new Response(new Blob(["x"], { type: "image/png" }), {
    headers: { "content-type": "image/png" },
  });

function setup(answer: (url: string) => Response | Promise<Response>) {
  const vault = {
    activeVaultId: "mine" as string | null,
    status: "idle" as "idle" | "error",
    createVault: vi.fn(async (_name: string) => {
      vault.activeVaultId = "sample";
      return "sample";
    }),
    switchVault: vi.fn(async (id: string) => {
      vault.activeVaultId = id;
    }),
    deleteVault: vi.fn(async (_id: string) => {}),
    batchCreateEntities: vi.fn(async (_entities: unknown[]) => {}),
    saveImageToVault: vi.fn(async (_blob: Blob, id: string) => ({
      image: `images/${id}.webp`,
      thumbnail: `images/${id}-t.webp`,
    })),
    updateEntity: vi.fn(async (_id: string, _patch: object) => true),
  };
  const setTheme = vi.fn(async () => {});
  const sample = new SampleVault({
    fetch: async (url) => answer(url),
    vault: vault as never,
    setTheme,
  });
  return { sample, vault, setTheme };
}
const online = (url: string) =>
  url.endsWith("fantasy.json") ? new Response(file) : picture();

describe("SampleVault", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("fills a new vault with valid entries and their images", async () => {
    const { sample, vault } = setup(online);
    await sample.create();
    expect(vault.createVault).toHaveBeenCalledExactlyOnceWith(
      SAMPLE_VAULT_NAME,
    );
    const [entities] = vault.batchCreateEntities.mock.calls[0];
    expect(entities).toHaveLength(7);
    const ids = new Set(entities.map((e) => (e as { id: string }).id));
    for (const entity of entities) {
      const parsed = EntitySchema.parse(entity);
      expect(parsed.labels.length).toBeGreaterThan(0);
      for (const { target } of parsed.connections)
        expect(ids.has(target)).toBe(true);
    }
    expect(vault.updateEntity).toHaveBeenCalledTimes(7);
    expect(vault.updateEntity).toHaveBeenCalledWith("gilded-hand", {
      image: "images/gilded-hand.webp",
      thumbnail: "images/gilded-hand-t.webp",
    });
    expect(vault.deleteVault).not.toHaveBeenCalled();
  });

  it("creates nothing when the sample cannot be loaded", async () => {
    for (const answer of [
      () => new Response(null, { status: 500 }),
      () => Promise.reject(new TypeError("offline")),
    ]) {
      const { sample, vault } = setup(answer);
      await expect(sample.create()).rejects.toThrow();
      expect(vault.createVault).not.toHaveBeenCalled();
    }
  });

  it("works without the images", async () => {
    const { sample, vault } = setup((url) =>
      url.endsWith("fantasy.json")
        ? new Response(file)
        : new Response(null, { status: 404 }),
    );
    await sample.create();
    expect(vault.batchCreateEntities).toHaveBeenCalledOnce();
    expect(vault.updateEntity).not.toHaveBeenCalled();
  });

  it("opens the old vault again and removes only its own when saving fails", async () => {
    const { sample, vault } = setup(online);
    vault.batchCreateEntities.mockImplementation(async () => {
      vault.status = "error";
    });
    await expect(sample.create()).rejects.toThrow("Could not save");
    expect(vault.activeVaultId).toBe("mine");
    expect(vault.deleteVault).toHaveBeenCalledExactlyOnceWith("sample");
  });
});
