import { describe, expect, it, vi } from "vitest";
import { DEFAULT_CALENDAR } from "chronology-engine";
import { resolveWorldEntryOpening } from "./adventure-world-entry-sources";
import { AdventureRetrievalDiagnostics } from "./adventure-retrieval-diagnostics";
import {
  contextEntity,
  contextRecord,
  contextReference,
  contextResolver,
  contextSession,
  contextWorldEntry,
} from "./adventure-context-fixtures";

describe("world-entry source retrieval", () => {
  const worldEntry = contextWorldEntry({
    location: { kind: "canonical", recordId: "city", name: "City" },
  });

  it("uses the current location for dated lookup and records bounded GM relationship lore", async () => {
    const entities = [
      contextEntity("city"),
      contextEntity("port", {
        connections: [{ target: "envoy", type: "home", strength: 1 }],
      }),
      contextEntity("envoy", { type: "character", start_date: { year: 600 } }),
    ];
    const getWorldSnapshot = vi.fn(async () => ({
      entities,
      calendar: DEFAULT_CALENDAR,
    }));
    const getById = vi.fn(async (_vault: string, id: string) =>
      contextRecord(id, {
        title: "Loaded title",
        text: "b".repeat(2_000),
        lore: "GM plan",
        ...(id === "envoy"
          ? {
              connections: Array.from({ length: 15 }, (_, i) => ({
                target: `relation-${i}`,
                type: "knows",
                strength: 1,
              })),
            }
          : {}),
      }),
    );
    const session = contextSession({
      worldEntry: { ...worldEntry, at: { year: 618 } },
      visibleState: {
        ...contextSession().visibleState,
        location: {
          id: "port-location",
          text: "Port",
          source: "canonical",
          sourceRecordId: "port",
        },
      },
    });
    const trace = new AdventureRetrievalDiagnostics("opening");
    const result = await resolveWorldEntryOpening(
      contextResolver({ getWorldSnapshot, getById }),
      session,
      undefined,
      trace,
    );
    expect(getWorldSnapshot).toHaveBeenCalledTimes(1);
    expect(getById.mock.calls.map(([, id]) => id)).toEqual([
      "port",
      "envoy",
      "envoy",
    ]);
    expect(result.map(({ recordId }) => recordId)).toEqual(["envoy"]);
    expect(result[0].displayName).toBe("envoy");
    expect(result[0].content.length).toBeLessThanOrEqual(1_500);
    expect(result[0].content).not.toContain("GM plan");
    expect(result[0].lore).toContain("GM-only undated relationship references");
    expect(result[0].lore).toContain("relation-11");
    expect(result[0].lore).not.toContain("relation-12");
    expect(result[0].lore!.length).toBeLessThanOrEqual(3_000);
    expect(trace.snapshot([], result).candidates).toContainEqual(
      expect.objectContaining({
        recordId: "envoy",
        linkedBy: "location",
        rawContentChars: 2_000,
        rawLoreChars: 7,
      }),
    );
  });

  it("uses the undated preview, skips unavailable bodies and records their disposition", async () => {
    const getWorldSnapshot = vi.fn(async () => ({
      calendar: DEFAULT_CALENDAR,
      entities: [
        contextEntity("city", {
          connections: [{ target: "missing", type: "near", strength: 1 }],
        }),
        contextEntity("missing"),
      ],
    }));
    const getById = vi.fn(async () => null);
    const trace = new AdventureRetrievalDiagnostics("opening");
    const result = await resolveWorldEntryOpening(
      contextResolver({ getWorldSnapshot, getById }),
      contextSession({ worldEntry }),
      undefined,
      trace,
    );
    expect(result).toEqual([]);
    expect(getWorldSnapshot).toHaveBeenCalledTimes(1);
    expect(getById).toHaveBeenCalledExactlyOnceWith("vault-context", "missing");
    expect(trace.snapshot([], []).candidates).toEqual([
      expect.objectContaining({
        recordId: "city",
        disposition: "already-anchored",
      }),
      expect.objectContaining({
        recordId: "missing",
        disposition: "unavailable",
      }),
    ]);
  });

  it("keeps hidden loaded prose out of content even when the preview was visible", async () => {
    const result = await resolveWorldEntryOpening(
      contextResolver({
        getWorldSnapshot: async () => ({
          calendar: DEFAULT_CALENDAR,
          entities: [
            contextEntity("city", {
              connections: [{ target: "spy", type: "near", strength: 1 }],
            }),
            contextEntity("spy"),
          ],
        }),
        getById: async () => contextRecord("spy", { visibility: "hidden" }),
      }),
      contextSession({ worldEntry }),
    );
    expect(result[0].content).toContain(
      "existence and identity are not player knowledge",
    );
    expect(result[0].lore).toContain("spy body");
  });

  it("does no lookup without a world entry, snapshot adapter or remaining budget", async () => {
    const getWorldSnapshot = vi.fn();
    await expect(
      resolveWorldEntryOpening(
        contextResolver({ getWorldSnapshot }),
        contextSession(),
      ),
    ).resolves.toEqual([]);
    await expect(
      resolveWorldEntryOpening(
        contextResolver(),
        contextSession({ worldEntry }),
      ),
    ).resolves.toEqual([]);
    await expect(
      resolveWorldEntryOpening(
        contextResolver({ getWorldSnapshot }),
        contextSession({
          worldEntry,
          sourceRecords: Array.from({ length: 24 }, (_, i) =>
            contextReference(`source-${i}`),
          ),
        }),
      ),
    ).resolves.toEqual([]);
    expect(getWorldSnapshot).not.toHaveBeenCalled();
  });

  it("propagates preview body read errors", async () => {
    await expect(
      resolveWorldEntryOpening(
        contextResolver({
          getWorldSnapshot: async () => ({
            calendar: DEFAULT_CALENDAR,
            entities: [
              contextEntity("city"),
              contextEntity("neighbor", { parent: "city" }),
            ],
          }),
          getById: async () => {
            throw new Error("body-read-failed");
          },
        }),
        contextSession({ worldEntry }),
      ),
    ).rejects.toThrow("body-read-failed");
  });
});
