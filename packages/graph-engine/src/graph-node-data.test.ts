import { describe, expect, it } from "vitest";
import { EntitySchema, type Entity } from "schema";
import { createGraphNodeData } from "./graph-node-data";

describe("graph node data", () => {
  const entity = (fields: Partial<Entity> = {}) =>
    EntitySchema.parse({ id: "hero", title: "Hero", type: "npc", ...fields });

  it("projects labels and display metadata without copying unrelated entity data", () => {
    const source = entity({
      labels: ["PAST", "Important", "Visible"],
      date: { year: 0, month: 2, day: 3 },
      silhouette: "knight",
    });
    const data = createGraphNodeData(source, 7);
    expect(data).toMatchObject({
      id: "hero",
      label: "Hero",
      weight: 7,
      dateLabel: "0-02-03",
      isPast: true,
      isImportant: true,
      isRevealed: true,
      silhouette: "knight",
    });
    expect(data.labels).toBe(source.labels);
    expect(data.entity).toEqual({
      id: source.id,
      title: source.title,
      type: source.type,
      labels: source.labels,
      silhouette: source.silhouette,
    });
    expect(data.entity).not.toHaveProperty("content");
  });

  it("only takes visibility from legacy labels, not past or importance", () => {
    const source = { ...entity(), tags: ["PAST", "IMPORTANT", "REVEALED"] };
    const data = createGraphNodeData(source, 0);
    expect(data.isRevealed).toBe(true);
    expect(data.isPast).toBeUndefined();
    expect(data.isImportant).toBeUndefined();
    expect(createGraphNodeData(entity(), 0).isRevealed).toBeUndefined();
  });

  it("filters placeholder media while retaining real artwork and crop focus", () => {
    const placeholder =
      "https://www.scabard.com/images/cross_categories/event.png";
    const data = createGraphNodeData(
      entity({
        image: placeholder,
        thumbnail: "https://example.com/thumb.webp",
        imageFocus: "top",
      }),
      0,
    );
    expect(data.image).toBeUndefined();
    expect(data.thumbnail).toBe("https://example.com/thumb.webp");
    expect(data.imageFocus).toBe("top");
    const reversed = createGraphNodeData(
      entity({
        image: "https://example.com/portrait.webp",
        thumbnail: placeholder,
      }),
      0,
    );
    expect(reversed.image).toBe("https://example.com/portrait.webp");
    expect(reversed.thumbnail).toBeUndefined();
  });

  it.each([
    [{ year: 12 }, "12"],
    [{ year: 2026, month: 12, day: 5 }, "2026-12-05"],
    [{ year: -20, day: 3 }, "-20"],
    [{ year: 2026, label: "Founding" }, "Founding"],
    [{ label: "No year" }, ""],
  ])("preserves partial date formatting for %j", (date, expected) => {
    const source = { ...entity(), date } as Entity;
    expect(createGraphNodeData(source, 0).dateLabel).toBe(expected);
  });

  it("uses the first present date, even if it cannot be formatted", () => {
    const source = entity({ start_date: { year: 10 }, end_date: { year: 20 } });
    expect(createGraphNodeData(source, 0).dateLabel).toBe("10");
    expect(
      createGraphNodeData({ ...source, date: {} } as Entity, 0).dateLabel,
    ).toBe("");
    expect(
      createGraphNodeData(entity({ end_date: { year: 20 } }), 0).dateLabel,
    ).toBe("20");
    expect(createGraphNodeData(entity(), 0).dateLabel).toBe("");
  });

  it("tolerates missing labels and keeps texture variants stable across metadata edits", () => {
    const incomplete = { id: "hero", type: "npc", title: "" } as Entity;
    const first = createGraphNodeData(incomplete, 0);
    expect(first.label).toBe("hero");
    expect(first.labels).toEqual([]);
    expect(first.textureVariant).toBe(
      createGraphNodeData(entity(), 2).textureVariant,
    );
    expect(first.textureVariant).toBeGreaterThanOrEqual(0);
    expect(first.textureVariant).toBeLessThan(4);
    expect(first.isChatEnabled).toBeUndefined();
  });

  it("marks chat only when guest chat is enabled", () => {
    const source = {
      ...entity(),
      guestChatConfig: { isEnabled: true },
    } as Entity;
    expect(createGraphNodeData(source, 0).isChatEnabled).toBe(true);
    expect(
      createGraphNodeData(
        {
          ...source,
          guestChatConfig: { isEnabled: false },
        } as Entity,
        0,
      ).isChatEnabled,
    ).toBeUndefined();
  });
});
