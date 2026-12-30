import type { CifManifest, CifValidationError } from "./package";

/**
 * Fields a producer may use to mark a record as private. CIF 1.0 has none of
 * them, and dropping one would bring a secret in as visible, so a 1.0 package
 * that carries any is refused (#6679).
 */
const PRIVATE_FIELDS = ["gmOnlyLore", "visibility", "hidden"] as const;
const MAX_NAMED_RECORDS = 3;

type RawRecord = Record<string, unknown>;

function describeRecords(names: string[]): string {
  const named = names.slice(0, MAX_NAMED_RECORDS).join(", ");
  const rest = names.length - MAX_NAMED_RECORDS;
  return rest > 0 ? `${named} and ${rest} more` : named;
}

/**
 * One error per private field, naming the records but never their private
 * text. `raw` is the parsed JSON behind `manifest`, because schema parsing
 * has already removed the fields this looks for.
 */
export function findPrivateFieldErrors(
  raw: unknown,
  manifest: CifManifest,
): CifValidationError[] {
  const { entities, relationships } = raw as {
    entities: RawRecord[];
    relationships: RawRecord[];
  };
  const records = [
    ...manifest.entities.map(({ key }, i) => ({
      raw: entities[i],
      name: `"${key}"`,
      key,
    })),
    ...manifest.relationships.map(({ key, from, to }, i) => ({
      raw: relationships[i],
      name: `"${from} → ${to}"`,
      key: key ?? from,
    })),
  ];

  return PRIVATE_FIELDS.flatMap((field) => {
    const found = records.filter((record) => Object.hasOwn(record.raw, field));
    if (found.length === 0) return [];
    return [
      {
        code: "private-field-not-supported",
        message: `CIF ${manifest.version} can't carry "${field}", but this package uses it on ${describeRecords(found.map(({ name }) => name))}. Nothing was imported, because those records would have come in without that privacy setting. CIF 1.1 can, with "gmOnlyLore" and "visibility": change the version and those fields, or leave out anything players must not see.`,
        recordKey: found[0].key,
      },
    ];
  });
}
