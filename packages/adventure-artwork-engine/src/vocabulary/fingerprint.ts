import type {
  ArtworkVocabularyDocument,
  ArtworkVocabularyDocumentV2,
} from "./schema";

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
}

type Fingerprinted = Pick<
  ArtworkVocabularyDocument,
  "kind" | "schemaVersion" | "entries"
> &
  Partial<
    Pick<
      ArtworkVocabularyDocumentV2,
      "retired" | "assetTags" | "assets" | "catalogue"
    >
  >;

const byIdThenVersion = (
  a: { id: string; version: number },
  b: { id: string; version: number },
) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.version - b.version);

/** The content that names a version. Overrides are sorted by id so edit order cannot change it. */
function fingerprinted(doc: Fingerprinted) {
  const base = {
    kind: doc.kind,
    schemaVersion: doc.schemaVersion,
    entries: doc.entries,
  };
  return doc.schemaVersion === 2
    ? {
        ...base,
        retired: doc.retired ?? [],
        assetTags: [...(doc.assetTags ?? [])].sort(byIdThenVersion),
        // Only when present, so releases without assets keep their fingerprints.
        ...(doc.assets?.length
          ? { assets: [...doc.assets].sort(byIdThenVersion) }
          : {}),
        // Full-catalogue releases (#5924) always fingerprint `catalogue` when defined.
        ...(doc.catalogue !== undefined
          ? { catalogue: [...doc.catalogue].sort(byIdThenVersion) }
          : {}),
      }
    : base;
}

/**
 * SHA-256 of the canonical content. Version 1 hashes the kind, schema version
 * and entries; version 2 also hashes the retired words, the tag overrides and
 * any added assets, so one fingerprint names the words, the tags and the
 * artwork. Object keys are
 * sorted; array order is kept because entry order defines word order. The
 * label and the fingerprint itself are excluded.
 */
export async function computeArtworkVocabularyFingerprint(
  doc: Fingerprinted,
): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(canonical(fingerprinted(doc))),
    ),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
