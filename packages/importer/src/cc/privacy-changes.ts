import type { EntityDraft, ImportWarning, RelationshipDraft } from "./package";
import type { Connection, ExistingEntityFields, VaultWriter } from "./ports";
import {
  refsOf,
  type CCImportSession,
  type PreviewItem,
  type PreviewRelationship,
} from "./session";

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
    // Player View ignores a stored label with spaces around it.
    !existing?.labels?.some((l) => l === l.trim() && isRevealingLabel(l))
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

/** This label keeps an entry from players, whatever else it says. */
export const isHidingLabel = (label: string) =>
  label.trim().toLowerCase() === "hidden";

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

function summarizeStoredLink(
  storedHidden: boolean,
  draftVisibility: RelationshipDraft["visibility"],
): Pick<PreviewRelationship, "stored" | "reveals" | "storedHidden"> {
  const current = storedHidden ? "hidden" : "visible";
  const base = storedHidden ? { storedHidden: true } : {};
  if ((draftVisibility ?? current) === current) {
    return { stored: "same", ...base };
  }
  return {
    stored: "differs",
    ...base,
    ...(storedHidden ? { reveals: true } : {}),
  };
}

/** How the draft compares with the link the vault already has, if it has one. */
async function compareWithStored(
  writer: VaultWriter,
  draft: RelationshipDraft,
  sourceId: string | undefined,
  target: string | undefined,
): Promise<Pick<PreviewRelationship, "stored" | "reveals" | "storedHidden">> {
  if (!sourceId || !target || !writer.findConnection) return {};
  const existing = await writer.findConnection(sourceId, {
    target,
    type: draft.type,
    label: draft.label,
    hidden: draft.visibility === "hidden",
  });
  return existing
    ? summarizeStoredLink(Boolean(existing.hidden), draft.visibility)
    : {};
}

/** Links checked before giving the page a moment to respond. */
const PREVIEW_BATCH = 2000;
const pause = () => new Promise<void>((done) => setTimeout(done));

/** Marks what importing each link would do, as far as can be known before the review. */
export async function previewLinks(
  writer: VaultWriter,
  drafts: RelationshipDraft[],
  items: PreviewItem[],
  signal?: AbortSignal,
): Promise<PreviewRelationship[]> {
  const itemsByRef = new Map(
    items.flatMap((item) => refsOf(item).map((ref) => [ref, item] as const)),
  );
  const vaultRefIds = new Map<string, string | undefined>();
  // A link may also name an entry that is only in the vault.
  const lookUp = async (ref: string) => {
    const item = itemsByRef.get(ref);
    if (item) {
      return { id: item.match?.entityId, missing: false };
    }
    if (!vaultRefIds.has(ref)) {
      vaultRefIds.set(ref, (await writer.findBySourceRef(ref))?.id);
    }
    const id = vaultRefIds.get(ref);
    return { id, missing: !id };
  };

  const links: PreviewRelationship[] = [];
  for (const [index, draft] of drafts.entries()) {
    if (index > 0 && index % PREVIEW_BATCH === 0) await pause();
    throwIfAborted(signal);
    const from = await lookUp(draft.fromRef);
    const to = await lookUp(draft.toRef);
    links.push({
      draft,
      status: "unresolved",
      ...(await compareWithStored(writer, draft, from.id, to.id)),
      ...(from.missing || to.missing ? { missingEntry: true } : {}),
    });
  }
  return links;
}

/**
 * True when adding the link would show players one that the vault had hidden
 * and nobody confirmed showing: it was removed while the review was open, or
 * it would go on a new copy of the entry.
 */
export async function wouldAddUnconfirmed(
  writer: VaultWriter,
  session: CCImportSession,
  index: number,
  sourceId: string,
  link: Connection,
): Promise<boolean> {
  const { reveals } = session.relationships[index];
  if (!reveals || session.confirmedReveals?.has(index)) return false;
  return !(await writer.findConnection?.(sourceId, link));
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error("Import aborted");
}

/**
 * Brings an existing link in line with the package. Hiding needs no
 * confirmation; revealing does. Looks the link up again, because it may have
 * changed while the review was open.
 */
export async function syncLinkVisibility(
  writer: VaultWriter,
  sourceId: string,
  link: Connection,
  visibility: RelationshipDraft["visibility"],
  revealConfirmed: boolean,
  signal?: AbortSignal,
): Promise<"unchanged" | "updated" | "withheld"> {
  if (!visibility) return "unchanged";
  const hidden = visibility === "hidden";
  const existing = await writer.findConnection?.(sourceId, link);
  if (existing && Boolean(existing.hidden) === hidden) return "unchanged";
  if (!hidden && !revealConfirmed) return "withheld";
  if (!writer.setConnectionHidden) {
    throw new Error("This vault can't change whether a link is hidden");
  }
  throwIfAborted(signal);
  await writer.setConnectionHidden(sourceId, existing ?? link, hidden);
  return "updated";
}
