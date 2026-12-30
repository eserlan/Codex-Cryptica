import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, test } from "vitest";
import Ajv from "ajv/dist/2020";
import { normalizeCifPackage } from "../../../../../../packages/importer/src/cif/normalize";
import { parseCifFile } from "../../../../../../packages/importer/src/cif/parse";
import { validateCifManifest } from "../../../../../../packages/importer/src/cif/validate";
import { GET, prerender } from "./prompt.txt/+server";

const REPO = resolve(import.meta.dirname, "../../../../../..");
const source = (path: string) =>
  readFileSync(resolve(REPO, "schemas/cif", path), "utf8");
const published = (path: string) =>
  readFileSync(resolve(REPO, "apps/web/static/schemas/cif", path), "utf8");

const matchesSchema = (json: string) =>
  new Ajv({ validateFormats: false, strictRequired: false }).validate(
    JSON.parse(published("1.1/manifest.schema.json")),
    JSON.parse(json),
  );

async function read(json: string) {
  const result = await parseCifFile({
    fileName: "world.cif.json",
    size: json.length,
    text: async () => json,
  });
  if (!result.ok) throw Error(JSON.stringify(result.errors));
  return result.manifest;
}

const promptText = () => GET().text();
const promptExample = async () => {
  const prompt = await promptText();
  return prompt.slice(prompt.indexOf("{"));
};

test.each([
  "1.0/manifest.schema.json",
  "1.1/manifest.schema.json",
  "1.1/examples/companion.cif.json",
])("the website serves the same %s as the repository", (path) => {
  expect(published(path)).toBe(source(path));
});

describe.each([
  ["prompt example", promptExample],
  [
    "example companion",
    async () => published("1.1/examples/companion.cif.json"),
  ],
])("the %s", (_name, load) => {
  it("is a valid CIF 1.1 file with nothing to warn about", async () => {
    const json = await load();
    expect(matchesSchema(json)).toBe(true);
    const manifest = await read(json);
    expect(manifest.version).toBe("1.1");
    expect(validateCifManifest(manifest)).toEqual({ ok: true, warnings: [] });
  });

  it("shows GM text, a hidden entry and a hidden link", async () => {
    const { pkg } = normalizeCifPackage(await read(await load()));
    const secrets = pkg.entityDrafts.flatMap((d) => (d.lore ? [d.lore] : []));
    expect(secrets.length).toBeGreaterThan(0);
    for (const draft of pkg.entityDrafts) {
      for (const secret of secrets) expect(draft.content).not.toBe(secret);
    }
    const hidden = pkg.entityDrafts.filter((d) => d.visibility === "hidden");
    expect(hidden.length).toBeGreaterThan(0);
    const publicText = pkg.entityDrafts
      .filter((d) => d.visibility !== "hidden")
      .map((d) => `${d.title} ${d.content}`)
      .join(" ");
    for (const { title } of hidden) expect(publicText).not.toContain(title);
    expect(pkg.relationshipDrafts.map((r) => r.visibility)).toContain("hidden");
  });

  it("is refused when a link points nowhere or the version is 1.0", async () => {
    const manifest = await read(await load());
    manifest.relationships[0].to = "missing";
    expect(validateCifManifest(manifest)).toMatchObject({
      ok: false,
      errors: [{ code: "unresolved-endpoint" }],
    });
    const older = { ...JSON.parse(await load()), version: "1.0" };
    await expect(read(JSON.stringify(older))).rejects.toThrow(
      "private-field-not-supported",
    );
  });
});

test("the agent prompt is prerendered and names the current schema", async () => {
  expect(prerender).toBe(true);
  const prompt = await promptText();
  expect(prompt).toContain("/schemas/cif/1.1/manifest.schema.json");
  expect(prompt).not.toContain("1.0");
});
