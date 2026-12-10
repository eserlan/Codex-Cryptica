import { describe, it, expect } from "vitest";
import { getPostImportActions } from "./post-import-actions";

describe("getPostImportActions", () => {
  describe("NPC / Character pilot", () => {
    it("returns connect, create linked, and start adventure when AI is enabled", () => {
      const actions = getPostImportActions({
        sourceGeneratorType: "dnd-npc",
        entityType: "character",
        importedCount: 1,
        aiDisabled: false,
      });

      expect(actions.map((a) => a.kind)).toEqual([
        "open-connections",
        "create-entity",
        "start-adventure",
      ]);
    });

    it("handles BBEG and generic npc generator types", () => {
      const bbegActions = getPostImportActions({
        sourceGeneratorType: "bbeg-generator",
        entityType: "character",
        importedCount: 1,
        aiDisabled: false,
      });
      const npcActions = getPostImportActions({
        sourceGeneratorType: "NPC",
        entityType: "character",
        importedCount: 1,
        aiDisabled: false,
      });

      expect(bbegActions.map((a) => a.kind)).toEqual([
        "open-connections",
        "create-entity",
        "start-adventure",
      ]);
      expect(npcActions.map((a) => a.kind)).toEqual([
        "open-connections",
        "create-entity",
        "start-adventure",
      ]);
    });

    it("degrades gracefully when aiDisabled is true by replacing start-adventure with view-graph", () => {
      const actions = getPostImportActions({
        sourceGeneratorType: "npc",
        entityType: "character",
        importedCount: 1,
        aiDisabled: true,
      });

      expect(actions.map((a) => a.kind)).toEqual([
        "open-connections",
        "create-entity",
        "view-graph",
      ]);
      expect(actions.some((a) => a.kind === "start-adventure")).toBe(false);
    });
  });

  describe("Point Crawl pilot", () => {
    it("returns graph, add location, and open table with batch count in description", () => {
      const actions = getPostImportActions({
        sourceGeneratorType: "point-crawl",
        entityType: "note",
        importedCount: 6,
        aiDisabled: false,
      });

      expect(actions.map((a) => a.kind)).toEqual([
        "view-graph",
        "create-entity",
        "open-table",
      ]);
      expect(actions[0].description).toContain("6 imported entries");
    });

    it("works identically when aiDisabled is true and for single-entry point crawls", () => {
      const actions = getPostImportActions({
        sourceGeneratorType: "point-crawl",
        entityType: "location",
        importedCount: 1,
        aiDisabled: true,
      });

      expect(actions.map((a) => a.kind)).toEqual([
        "view-graph",
        "create-entity",
        "open-table",
      ]);
      expect(actions[0].description).not.toContain("1 imported entries");
    });
  });

  describe("Star System pilot", () => {
    it("returns add planet/station, connect faction, and explore on graph", () => {
      const actions = getPostImportActions({
        sourceGeneratorType: "star-system",
        entityType: "location",
        importedCount: 1,
        aiDisabled: false,
      });

      expect(actions.map((a) => a.kind)).toEqual([
        "create-entity",
        "open-connections",
        "view-graph",
      ]);
      expect(actions[0].label).toContain("planet or station");
    });
  });

  describe("Magic System batch action", () => {
    it("offers explore graph, connect to settlement/NPC, and create practitioner NPC", () => {
      const actions = getPostImportActions({
        sourceGeneratorType: "magic-system",
        entityType: "note",
        importedCount: 3,
        aiDisabled: false,
      });

      expect(actions.map((a) => a.kind)).toEqual([
        "view-graph",
        "open-connections",
        "create-entity",
      ]);
      expect(actions[0].description).toContain("3 linked");
    });
  });

  describe("Unrecognised generator fallback", () => {
    it("returns connect, view graph, and generate related when AI is enabled", () => {
      const actions = getPostImportActions({
        sourceGeneratorType: "obscure-custom-generator",
        entityType: "item",
        importedCount: 1,
        aiDisabled: false,
      });

      expect(actions.map((a) => a.kind)).toEqual([
        "open-connections",
        "view-graph",
        "generate-related",
      ]);
    });

    it("replaces generate-related with create-entity when aiDisabled is true", () => {
      const actions = getPostImportActions({
        sourceGeneratorType: null,
        entityType: "faction",
        importedCount: 1,
        aiDisabled: true,
      });

      expect(actions.map((a) => a.kind)).toEqual([
        "open-connections",
        "view-graph",
        "create-entity",
      ]);
    });
  });
});
