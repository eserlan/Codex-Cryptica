import type {
  EntityDraft,
  RelationshipDraft,
  AssetDraft,
  ImportWarning,
} from "./package";
import type { ExistingEntityFields } from "./ports";
import type { PrivacyChange } from "./privacy-changes";

export type ItemDecision = "include" | "ignore";
export type MatchDecision = "skip" | "create" | "update";

export interface PreviewItem {
  draft: EntityDraft;
  resolvedType: string;
  typeFallback: boolean;
  sourceRef: string;
  match: { entityId: string } | null;
  decision: ItemDecision;
  matchDecision?: MatchDecision;
  /** Current vault fields for a matched entity, when the writer supports `getEntityFields` — powers the review diff (FR-015). */
  existing?: ExistingEntityFields;
  /** What an update would do to GM-only data. Each needs its own confirmation. */
  privacyChanges?: PrivacyChange[];
  confirmedPrivacyChanges?: PrivacyChange[];
}

export interface PreviewRelationship {
  draft: RelationshipDraft;
  status: "resolved" | "unresolved";
  reason?: string;
  /** The link is hidden in the vault and this package would show it. */
  reveals?: boolean;
}

export interface PreviewAsset {
  draft: AssetDraft;
  eligible: boolean;
  skipReason?: string;
}

export interface CCImportSession {
  id: string;
  sourceSystem: string;
  sourceLabel: string;
  items: PreviewItem[];
  relationships: PreviewRelationship[];
  /**
   * Positions in `relationships` of the hidden links to show. Kept apart so
   * that a tick leaves a list of thousands of links alone.
   */
  confirmedReveals?: ReadonlySet<number>;
  assets: PreviewAsset[];
  warnings: ImportWarning[];
}

/** Every name a package may use for this entry. */
export function refsOf({ sourceRef, draft }: PreviewItem): string[] {
  return [sourceRef, draft.sourceId, draft.sourcePath].filter(
    (ref): ref is string => Boolean(ref),
  );
}

/** A new link is stored on the entry it starts from, so skipping that entry leaves the link out. */
export function countLeftOutLinks(
  session: Pick<CCImportSession, "items" | "relationships">,
): number {
  const leftOut = new Set(
    session.items
      .filter(
        ({ decision, match, matchDecision }) =>
          decision === "ignore" ||
          (match && (matchDecision ?? "skip") === "skip"),
      )
      .flatMap(refsOf),
  );
  return session.relationships.filter(({ draft }) => leftOut.has(draft.fromRef))
    .length;
}

export const hasLinksToImport = (
  session: Pick<CCImportSession, "items" | "relationships">,
): boolean => countLeftOutLinks(session) < session.relationships.length;

export function setItemDecision(
  session: CCImportSession,
  draftRef: string,
  decision: ItemDecision,
): CCImportSession {
  return {
    ...session,
    items: session.items.map((item) =>
      item.draft.sourceId === draftRef || item.draft.sourcePath === draftRef
        ? { ...item, decision }
        : item,
    ),
  };
}

export function setMatchDecision(
  session: CCImportSession,
  draftRef: string,
  matchDecision: MatchDecision,
): CCImportSession {
  return {
    ...session,
    items: session.items.map((item) =>
      item.draft.sourceId === draftRef || item.draft.sourcePath === draftRef
        ? { ...item, matchDecision }
        : item,
    ),
  };
}

/** Confirms, or takes back, one privacy change on a matched entity. */
export function setPrivacyChangeConfirmed(
  session: CCImportSession,
  sourceRef: string,
  change: PrivacyChange,
  confirmed: boolean,
): CCImportSession {
  return {
    ...session,
    items: session.items.map((item) => {
      if (item.sourceRef !== sourceRef) return item;
      const others = (item.confirmedPrivacyChanges ?? []).filter(
        (other) => other !== change,
      );
      return {
        ...item,
        confirmedPrivacyChanges: confirmed ? [...others, change] : others,
      };
    }),
  };
}

/** Confirms, or takes back, showing a link that is hidden in the vault. */
export function setRelationshipRevealConfirmed(
  session: CCImportSession,
  index: number,
  confirmed: boolean,
): CCImportSession {
  const confirmedReveals = new Set(session.confirmedReveals);
  if (confirmed) confirmedReveals.add(index);
  else confirmedReveals.delete(index);
  return { ...session, confirmedReveals };
}

/**
 * Lets the user manually override a detected/fallback type before commit.
 * Clears typeFallback since the type is no longer a guess.
 */
export function setItemType(
  session: CCImportSession,
  draftRef: string,
  resolvedType: string,
): CCImportSession {
  return {
    ...session,
    items: session.items.map((item) =>
      item.draft.sourceId === draftRef || item.draft.sourcePath === draftRef
        ? { ...item, resolvedType, typeFallback: false }
        : item,
    ),
  };
}
