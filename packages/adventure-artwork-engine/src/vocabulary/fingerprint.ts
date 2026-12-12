import type { ArtworkVocabularyDocument } from "./schema";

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

/**
 * SHA-256 of the canonical content: kind, schema version and entries. Object
 * keys are sorted; array order is kept because entry order defines word order.
 * The label and the fingerprint itself are excluded.
 */
export async function computeArtworkVocabularyFingerprint(
  doc: Pick<ArtworkVocabularyDocument, "kind" | "schemaVersion" | "entries">,
): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        canonical({
          kind: doc.kind,
          schemaVersion: doc.schemaVersion,
          entries: doc.entries,
        }),
      ),
    ),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
