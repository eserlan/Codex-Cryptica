import { describe, expect, it } from "vitest";
import {
  availableRecordTitles,
  isIndexEntryVisible,
} from "./context-retrieval-records";

describe("retrieval record catalogue", () => {
  it("deduplicates indexed titles and skips aliases, drafts and exclusions", () => {
    const vault: any = {
      entities: {},
      titleAndAliasIndex: [
        { entityId: "a", actualTitle: "Alpha" },
        { entityId: "a", actualTitle: "Alpha" },
        { entityId: "b", actualTitle: "Alias", isAlias: true },
        { entityId: "c", actualTitle: "Draft", status: "draft" },
        { entityId: "d", actualTitle: "Style" },
      ],
    };
    expect(availableRecordTitles(vault, new Set(["Style"]))).toBe("Alpha");
  });

  it("uses real guest visibility ahead of index metadata and checks detached entries", () => {
    const vault: any = {
      isGuest: true,
      defaultVisibility: "visible",
      entities: { hidden: { labels: ["hidden"] } },
      titleAndAliasIndex: [
        { entityId: "hidden", actualTitle: "Hidden", labels: ["visible"] },
        { entityId: "detached", actualTitle: "Detached", labels: ["hidden"] },
        { entityId: "visible", actualTitle: "Visible", labels: ["visible"] },
      ],
    };
    expect(isIndexEntryVisible(vault.titleAndAliasIndex[0], vault)).toBe(false);
    expect(availableRecordTitles(vault, new Set())).toBe("Visible");
  });

  it("prefers allEntities for fallback titles and applies guest visibility", () => {
    const vault: any = {
      isGuest: true,
      defaultVisibility: "hidden",
      entities: { unused: { title: "Unused" } },
      allEntities: [
        { title: "Visible", labels: ["visible"] },
        { title: "Hidden" },
      ],
    };
    expect(availableRecordTitles(vault, new Set())).toBe("Visible");
  });
});
