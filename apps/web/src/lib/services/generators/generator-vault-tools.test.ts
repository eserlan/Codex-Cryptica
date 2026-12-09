import { describe, it, expect, vi } from "vitest";
import type { Entity } from "schema";
import {
  MAX_GENERATOR_TOOL_ROUNDS,
  createVaultToolDepsSnapshot,
  runGeneratorVaultToolLoop,
} from "./generator-vault-tools";

function makeEntity(
  overrides: Partial<Entity> & { id: string; title: string },
): Entity {
  return {
    type: "Character",
    content: "",
    connections: [],
    ...overrides,
  } as Entity;
}

describe("generator-vault-tools", () => {
  describe("createVaultToolDepsSnapshot", () => {
    it("returns null when no vault is active or vault has no entities", () => {
      expect(
        createVaultToolDepsSnapshot({
          activeVaultId: null,
          entities: {},
          allEntities: [],
        }),
      ).toBeNull();

      expect(
        createVaultToolDepsSnapshot({
          activeVaultId: "vault-1",
          entities: {},
          allEntities: [],
        }),
      ).toBeNull();
    });

    it("returns VaultToolDependencies when vault is active with entities", () => {
      const npc = makeEntity({ id: "npc-1", title: "Captain Veyra" });
      const deps = createVaultToolDepsSnapshot({
        activeVaultId: "vault-1",
        entities: { "npc-1": npc },
        allEntities: [npc],
        isGuest: true,
        defaultVisibility: "visible",
      });

      expect(deps).not.toBeNull();
      expect(deps?.vault.activeVaultId).toBe("vault-1");
      expect(deps?.vault.isGuest).toBe(true);
      expect(deps?.vault.entities?.["npc-1"]?.title).toBe("Captain Veyra");
    });

    it("pins getEntity and loadEntityContent to the originating vault snapshot after a vault switch", async () => {
      const vault1Npc = makeEntity({
        id: "shared-id",
        title: "Vault 1 Captain",
      });
      const vault2Npc = makeEntity({
        id: "shared-id",
        title: "Vault 2 Intruder",
        content: "Secret from vault 2",
      });
      const loadEntityContent = vi.fn().mockResolvedValue(undefined);
      const vaultSource = {
        activeVaultId: "vault-1" as string | null,
        entities: { "shared-id": vault1Npc } as Record<string, Entity>,
        allEntities: [vault1Npc],
        loadEntityContent,
      };

      const deps = createVaultToolDepsSnapshot(vaultSource);
      expect(deps).not.toBeNull();

      // Switch to another vault reusing the same entity ID
      vaultSource.activeVaultId = "vault-2";
      vaultSource.entities = { "shared-id": vault2Npc };
      vaultSource.allEntities = [vault2Npc];

      expect(deps?.getEntity?.("shared-id")?.title).toBe("Vault 1 Captain");
      expect(await deps?.loadEntityContent?.("shared-id")).toBeUndefined();
      expect(loadEntityContent).not.toHaveBeenCalled();
    });
  });

  describe("runGeneratorVaultToolLoop", () => {
    it("resolves multi-hop search_vault -> get_entity lookup and returns final JSON", async () => {
      const guild = makeEntity({
        id: "fac-1",
        title: "Iron Lantern Guild",
        type: "Faction",
        content: "Controls the harbour cranes in Port Cinder.",
      });
      const harbour = makeEntity({
        id: "loc-1",
        title: "Port Cinder",
        type: "Location",
        content: "A fog-bound trading port.",
        connections: [{ target: "fac-1", label: "dominated by" }],
      });
      const deps = createVaultToolDepsSnapshot({
        activeVaultId: "vault-1",
        entities: { "fac-1": guild, "loc-1": harbour },
        allEntities: [guild, harbour],
      })!;

      const requests: unknown[] = [];
      const generateContent = vi
        .fn()
        .mockImplementationOnce(async (req: unknown) => {
          requests.push(req);
          return {
            response: {
              text: () => "",
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        functionCall: {
                          name: "search_vault",
                          args: { query: "Port Cinder" },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          };
        })
        .mockImplementationOnce(async (req: unknown) => {
          requests.push(req);
          return {
            response: {
              text: () => "",
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        functionCall: {
                          name: "get_connections",
                          args: { id: "loc-1" },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          };
        })
        .mockImplementationOnce(async (req: unknown) => {
          requests.push(req);
          return {
            response: {
              text: () =>
                '{"title":"Dockmaster Kael","faction":"Iron Lantern Guild"}',
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: '{"title":"Dockmaster Kael","faction":"Iron Lantern Guild"}',
                      },
                    ],
                  },
                },
              ],
            },
          };
        });

      const result = await runGeneratorVaultToolLoop({
        model: { generateContent },
        prompt: "Generate a harbour NPC",
        generationConfig: { responseMimeType: "application/json" },
        vaultToolDeps: deps,
      });

      expect(result).toBe(
        '{"title":"Dockmaster Kael","faction":"Iron Lantern Guild"}',
      );
      expect(generateContent).toHaveBeenCalledTimes(3);
      // First two turns include tools; third turn is final synthesis after 2 rounds so tools are omitted
      expect((requests[0] as { tools?: unknown[] }).tools).toBeDefined();
      expect((requests[1] as { tools?: unknown[] }).tools).toBeDefined();
      expect((requests[2] as { tools?: unknown[] }).tools).toBeUndefined();
    });

    it("enforces MAX_GENERATOR_TOOL_ROUNDS = 2 and omits tools on the final synthesis turn", async () => {
      expect(MAX_GENERATOR_TOOL_ROUNDS).toBe(2);
      const npc = makeEntity({ id: "npc-1", title: "Mira" });
      const deps = createVaultToolDepsSnapshot({
        activeVaultId: "vault-1",
        entities: { "npc-1": npc },
        allEntities: [npc],
      })!;

      const toolPresence: boolean[] = [];
      const generateContent = vi.fn().mockImplementation(async (req: any) => {
        toolPresence.push(Array.isArray(req.tools) && req.tools.length > 0);
        if (toolPresence.length <= 2) {
          return {
            response: {
              text: () => "",
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        functionCall: {
                          name: "search_vault",
                          args: { query: "Mira" },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          };
        }
        return {
          response: {
            text: () => '{"title":"Synthesised"}',
          },
        };
      });

      const result = await runGeneratorVaultToolLoop({
        model: { generateContent },
        prompt: "Generate something",
        generationConfig: {},
        vaultToolDeps: deps,
      });

      expect(result).toBe('{"title":"Synthesised"}');
      expect(toolPresence).toEqual([true, true, false]);
    });

    it("aborts cleanly when AbortSignal is already aborted", async () => {
      const npc = makeEntity({ id: "npc-1", title: "Mira" });
      const deps = createVaultToolDepsSnapshot({
        activeVaultId: "vault-1",
        entities: { "npc-1": npc },
        allEntities: [npc],
      })!;
      const controller = new AbortController();
      controller.abort();

      const generateContent = vi.fn();

      await expect(
        runGeneratorVaultToolLoop({
          model: { generateContent },
          prompt: "Generate something",
          generationConfig: {},
          vaultToolDeps: deps,
          signal: controller.signal,
        }),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(generateContent).not.toHaveBeenCalled();
    });

    it("enforces guest visibility and hides GM-only lore from tool responses", async () => {
      const secretNpc = makeEntity({
        id: "secret-1",
        title: "Shadow Master",
        visibility: "hidden",
        labels: ["hidden"],
        content: "Hidden mastermind",
        lore: "GM secret plot",
      });
      const publicNpc = makeEntity({
        id: "pub-1",
        title: "Innkeeper Bram",
        visibility: "visible",
        content: "Runs the Lantern Inn.",
        lore: "GM ONLY: Bram is a spy.",
      });
      const deps = createVaultToolDepsSnapshot({
        activeVaultId: "vault-1",
        entities: { "secret-1": secretNpc, "pub-1": publicNpc },
        allEntities: [secretNpc, publicNpc],
        isGuest: true,
        defaultVisibility: "visible",
      })!;

      const seenContents: unknown[] = [];
      const generateContent = vi
        .fn()
        .mockImplementationOnce(async () => ({
          response: {
            text: () => "",
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: "get_entity",
                        args: { id: "secret-1" },
                      },
                    },
                    {
                      functionCall: {
                        name: "get_entity",
                        args: { id: "pub-1" },
                      },
                    },
                  ],
                },
              },
            ],
          },
        }))
        .mockImplementationOnce(async (req: any) => {
          seenContents.push(req.contents);
          return {
            response: { text: () => '{"title":"Guest Safe"}' },
          };
        });

      const result = await runGeneratorVaultToolLoop({
        model: { generateContent },
        prompt: "Generate a tavern rumour",
        generationConfig: {},
        vaultToolDeps: deps,
      });

      expect(result).toBe('{"title":"Guest Safe"}');
      const serialized = JSON.stringify(seenContents);
      expect(serialized).not.toContain("Hidden mastermind");
      expect(serialized).not.toContain("GM secret plot");
      expect(serialized).not.toContain("GM ONLY: Bram is a spy.");
      expect(serialized).toContain("Runs the Lantern Inn.");
    });
  });
});
