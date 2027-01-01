import { buildNodeKey, buildVaultConnectionDedupeKey } from "./labels-and-ids";
import {
  MAX_MATERIALISE_EDGES,
  type ExistingEntitySummary,
  type MaterialisationDocument,
  type MaterialisationWarning,
  type PlannedConnectionEdge,
  type ReusedEntityPlan,
  type SourceRole,
} from "./types";

export type TargetRef = {
  nodeKey: string;
  sourceId: string;
  role: SourceRole;
};
export type EdgeType = PlannedConnectionEdge["type"];
export type ReverseSpec = { type: EdgeType; label: string };
export type VisRec = {
  visibility?: "player-visible" | "gm-only";
  fieldVisibility?: Partial<Record<string, "player-visible" | "gm-only">>;
};

/** A link between two reused entries, which is noted instead of written. */
export interface ReusedEdgeNote {
  text: string;
  /** Both ends took part in an earlier save, which already noted this link. */
  seenBefore: boolean;
}

export interface EdgeEmitter {
  isHidden: (key: string) => boolean;
  emit: (
    sKey: string,
    sId: string,
    tKey: string,
    tId: string,
    type: EdgeType,
    label: string,
    hidden: boolean,
    rev?: ReverseSpec,
  ) => void;
  targetLookup: Map<string, TargetRef>;
  reusedByNodeKey: Map<string, ReusedEntityPlan>;
}

function buildTargetLookup(
  doc: MaterialisationDocument,
): Map<string, TargetRef> {
  const map = new Map<string, TargetRef>();
  const addAll = (
    items: ReadonlyArray<{ sourceId: string }>,
    role: SourceRole,
  ) => {
    for (const item of items)
      map.set(item.sourceId, {
        nodeKey: buildNodeKey(role, item.sourceId),
        sourceId: item.sourceId,
        role,
      });
  };
  addAll(doc.locations, "location");
  addAll(doc.actors, "actor");
  addAll(doc.factions, "faction");
  addAll(doc.scenes, "scene");
  addAll(doc.items, "item");
  return map;
}

export function shortClueLabel(clue: { label?: string; text: string }): string {
  const raw = (clue.label || clue.text).trim().replace(/\s+/g, " ");
  return raw.length > 48 ? `${raw.slice(0, 45)}...` : raw;
}

export function createEdgeEmitter(
  doc: MaterialisationDocument,
  reusedByNodeKey: Map<string, ReusedEntityPlan>,
  hiddenByNodeKey: Map<string, boolean>,
  existingById: ReadonlyMap<string, ExistingEntitySummary> = new Map(),
) {
  const edges: PlannedConnectionEdge[] = [];
  const warnings: MaterialisationWarning[] = [];
  const reusedEdgeNotes: ReusedEdgeNote[] = [];
  const seenBySource = new Map<string, Set<string>>();
  const seenNotes = new Set<string>();
  let limitExceeded = false;

  const linkedFrom = new Map<string, Set<string>>();
  const isLinked = (
    from: string,
    to: string,
    type: string,
    label: string,
  ): boolean => {
    let keys = linkedFrom.get(from);
    if (!keys) {
      keys = new Set(
        (existingById.get(from)?.connections ?? []).map((c) =>
          buildVaultConnectionDedupeKey(c.target, c.type, c.label),
        ),
      );
      linkedFrom.set(from, keys);
    }
    return keys.has(buildVaultConnectionDedupeKey(to, type, label));
  };

  const recordReusedEdgeNote = (note: string, seenBefore = false) => {
    if (seenNotes.has(note)) return;
    seenNotes.add(note);
    reusedEdgeNotes.push({ text: note, seenBefore });
    warnings.push({
      code: "REUSED_ENTITY_EDGE_SKIPPED",
      message: `Preserved reused relationship in GM notes: ${note}.`,
    });
  };

  const addDirected = (
    sKey: string,
    tKey: string,
    tId: string,
    type: EdgeType,
    label: string,
    hidden: boolean,
  ) => {
    const tReused = reusedByNodeKey.get(tKey);
    const dedupeKey = buildVaultConnectionDedupeKey(
      tReused ? tReused.entityId : tKey,
      type,
      label,
    );
    let seen = seenBySource.get(sKey);
    if (!seen) {
      seen = new Set<string>();
      seenBySource.set(sKey, seen);
    }
    if (seen.has(dedupeKey)) return;
    if (edges.length >= MAX_MATERIALISE_EDGES) {
      limitExceeded = true;
      return;
    }
    seen.add(dedupeKey);
    edges.push({
      sourceNodeKey: sKey,
      targetNodeKey: tKey,
      ...(tReused ? { targetEntityId: tReused.entityId } : {}),
      targetSourceId: tId,
      type,
      label,
      hidden,
      dedupeKey,
    });
  };

  const emit: EdgeEmitter["emit"] = (
    sKey,
    sId,
    tKey,
    tId,
    type,
    label,
    hidden,
    rev,
  ) => {
    if (sKey === tKey) return;
    const sReused = reusedByNodeKey.get(sKey);
    const tReused = reusedByNodeKey.get(tKey);
    if (!sReused) return addDirected(sKey, tKey, tId, type, label, hidden);
    if (!tReused) {
      if (rev) return addDirected(tKey, sKey, sId, rev.type, rev.label, hidden);
      recordReusedEdgeNote(`${sReused.title} (${type}: ${label}) -> ${tId}`);
      return;
    }
    const s = sReused.entityId;
    const t = tReused.entityId;
    if (
      isLinked(s, t, type, label) ||
      (rev && isLinked(t, s, rev.type, rev.label))
    )
      return;
    recordReusedEdgeNote(
      `${sReused.title} (${type}: ${label}) -> ${tReused.title}`,
      !sReused.needsAdventureLabel && !tReused.needsAdventureLabel,
    );
  };

  return {
    emitter: {
      isHidden: (k: string) => Boolean(hiddenByNodeKey.get(k)),
      emit,
      targetLookup: buildTargetLookup(doc),
      reusedByNodeKey,
    },
    edges,
    warnings,
    reusedEdgeNotes,
    isLimitExceeded: () => limitExceeded,
  };
}
