import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CALENDAR } from "chronology-engine";
import { resolveTemporalWorld } from "./adventure-temporal-retrieval";
import {
  contextEntity,
  contextRecord,
  contextResolver,
} from "./adventure-context-fixtures";

describe("temporal source hydration", () => {
  const input = {
    vaultId: "vault-context",
    locationId: "city",
    at: { year: 618 },
    maxRecords: 2,
  };

  it("hydrates the bounded selection and rechecks restored visibility", async () => {
    const entities = [
      contextEntity("city", {
        connections: [{ target: "king", type: "ruled-by", strength: 1 }],
      }),
      contextEntity("king", { type: "character", start_date: { year: 600 } }),
      contextEntity("remote"),
    ];
    const getById = vi.fn(async (_vault: string, id: string) =>
      id === "king" ? contextRecord(id, { visibility: "hidden" }) : null,
    );
    const result = await resolveTemporalWorld(
      contextResolver({
        getById,
        getWorldSnapshot: async () => ({
          entities,
          calendar: DEFAULT_CALENDAR,
        }),
      }),
      input,
    );
    expect(getById.mock.calls.map(([, id]) => id)).toEqual(["city", "king"]);
    expect(result.gmOnly.find(({ id }) => id === "king")?.content).toBe(
      "king body",
    );
    expect(result.playerSafe.map(({ id }) => id)).not.toContain("king");
    expect(result.gmOnly.find(({ id }) => id === "city")?.content).toBe(
      "city indexed body",
    );
    expect(entities[1].visibility).toBeUndefined();
  });

  it("leaves newly linked candidates for a later interaction", async () => {
    const resolver = contextResolver({
      getWorldSnapshot: async () => ({
        calendar: DEFAULT_CALENDAR,
        entities: [contextEntity("city"), contextEntity("new-neighbor")],
      }),
      getById: vi.fn(async () =>
        contextRecord("city", {
          connections: [{ target: "new-neighbor", type: "near", strength: 1 }],
        }),
      ),
    });
    const result = await resolveTemporalWorld(resolver, input);
    expect(result.gmOnly.map(({ id }) => id)).toEqual(["city"]);
    expect(result.unresolved.map(({ id }) => id)).not.toContain("new-neighbor");
    expect(result.omitted).toBe(1);
    expect(resolver.getById).toHaveBeenCalledTimes(1);
  });

  it("propagates missing configuration and hydration failures", async () => {
    await expect(
      resolveTemporalWorld(contextResolver(), input),
    ).rejects.toThrow("temporal-world-not-configured");
    await expect(
      resolveTemporalWorld(
        contextResolver({
          getWorldSnapshot: async () => ({
            calendar: DEFAULT_CALENDAR,
            entities: [contextEntity("city")],
          }),
          getById: async () => {
            throw new Error("vault-read-failed");
          },
        }),
        input,
      ),
    ).rejects.toThrow("vault-read-failed");
  });
});
