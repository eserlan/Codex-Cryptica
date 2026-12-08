import { describe, expect, it } from "vitest";
import { entityContentHash } from "@codex/oracle-engine";
import { buildRetrievalResult } from "./context-retrieval-output";

describe("retrieval result formatting", () => {
  const inputs = (): any => ({
    assembly: { sourceIds: [], entries: [], isEmpty: true, content: () => "" },
    vault: {
      entities: { a: { title: "Alpha" }, style: { title: "Art Style" } },
    },
    candidates: {
      pinned: [],
      primaryEntityId: undefined,
      noRelevantMatch: true,
      diagnostics: { candidates: [{ id: "a", status: "omitted" }] },
    },
    excludeTitles: new Set(),
    internalExclusions: new Set(["Art Style"]),
    styleContext: "",
    activeStyleTitle: undefined,
  });

  it("lists available records without presenting them as evidence or persisting status notes", () => {
    const result = buildRetrievalResult(inputs());
    expect(result.content).toContain("--- Retrieval Status ---");
    expect(result.content).toContain("subjects: Alpha.");
    expect(result.content).not.toContain("Art Style");
    expect(result.entries).toEqual([]);
    expect(result.diagnostics?.candidates).toEqual([
      { id: "a", status: "omitted" },
    ]);
  });

  it("prepends a hashed style entry and suppresses guest diagnostics", () => {
    const options = inputs();
    options.styleContext = "Style\n\n";
    options.activeStyleTitle = "Art Style";
    options.vault.isGuest = true;
    options.vault.defaultVisibility = "visible";
    options.candidates.noRelevantMatch = false;
    const result = buildRetrievalResult(options);
    expect(result.content).toMatch(/^Style\n\n--- Available Records ---/);
    expect(result.entries).toEqual([
      {
        id: "__style__",
        snippet: "Style\n\n",
        hash: entityContentHash("Style\n\n"),
      },
    ]);
    expect(result.activeStyleTitle).toBe("Art Style");
    expect(result).not.toHaveProperty("diagnostics");
  });

  it("retains assembled content and honours caller exclusions when context is empty", () => {
    const options = inputs();
    options.candidates.noRelevantMatch = false;
    options.assembly.isEmpty = false;
    options.assembly.content = () => "Delivered lore";
    expect(buildRetrievalResult(options).content).toBe("Delivered lore");
    options.assembly.isEmpty = true;
    options.assembly.content = () => "";
    options.excludeTitles.add("Alpha");
    expect(buildRetrievalResult(options).content).toBe("");
    expect(options.excludeTitles).toEqual(new Set(["Alpha"]));
  });
});
