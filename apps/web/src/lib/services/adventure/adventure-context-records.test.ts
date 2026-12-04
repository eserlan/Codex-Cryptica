import { describe, expect, it } from "vitest";
import { MAX_GROUNDING_RECORDS } from "@codex/adventure-engine";
import {
  remainingRecords,
  sourceSizeMetadata,
  uniqueSourceExcerpts,
  withoutAnchored,
} from "./adventure-context-records";
import { contextRecord, contextSession } from "./adventure-context-fixtures";

describe("context record selection", () => {
  it("deduplicates excerpts using the last value and the first selection position", () => {
    const first = {
      recordId: "bridge",
      displayName: "Bridge",
      content: "First",
      role: "turn-source" as const,
    };
    const other = { ...first, recordId: "ferry" };
    const last = { ...first, content: "Last" };
    const sources = [first, other, last];
    expect(uniqueSourceExcerpts(sources)).toEqual([last, other]);
    expect(uniqueSourceExcerpts([])).toEqual([]);
    expect(sources).toHaveLength(3);
  });

  it("exposes only text lengths for diagnostics, including records without lore", () => {
    expect(
      sourceSizeMetadata(contextRecord("bridge", { lore: "secret" })),
    ).toEqual({ rawContentChars: 11, rawLoreChars: 6 });
    expect(sourceSizeMetadata(contextRecord("empty", { text: "" }))).toEqual({
      rawContentChars: 0,
      rawLoreChars: 0,
    });
  });

  it("counts canonical roots once and excludes them without reordering records", () => {
    const session = contextSession({
      playerCharacter: { kind: "canonical", recordId: "pc", name: "Mara" },
      sourceRecords: [
        {
          recordId: "pc",
          role: "player-character",
          recordType: "character",
          displayName: "Mara",
          availability: "available",
        },
      ],
    });
    expect(remainingRecords(session)).toBe(MAX_GROUNDING_RECORDS - 1);
    const records = [{ id: "bridge" }, { id: "pc" }, { id: "ferry" }];
    expect(withoutAnchored(session, records)).toEqual([records[0], records[2]]);
    expect(records).toHaveLength(3);
  });

  it("never gives an overfull required selection a negative budget", () => {
    const session = contextSession({
      sourceRecords: Array.from(
        { length: MAX_GROUNDING_RECORDS + 1 },
        (_, i) => ({
          recordId: `required-${i}`,
          role: "anchor" as const,
          recordType: "location",
          displayName: `Place ${i}`,
          availability: "available" as const,
        }),
      ),
    });
    expect(remainingRecords(session)).toBe(0);
    expect(withoutAnchored(session, [{ id: "required-0" }])).toEqual([]);
  });
});
