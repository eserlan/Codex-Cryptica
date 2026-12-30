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
  /** The link is hidden in the vault before this import runs. */
  storedHidden?: boolean;
  /** An end is neither in the package nor in the vault, so the link can't be added. */
  missingEntry?: boolean;
  /** The vault has this link already, with the same visibility or another one. */
  stored?: "same" | "differs";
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

type ItemsAndLinks = Pick<CCImportSession, "items" | "relationships">;

const refsWhere = (
  { items }: ItemsAndLinks,
  test: (item: PreviewItem) => boolean,
) => new Set(items.filter(test).flatMap(refsOf));

const isUnticked = ({ decision }: PreviewItem) => decision === "ignore";
const isLeftAlone = (item: PreviewItem) =>
  isUnticked(item) ||
  (item.match !== null && (item.matchDecision ?? "skip") === "skip");

/** The link as the vault has it. An unticked entry has no links to compare, nor has a new copy. */
function storedLinks(session: ItemsAndLinks) {
  const notMatched = refsWhere(
    session,
    (item) => isUnticked(item) || item.matchDecision === "create",
  );
  return ({ draft, stored }: PreviewRelationship) =>
    notMatched.has(draft.fromRef) || notMatched.has(draft.toRef)
      ? undefined
      : stored;
}

/** A new link is stored on the entry it starts from, so skipping that entry leaves the link out. */
export function countLeftOutLinks(session: ItemsAndLinks): number {
  const leftOut = refsWhere(session, isLeftAlone);
  const storedLink = storedLinks(session);
  return session.relationships.filter(
    (link) => leftOut.has(link.draft.fromRef) && !storedLink(link),
  ).length;
}

/** Whether importing could add or change at least one link. */
export function hasLinksToImport(session: ItemsAndLinks): boolean {
  const leftOut = refsWhere(session, isLeftAlone);
  const unticked = refsWhere(session, isUnticked);
  const storedLink = storedLinks(session);
  return session.relationships.some(
    (link) =>
      !link.missingEntry &&
      !leftOut.has(link.draft.fromRef) &&
      !unticked.has(link.draft.toRef) &&
      storedLink(link) !== "same",
  );
}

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
