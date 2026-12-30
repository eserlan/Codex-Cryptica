import type { EntityDraft, ImportWarning, RelationshipDraft } from "./package";
import type { Connection, ExistingEntityFields, VaultWriter } from "./ports";

/** An effect on GM-only data that choosing "update" doesn't agree to. */
export type PrivacyChange = "reveal" | "replace-gm-notes" | "clear-gm-notes";

/** These labels show an entry to players when the vault hides by default. */
const isRevealingLabel = (label: string) =>
  ["revealed", "visible"].includes(label.trim().toLowerCase());

function wouldReveal(
  draft: Pick<EntityDraft, "labels" | "visibility">,
  existing: ExistingEntityFields | undefined,
): boolean {
  const maybeHidden = !existing || existing.visibility === "hidden";
  if (draft.visibility === "visible" && maybeHidden) return true;
  return (
    draft.labels.some(isRevealingLabel) &&
    !existing?.labels?.some(isRevealingLabel)
  );
}

/**
 * What updating `existing` from `draft` would do to GM-only data. When the
 * current entity can't be read, everything the draft could affect counts.
 */
export function findPrivacyChanges(
  draft: Pick<EntityDraft, "labels" | "lore" | "visibility">,
  existing: ExistingEntityFields | undefined,
): PrivacyChange[] {
  const changes: PrivacyChange[] = [];
  if (wouldReveal(draft, existing)) changes.push("reveal");

  const hasNotes = !existing || Boolean(existing.lore?.trim());
  if (hasNotes && draft.lore !== undefined && draft.lore !== existing?.lore) {
    changes.push(draft.lore.trim() ? "replace-gm-notes" : "clear-gm-notes");
  }
  return changes;
}

export const withoutRevealingLabels = (labels: string[]) =>
  labels.filter((label) => !isRevealingLabel(label));

const WITHHELD_MESSAGES: Record<PrivacyChange, string> = {
  reveal: "would have become visible to players, so it was left as it was",
  "replace-gm-notes": "would have had its GM Notes replaced, so they were kept",
  "clear-gm-notes": "would have had its GM Notes cleared, so they were kept",
};

export function privacyChangeWithheldWarning(
  title: string,
  change: PrivacyChange,
  ref: string,
): ImportWarning {
  return {
    code: "privacy-change-withheld",
    message: `"${title}" ${WITHHELD_MESSAGES[change]}. The change wasn't confirmed in the review.`,
    ref,
  };
}

const isSameLink = (a: Connection, b: Connection) =>
  a.target === b.target &&
  a.type === b.type &&
  (a.label ?? "") === (b.label ?? "");

/** True when the vault holds this link hidden and the draft would show it. */
export function revealsLink(
  draft: RelationshipDraft,
  target: string | undefined,
  source: ExistingEntityFields | undefined,
): boolean {
  if (draft.visibility !== "visible" || !target) return false;
  const link = { target, type: draft.type, label: draft.label };
  return Boolean(
    source?.connections?.some((c) => c.hidden && isSameLink(c, link)),
  );
}

/**
 * Brings an existing link in line with the package. Hiding needs no
 * confirmation; revealing does. Reads the vault again, because the link may
 * have changed while the review was open.
 */
export async function syncLinkVisibility(
  writer: VaultWriter,
  sourceId: string,
  link: Connection,
  visibility: RelationshipDraft["visibility"],
  revealConfirmed: boolean,
): Promise<"unchanged" | "updated" | "withheld"> {
  if (!visibility) return "unchanged";
  const hidden = visibility === "hidden";
  const source = await writer.getEntityFields?.(sourceId);
  const matches = source?.connections?.filter((c) => isSameLink(c, link));
  if (matches?.every((c) => Boolean(c.hidden) === hidden)) return "unchanged";
  if (!hidden && !revealConfirmed) return "withheld";
  if (!writer.setConnectionHidden) {
    throw new Error("This vault can't change whether a link is hidden");
  }
  await writer.setConnectionHidden(sourceId, link, hidden);
  return "updated";
}
