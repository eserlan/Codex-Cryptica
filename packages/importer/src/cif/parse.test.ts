import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCifFile, DEFAULT_MAX_MANIFEST_BYTES } from "./parse";
import { validMinimalManifest, nonCifJson } from "./fixtures";

function fileOf(
  text: string,
  fileName = "world.cif.json",
): { fileName: string; size: number; text(): Promise<string> } {
  return { fileName, size: text.length, text: async () => text };
}

describe("parseCifFile — basic container parsing (T004)", () => {
  it("never throws on malformed JSON and returns a coded error", async () => {
    const result = await parseCifFile(fileOf("{ not: valid json"));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].code).toBe("malformed-json");
    }
  });

  it("returns a coded error for a non-CIF JSON document", async () => {
    const result = await parseCifFile(fileOf(JSON.stringify(nonCifJson())));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].code).toBe("not-cif");
    }
  });

  it("returns the manifest for valid input", async () => {
    const result = await parseCifFile(
      fileOf(JSON.stringify(validMinimalManifest())),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.format).toBe("codex-world-interchange");
      expect(result.manifest.entities.length).toBe(2);
    }
  });

  it("never throws even on completely non-object JSON", async () => {
    const result = await parseCifFile(fileOf("42"));
    expect(result.ok).toBe(false);
  });
});

describe("parseCifFile — container guards (T012/FR-004/FR-005)", () => {
  it("rejects a file over maxManifestBytes without reading its content", async () => {
    let textCalled = false;
    const input = {
      fileName: "world.cif.json",
      size: DEFAULT_MAX_MANIFEST_BYTES + 1,
      text: async () => {
        textCalled = true;
        return "{}";
      },
    };
    const result = await parseCifFile(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].code).toBe("oversized-manifest");
    }
    expect(textCalled).toBe(false);
  });

  it("rejects a .cif.zip filename with the FR-004 message", async () => {
    const result = await parseCifFile(fileOf("{}", "world.cif.zip"));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].code).toBe("zip-not-supported");
      expect(result.errors[0].message.toLowerCase()).toContain("zip");
    }
  });

  it("rejects content sniffed as a ZIP archive regardless of filename", async () => {
    const zipBytes = String.fromCharCode(0x50, 0x4b, 0x03, 0x04) + "rest";
    const result = await parseCifFile(fileOf(zipBytes, "world.cif.json"));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].code).toBe("zip-not-supported");
    }
  });

  it("returns invalid-structure errors naming the field for a schema-violating manifest", async () => {
    const raw = readFileSync(
      join(
        import.meta.dirname,
        "../../../../schemas/cif/1.0/examples/invalid-missing-entity-title.cif.json",
      ),
      "utf-8",
    );
    const result = await parseCifFile(fileOf(raw));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].code).toBe("invalid-structure");
      expect(result.errors[0].message).toContain("title");
    }
  });

  it("returns unsupported-version when the version field itself fails schema validation", async () => {
    const raw = JSON.stringify({
      ...(validMinimalManifest() as Record<string, unknown>),
      version: 99,
    });
    const result = await parseCifFile(fileOf(raw));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].code).toBe("unsupported-version");
      expect(result.errors[0].message).toContain("99");
      expect(result.errors[0].message).toContain("1.0");
    }
  });

  it("returns unsupported-version naming both the declared and supported version (US2 scenario 2)", async () => {
    const raw = JSON.stringify(
      validMinimalManifest({ version: "2.0" }) as Record<string, unknown>,
    );
    const result = await parseCifFile(fileOf(raw));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].code).toBe("unsupported-version");
      expect(result.errors[0].message).toContain("2.0");
      expect(result.errors[0].message).toContain("1.0");
    }
  });

  it("parses an empty entities array as a friendly empty state, not an error", async () => {
    const result = await parseCifFile(
      fileOf(JSON.stringify(validMinimalManifest({ entities: [] }))),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.entities).toEqual([]);
    }
  });
});

describe("parseCifFile — private fields in CIF 1.0 (#6679)", () => {
  const parse = (manifest: unknown) =>
    parseCifFile(fileOf(JSON.stringify(manifest)));

  it.each([
    ["gmOnlyLore", { format: "markdown", body: "The baron is a lich." }],
    ["visibility", "hidden"],
    ["hidden", true],
  ])(
    "refuses an entity with %s instead of dropping it",
    async (field, value) => {
      const manifest = validMinimalManifest() as any;
      manifest.entities[0][field] = value;
      const result = await parse(manifest);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].code).toBe("private-field-not-supported");
      expect(result.errors[0].recordKey).toBe(manifest.entities[0].key);
      expect(result.errors[0].message).toContain(field);
      expect(result.errors[0].message).not.toContain("lich");
    },
  );

  it("refuses a hidden relationship and names its ends", async () => {
    const manifest = validMinimalManifest() as any;
    const [from, to] = manifest.entities.map((e: any) => e.key);
    manifest.relationships = [
      { from, to, kind: "secret_advisor", visibility: "hidden" },
    ];
    const result = await parse(manifest);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0].code).toBe("private-field-not-supported");
    expect(result.errors[0].message).toContain(`${from} → ${to}`);
  });

  it("groups many records into one short message per field", async () => {
    const manifest = validMinimalManifest() as any;
    const template = manifest.entities[0];
    manifest.relationships = [];
    manifest.entities = Array.from({ length: 50 }, (_, i) => ({
      ...template,
      key: `e${i}`,
      parent: undefined,
      visibility: "hidden",
    }));
    const result = await parse(manifest);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain("47 more");
  });

  it("still ignores other unknown fields and producer extensions", async () => {
    const manifest = validMinimalManifest() as any;
    manifest.entities[0].mood = "gloomy";
    manifest.entities[0].extensions = { "acme.tool": { visibility: "hidden" } };
    expect((await parse(manifest)).ok).toBe(true);
  });

  it("reports an unsupported version before private fields", async () => {
    const manifest = validMinimalManifest({ version: "9.9" } as any) as any;
    manifest.entities[0].visibility = "hidden";
    const result = await parse(manifest);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0].code).toBe("unsupported-version");
  });
});
