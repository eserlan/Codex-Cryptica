import { isRecordFieldGmOnly } from "../reference-contract";
import { buildNodeKey, buildVaultConnectionDedupeKey } from "./labels-and-ids";
import type {
  MaterialisationDocument,
  MaterialisationWarning,
  MaterialisedClue,
  MaterialisedScene,
  PlannedConnectionEdge,
  ReusedEntityPlan,
  SourceRole,
} from "./types";

export interface EdgePlanningInput {
  doc: MaterialisationDocument;
  hasBriefing: boolean;
  hasEndings: boolean;
  reusedByNodeKey: Map<string, ReusedEntityPlan>;
  hiddenByNodeKey: Map<string, boolean>;
}

export interface EdgePlanningResult {
  edges: PlannedConnectionEdge[];
  warnings: MaterialisationWarning[];
  reusedEdgeNotes: string[];
}

type TargetRef = { nodeKey: string; sourceId: string; role: SourceRole };
type EdgeType = PlannedConnectionEdge["type"];
type ReverseSpec = { type: EdgeType; label: string };
type VisRec = {
  visibility?: "player-visible" | "gm-only";
  fieldVisibility?: Partial<Record<string, "player-visible" | "gm-only">>;
};

interface EdgeEmitter {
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

function shortClueLabel(clue: { label?: string; text: string }): string {
  const raw = (clue.label || clue.text).trim().replace(/\s+/g, " ");
  return raw.length > 48 ? `${raw.slice(0, 45)}...` : raw;
}

function createEdgeEmitter(
  doc: MaterialisationDocument,
  reusedByNodeKey: Map<string, ReusedEntityPlan>,
  hiddenByNodeKey: Map<string, boolean>,
) {
  const edges: PlannedConnectionEdge[] = [];
  const warnings: MaterialisationWarning[] = [];
  const reusedEdgeNotes: string[] = [];
  const seenBySource = new Map<string, Set<string>>();
  const seenNotes = new Set<string>();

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
    if (!tReused && rev)
      return addDirected(tKey, sKey, sId, rev.type, rev.label, hidden);
    if (sReused && tReused) {
      const note = `${sReused.title} (${type}: ${label}) -> ${tReused.title}`;
      if (!seenNotes.has(note)) {
        seenNotes.add(note);
        reusedEdgeNotes.push(note);
        warnings.push({
          code: "REUSED_ENTITY_EDGE_SKIPPED",
          message: `Preserved reused relationship in GM notes: ${note}.`,
        });
      }
    }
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
  };
}

function emitRootEdges(
  doc: MaterialisationDocument,
  hasBriefing: boolean,
  hasEndings: boolean,
  em: EdgeEmitter,
): void {
  const rKey = buildNodeKey("root", "root");
  if (doc.scenes.length > 0) {
    const e = doc.scenes[0]!;
    const eKey = buildNodeKey("scene", e.sourceId);
    em.emit(
      rKey,
      "root",
      eKey,
      e.sourceId,
      "related_to",
      "starts with",
      em.isHidden(rKey) || em.isHidden(eKey),
      { type: "part_of", label: "part of adventure" },
    );
  }
  if (hasBriefing) {
    em.emit(
      rKey,
      "root",
      buildNodeKey("gm-briefing", "gm-briefing"),
      "gm-briefing",
      "related_to",
      "gm briefing",
      true,
      { type: "part_of", label: "gm briefing for" },
    );
  }
  if (hasEndings) {
    em.emit(
      rKey,
      "root",
      buildNodeKey("ending", "endings"),
      "endings",
      "related_to",
      "endings",
      true,
      { type: "part_of", label: "endings for" },
    );
  }
  const linkGroup = (
    items: ReadonlyArray<{ sourceId: string }>,
    role: SourceRole,
    label: string,
  ) => {
    for (const item of items) {
      const k = buildNodeKey(role, item.sourceId);
      em.emit(
        rKey,
        "root",
        k,
        item.sourceId,
        "related_to",
        label,
        em.isHidden(rKey) || em.isHidden(k),
      );
    }
  };
  linkGroup(doc.actors, "actor", "features");
  linkGroup(doc.locations, "location", "set in");
  linkGroup(doc.factions, "faction", "involves");
  linkGroup(doc.items, "item", "contains");
}

function emitClueEdges(
  sKey: string,
  sId: string,
  clues: readonly MaterialisedClue[],
  includePlacedScene: boolean,
  em: EdgeEmitter,
): void {
  for (const clue of clues) {
    const label = `holds clue: ${shortClueLabel(clue)}`;
    const refs = [
      clue.leadTargetId,
      clue.placedLocationId,
      clue.placedActorId,
      includePlacedScene ? clue.placedSceneId : undefined,
      clue.alternativeSourceId,
    ];
    for (const refId of refs) {
      if (!refId) continue;
      const target = em.targetLookup.get(refId);
      if (target)
        em.emit(
          sKey,
          sId,
          target.nodeKey,
          target.sourceId,
          "owns",
          label,
          true,
        );
    }
  }
}

function emitSceneActorEdges(
  scene: MaterialisedScene,
  sKey: string,
  em: EdgeEmitter,
): void {
  for (const aId of scene.actorIds) {
    const aKey = buildNodeKey("actor", aId);
    em.emit(
      sKey,
      scene.sourceId,
      aKey,
      aId,
      "related_to",
      "features",
      em.isHidden(sKey) || em.isHidden(aKey),
    );
  }
  for (const enc of scene.encounters) {
    const encHidden =
      enc.visibility === "gm-only" || isRecordFieldGmOnly(enc, "actorIds");
    for (const aId of enc.actorIds) {
      const aKey = buildNodeKey("actor", aId);
      em.emit(
        sKey,
        scene.sourceId,
        aKey,
        aId,
        "related_to",
        "features",
        encHidden || em.isHidden(sKey) || em.isHidden(aKey),
      );
    }
  }
}

function emitSceneEndingEdge(
  scene: MaterialisedScene,
  sKey: string,
  isLast: boolean,
  em: EdgeEmitter,
): void {
  if (scene.kind !== "climax" && scene.branches.length > 0 && !isLast) return;
  em.emit(
    sKey,
    scene.sourceId,
    buildNodeKey("ending", "endings"),
    "endings",
    "related_to",
    "resolves to",
    true,
  );
}

function emitSceneBranchAndSettingEdges(
  scene: MaterialisedScene,
  sKey: string,
  isLast: boolean,
  hasEndings: boolean,
  em: EdgeEmitter,
): void {
  const brHidden = isRecordFieldGmOnly(scene, "branches");
  for (const b of scene.branches) {
    const tKey = buildNodeKey("scene", b.targetSceneId);
    const detail = b.description?.trim() || b.condition?.trim();
    em.emit(
      sKey,
      scene.sourceId,
      tKey,
      b.targetSceneId,
      "related_to",
      detail ? `leads to: ${detail}` : "leads to",
      brHidden || em.isHidden(sKey) || em.isHidden(tKey),
    );
  }
  if (hasEndings) emitSceneEndingEdge(scene, sKey, isLast, em);
  linkFieldIfSet(
    em,
    scene.sourceId,
    "scene",
    scene,
    "locationId",
    scene.locationId,
    "location",
    "located_in",
    "set in",
  );
}

function linkFieldIfSet(
  em: EdgeEmitter,
  sId: string,
  sRole: SourceRole,
  rec: VisRec,
  field: string,
  tId: string | undefined,
  tRole: SourceRole,
  type: EdgeType,
  label: string,
): void {
  if (!tId) return;
  const sKey = buildNodeKey(sRole, sId);
  const tKey = buildNodeKey(tRole, tId);
  em.emit(
    sKey,
    sId,
    tKey,
    tId,
    type,
    label,
    isRecordFieldGmOnly(rec, field) || em.isHidden(sKey) || em.isHidden(tKey),
  );
}

function emitLocationEdges(
  doc: MaterialisationDocument,
  em: EdgeEmitter,
): void {
  for (const loc of doc.locations) {
    const lKey = buildNodeKey("location", loc.sourceId);
    if (
      loc.parentLocationId &&
      em.reusedByNodeKey.has(buildNodeKey("location", loc.parentLocationId))
    ) {
      linkFieldIfSet(
        em,
        loc.sourceId,
        "location",
        loc,
        "parentLocationId",
        loc.parentLocationId,
        "location",
        "located_in",
        "part of",
      );
    }
    const cHidden = isRecordFieldGmOnly(loc, "connections");
    for (const conn of loc.connections) {
      const tKey = buildNodeKey("location", conn.targetLocationId);
      em.emit(
        lKey,
        loc.sourceId,
        tKey,
        conn.targetLocationId,
        "related_to",
        conn.description?.trim() || "connects to",
        cHidden || em.isHidden(lKey) || em.isHidden(tKey),
      );
    }
  }
}

export function planConnectionEdges(
  input: EdgePlanningInput,
): EdgePlanningResult {
  const { doc, hasBriefing, hasEndings, reusedByNodeKey, hiddenByNodeKey } =
    input;
  const { emitter, edges, warnings, reusedEdgeNotes } = createEdgeEmitter(
    doc,
    reusedByNodeKey,
    hiddenByNodeKey,
  );
  emitRootEdges(doc, hasBriefing, hasEndings, emitter);
  doc.scenes.forEach((sc, i) => {
    const sKey = buildNodeKey("scene", sc.sourceId);
    emitSceneBranchAndSettingEdges(
      sc,
      sKey,
      i === doc.scenes.length - 1,
      hasEndings,
      emitter,
    );
    emitSceneActorEdges(sc, sKey, emitter);
    emitClueEdges(sKey, sc.sourceId, sc.clues, false, emitter);
  });
  if (hasBriefing)
    emitClueEdges(
      buildNodeKey("gm-briefing", "gm-briefing"),
      "gm-briefing",
      doc.gmBriefing.unattachedClues,
      true,
      emitter,
    );
  emitLocationEdges(doc, emitter);
  for (const a of doc.actors) {
    linkFieldIfSet(
      emitter,
      a.sourceId,
      "actor",
      a,
      "factionId",
      a.factionId,
      "faction",
      "part_of",
      "member of",
    );
    linkFieldIfSet(
      emitter,
      a.sourceId,
      "actor",
      a,
      "locationId",
      a.locationId,
      "location",
      "located_in",
      "located at",
    );
  }
  for (const item of doc.items) {
    linkFieldIfSet(
      emitter,
      item.sourceId,
      "item",
      item,
      "locationId",
      item.locationId,
      "location",
      "located_in",
      "located at",
    );
    linkFieldIfSet(
      emitter,
      item.sourceId,
      "item",
      item,
      "actorId",
      item.actorId,
      "actor",
      "related_to",
      "held by",
    );
  }
  return { edges, warnings, reusedEdgeNotes };
}
