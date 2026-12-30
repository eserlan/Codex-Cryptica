import { describe, expect, it } from "bun:test";
import { MAX_ENTITY_ALIAS_CHARS } from "./aliases";
import { creationTools, parseCreation } from "./chat-bridge-creation";
import { MAX_ENTITY_LABEL_CHARS } from "./labels";

const baseEntity = { requestId: "req-1", title: "Salt Harbour" };

describe("create_entity optional labels in parseCreation", () => {
  it("omits labels when omitted by the caller", () => {
    const parsed = parseCreation("create_entity", baseEntity);
    expect(parsed).toEqual({
      name: "create_entity",
      requestId: "req-1",
      title: "Salt Harbour",
    });
    expect(Object.hasOwn(parsed!, "labels")).toBe(false);
  });

  it("preserves an empty labels array", () => {
    const parsed = parseCreation("create_entity", {
      ...baseEntity,
      labels: [],
    });
    expect(parsed).toEqual({
      name: "create_entity",
      requestId: "req-1",
      title: "Salt Harbour",
      labels: [],
    });
  });

  it("normalises and deduplicates labels case-insensitively in first-seen order", () => {
    const parsed = parseCreation("create_entity", {
      ...baseEntity,
      labels: [
        "  Publishing ",
        "World-Building",
        "publishing",
        "ACT 1",
        "act 1",
      ],
    });
    expect(parsed).toEqual({
      name: "create_entity",
      requestId: "req-1",
      title: "Salt Harbour",
      labels: ["publishing", "world-building", "act 1"],
    });
  });

  it("accepts up to 64 valid labels of up to MAX_ENTITY_LABEL_CHARS", () => {
    const labels = Array.from(
      { length: 64 },
      (_, i) => `L${i}-${"x".repeat(58)}`,
    );
    expect(labels[0].length).toBeLessThanOrEqual(MAX_ENTITY_LABEL_CHARS);
    const parsed = parseCreation("create_entity", { ...baseEntity, labels });
    expect(parsed?.name).toBe("create_entity");
    if (parsed?.name === "create_entity") {
      expect(parsed.labels).toHaveLength(64);
      expect(parsed.labels?.[0]).toBe(labels[0].toLowerCase());
    }
  });

  it("rejects non-arrays, > 64 items, non-strings, blank entries, control chars, and > 64-char labels", () => {
    const invalidCases: unknown[] = [
      "publishing",
      null,
      undefined,
      123,
      { 0: "publishing" },
      [123],
      [null],
      [undefined],
      [{}],
      [""],
      ["   "],
      ["\t\n"],
      ["valid", ""],
      ["bad\nlabel"],
      ["bad\rlabel"],
      ["bad\0label"],
      ["x".repeat(MAX_ENTITY_LABEL_CHARS + 1)],
      Array.from({ length: 65 }, (_, i) => `label-${i}`),
    ];

    for (const labels of invalidCases) {
      expect(
        parseCreation("create_entity", { ...baseEntity, labels }),
        `expected invalid labels to be rejected: ${JSON.stringify(labels)}`,
      ).toBeNull();
    }
  });

  it("rejects labels on create_relationship", () => {
    expect(
      parseCreation("create_relationship", {
        requestId: "rel-1",
        sourceId: "a",
        targetId: "b",
        relation: "related_to",
        labels: ["publishing"],
      }),
    ).toBeNull();
  });

  it("exposes the labels inputSchema rule on create_entity", () => {
    const tool = creationTools.find((t) => t.name === "create_entity");
    expect(tool?.inputSchema.properties.labels).toMatchObject({
      type: "array",
      maxItems: 64,
      items: {
        type: "string",
        minLength: 1,
        maxLength: MAX_ENTITY_LABEL_CHARS,
      },
    });
  });
});

describe("create_entity optional aliases in parseCreation", () => {
  it("omits aliases when omitted by the caller", () => {
    const parsed = parseCreation("create_entity", baseEntity);
    expect(parsed).toEqual({
      name: "create_entity",
      requestId: "req-1",
      title: "Salt Harbour",
    });
    expect(Object.hasOwn(parsed!, "aliases")).toBe(false);
  });

  it("preserves an empty aliases array", () => {
    const parsed = parseCreation("create_entity", {
      ...baseEntity,
      aliases: [],
    });
    expect(parsed).toEqual({
      name: "create_entity",
      requestId: "req-1",
      title: "Salt Harbour",
      aliases: [],
    });
  });

  it("normalises whitespace/NFC and deduplicates by key preserving first-seen display casing", () => {
    const parsed = parseCreation("create_entity", {
      ...baseEntity,
      aliases: [
        "  Lord  Vane ",
        "The Regent",
        "lord vane",
        "Lorde\u0301",
        "Lordé",
      ],
    });
    expect(parsed).toEqual({
      name: "create_entity",
      requestId: "req-1",
      title: "Salt Harbour",
      aliases: ["Lord Vane", "The Regent", "Lordé"],
    });
  });

  it("accepts up to 16 valid aliases of up to MAX_ENTITY_ALIAS_CHARS", () => {
    const aliases = Array.from(
      { length: 16 },
      (_, i) => `A${i}-${"x".repeat(MAX_ENTITY_ALIAS_CHARS - 4)}`,
    );
    expect(aliases[0].length).toBeLessThanOrEqual(MAX_ENTITY_ALIAS_CHARS);
    const parsed = parseCreation("create_entity", { ...baseEntity, aliases });
    expect(parsed?.name).toBe("create_entity");
    if (parsed?.name === "create_entity") {
      expect(parsed.aliases).toHaveLength(16);
      expect(parsed.aliases?.[0]).toBe(aliases[0]);
    }
  });

  it("rejects non-arrays, > 16 items, non-strings, blank entries, control chars, and > 240-char aliases", () => {
    const invalidCases: unknown[] = [
      "Lord Vane",
      null,
      undefined,
      123,
      { 0: "Lord Vane" },
      [123],
      [null],
      [undefined],
      [{}],
      [""],
      ["   "],
      ["\t\n"],
      ["Lord Vane", ""],
      ["bad\nalias"],
      ["bad\ralias"],
      ["bad\0alias"],
      ["x".repeat(MAX_ENTITY_ALIAS_CHARS + 1)],
      Array.from({ length: 17 }, (_, i) => `alias-${i}`),
    ];

    for (const aliases of invalidCases) {
      expect(
        parseCreation("create_entity", { ...baseEntity, aliases }),
        `expected invalid aliases to be rejected: ${JSON.stringify(aliases)}`,
      ).toBeNull();
    }
  });

  it("rejects aliases on create_relationship", () => {
    expect(
      parseCreation("create_relationship", {
        requestId: "rel-1",
        sourceId: "a",
        targetId: "b",
        relation: "related_to",
        aliases: ["The Bridge"],
      }),
    ).toBeNull();
  });

  it("exposes the aliases inputSchema rule on create_entity", () => {
    const tool = creationTools.find((t) => t.name === "create_entity");
    expect(tool?.inputSchema.properties.aliases).toMatchObject({
      type: "array",
      maxItems: 16,
      items: {
        type: "string",
        minLength: 1,
        maxLength: MAX_ENTITY_ALIAS_CHARS,
      },
    });
  });
});
