import { readAdventureArtworkState } from "schema";

/** Preserve entity precedence and fail closed on an unreadable session format. */
export function readSubjectArtworkAssociation(
  artwork: unknown,
  kind: "place" | "person",
  id: string,
  entity: { adventureArtwork?: unknown } | undefined,
): { ok: true; raw: unknown } | { ok: false } {
  if (entity?.adventureArtwork !== undefined)
    return { ok: true, raw: entity.adventureArtwork };
  const state = readAdventureArtworkState(artwork);
  if (state.kind === "opaque") return { ok: false };
  const raw =
    state.kind === "known"
      ? state.value.associations.find(
          (entry) => entry.subject.kind === kind && entry.subject.id === id,
        )?.association
      : undefined;
  return { ok: true, raw };
}
