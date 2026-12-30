import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCifFile, parseCifPackage } from "./parse";
import { validateCifManifest } from "./validate";
import { normalizeCifPackage } from "./normalize";
import { CIF_VERSIONS, type CifManifest } from "./package";
import { CifWarningCode } from "./report";

const EXAMPLE = readFileSync(
  join(
    import.meta.dirname,
    "../../../../schemas/cif/1.1/examples/valid-gm-only.cif.json",
  ),
  "utf-8",
);

const example = () => JSON.parse(EXAMPLE);
const parse = (manifest: unknown, versions = CIF_VERSIONS as any) => {
  const text = JSON.stringify(manifest);
  return parseCifFile(
    { fileName: "w.cif.json", size: text.length, text: async () => text },
    versions ? { versions } : {},
  );
};
async function parsed(manifest: unknown): Promise<CifManifest> {
  const result = await parse(manifest);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.manifest;
}

describe("CIF 1.1 parsing (#6679)", () => {
  it("is refused unless a caller asks for it", async () => {
    const result = await parse(example(), null);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0].code).toBe("unsupported-version");

    const text = EXAMPLE;
    const pkg = await parseCifPackage({
      fileName: "w.cif.json",
      size: text.length,
      text: async () => text,
    });
    expect(pkg.ok).toBe(false);
  });

  it("accepts the published example when asked", async () => {
    expect((await parsed(example())).version).toBe("1.1");
  });

  it.each<[string, (m: any) => void, string]>([
    [
      "unknown entity visibility",
      (m) => (m.entities[1].visibility = "gm"),
      "odile-marsh",
    ],
    [
      "null entity visibility",
      (m) => (m.entities[1].visibility = null),
      "odile-marsh",
    ],
    [
      "unknown link visibility",
      (m) => (m.relationships[1].visibility = "secret"),
      "relationships.1",
    ],
    [
      "misspelt private field",
      (m) => (m.entities[1].gmOnlyLor = "SECRET-X"),
      "gmOnlyLor",
    ],
    [
      "hidden flag on a link",
      (m) => (m.relationships[1].hidden = true),
      "hidden",
    ],
    [
      "GM text as a plain string",
      (m) => (m.entities[1].gmOnlyLore = "SECRET-X"),
      "gmOnlyLore",
    ],
    [
      "GM text in another format",
      (m) => (m.entities[1].gmOnlyLore.format = "html"),
      "gmOnlyLore",
    ],
    [
      "private field inside content",
      (m) => (m.entities[1].content.gmOnly = "SECRET-X"),
      "gmOnly",
    ],
    [
      "private field on the world",
      (m) => (m.world.gmOnlyLore = "SECRET-X"),
      "gmOnlyLore",
    ],
  ])("refuses %s without repeating the text", async (_name, change, named) => {
    const manifest = example();
    change(manifest);
    const result = await parse(manifest);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const message = result.errors.map((e) => e.message).join(" ");
    expect(message).toContain(named);
    expect(message).not.toContain("SECRET");
  });
});

describe("CIF 1.1 normalization", () => {
  it("keeps the body public and only gmOnlyLore private", async () => {
    const { pkg } = normalizeCifPackage(await parsed(example()));
    const [ferry, odile, tobin, vault] = pkg.entityDrafts;
    expect(ferry.content).toBe(
      "A river crossing with a warm common room.\n\nTravellers wait here for the last boat.",
    );
    expect(ferry.lore).toBeUndefined();
    expect(odile.content).not.toContain("SECRET");
    expect(odile.lore).toContain("SECRET-LORE");
    expect(tobin).not.toHaveProperty("visibility");
    expect(vault.visibility).toBe("hidden");
    expect(pkg.relationshipDrafts.map((r) => r.visibility)).toEqual([
      undefined,
      "hidden",
    ]);
  });

  it("hides both directions of an undirected link", async () => {
    const manifest = example();
    manifest.relationships[1].directed = false;
    const { pkg } = normalizeCifPackage(await parsed(manifest));
    expect(pkg.relationshipDrafts.slice(1).map((r) => r.visibility)).toEqual([
      "hidden",
      "hidden",
    ]);
  });

  it.each([
    [undefined, "hidden"],
    ["visible", "hidden"],
    ["hidden", "visible"],
  ])("hides a link listed twice as %s and %s", async (first, second) => {
    const manifest = example();
    const link = { from: "odile-marsh", to: "tobin-reed", kind: "knows" };
    manifest.relationships = [
      { ...link, visibility: first },
      { ...link, visibility: second },
    ];
    const { pkg } = normalizeCifPackage(await parsed(manifest));
    expect(pkg.relationshipDrafts).toHaveLength(1);
    expect(pkg.relationshipDrafts[0].visibility).toBe("hidden");
  });
});

describe("CIF 1.1 validation warnings", () => {
  const codes = async (manifest: unknown) => {
    const result = validateCifManifest(await parsed(manifest));
    return result.ok ? result.warnings.map((w) => `${w.code}:${w.ref}`) : [];
  };

  it("has nothing to say about the example", async () => {
    expect(await codes(example())).toEqual([]);
  });

  it("points out a visible entry under a hidden parent", async () => {
    const manifest = example();
    delete manifest.entities[4].visibility;
    expect(await codes(manifest)).toEqual([
      `${CifWarningCode.VisibleUnderHidden}:midnight-ambush`,
    ]);
  });

  it("points out a hidden label on a visible entry", async () => {
    const manifest = example();
    manifest.entities[1].labels = ["Hidden"];
    expect(await codes(manifest)).toEqual([
      `${CifWarningCode.HiddenLabelWins}:odile-marsh`,
    ]);
  });

  it.each([
    [undefined, []],
    ["visible", [`${CifWarningCode.HiddenLabelWins}:midnight-ambush`]],
  ])(
    "doesn't call a labelled-hidden child visible (%s)",
    async (visibility, expected) => {
      const manifest = example();
      Object.assign(manifest.entities[4], { visibility, labels: ["hidden"] });
      expect(await codes(manifest)).toEqual(expected);
    },
  );
});
