import { expect, test } from "vitest";
import Ajv from "ajv/dist/2020";
import { parseCifFile } from "../../../../../../packages/importer/src/cif/parse";
import { validateCifManifest } from "../../../../../../packages/importer/src/cif/validate";
import schema from "../../../../../../schemas/cif/1.0/manifest.schema.json";
import published from "../../../../static/schemas/cif/1.0/manifest.schema.json";
import { GET, prerender } from "./prompt.txt/+server";

test("the agent prompt ends with a valid import and links resolve", async () => {
  expect(prerender).toBe(true);
  expect(published).toEqual(schema);
  const prompt = await GET().text();
  const json = prompt.slice(prompt.indexOf("{"));
  expect(
    new Ajv({ validateFormats: false, strictRequired: false }).validate(
      schema,
      JSON.parse(json),
    ),
  ).toBe(true);
  const result = await parseCifFile({
    fileName: "world.cif.json",
    size: json.length,
    text: async () => json,
  });
  if (!result.ok) throw Error(JSON.stringify(result.errors));
  expect(validateCifManifest(result.manifest)).toEqual({
    ok: true,
    warnings: [],
  });
  result.manifest.relationships[0].to = "missing";
  expect(validateCifManifest(result.manifest)).toMatchObject({
    ok: false,
    errors: [{ code: "unresolved-endpoint" }],
  });
});
