import { isRecordFieldGmOnly } from "../reference-contract";
import {
  createEdgeEmitter,
  shortClueLabel,
  type EdgeEmitter,
  type EdgeType,
  type ReusedEdgeNote,
  type ReverseSpec,
  type VisRec,
} from "./edge-emitter";
import { buildNodeKey } from "./labels-and-ids";
import {
  MAX_MATERIALISE_EDGES,
  type ExistingEntitySummary,
  type MaterialisationDocument,
  type MaterialisationError,
  type MaterialisationWarning,
  type MaterialisedClue,
  type MaterialisedScene,
  type PlannedConnectionEdge,
  type ReusedEntityPlan,
  type SourceRole,
} from "./types";

export interface EdgePlanningInput {
  doc: MaterialisationDocument;
  hasBriefing: boolean;
  hasEndings: boolean;
  reusedByNodeKey: Map<string, ReusedEntityPlan>;
  hiddenByNodeKey: Map<string, boolean>;
  existingById?: ReadonlyMap<string, ExistingEntitySummary>;
}

export interface EdgePlanningResult {
  edges: PlannedConnectionEdge[];
  warnings: MaterialisationWarning[];
  reusedEdgeNotes: ReusedEdgeNote[];
}

export type EdgePlanningOutcome =
  | { ok: true; result: EdgePlanningResult }
  | { ok: false; errors: MaterialisationError[] };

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
    rev: ReverseSpec,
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
        rev,
      );
    }
  };
  linkGroup(doc.actors, "actor", "features", {
    type: "part_of",
    label: "appears in",
  });
  linkGroup(doc.locations, "location", "set in", {
    type: "part_of",
    label: "setting of",
  });
  linkGroup(doc.factions, "faction", "involves", {
    type: "part_of",
    label: "involved in",
  });
  linkGroup(doc.items, "item", "contains", {
    type: "part_of",
    label: "appears in",
  });
}

function emitClueEdges(
  sKey: string,
  sId: string,
  clues: readonly MaterialisedClue[],
  includePlacedScene: boolean,
  em: EdgeEmitter,
): void {
  for (const clue of clues) {
    const short = shortClueLabel(clue);
    const label = `holds clue: ${short}`;
    const rev: ReverseSpec = { type: "related_to", label: `clue in: ${short}` };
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
          rev,
        );
    }
  }
}

function emitSceneActorEdges(
  scene: MaterialisedScene,
  sKey: string,
  em: EdgeEmitter,
): void {
  const publicEncActors = new Set<string>();
  const gmOnlyEncActors = new Set<string>();
  const allActorIds = new Set<string>(scene.actorIds);
  for (const enc of scene.encounters) {
    const encHidden =
      enc.visibility === "gm-only" || isRecordFieldGmOnly(enc, "actorIds");
    for (const aId of enc.actorIds) {
      allActorIds.add(aId);
      if (encHidden) gmOnlyEncActors.add(aId);
      else publicEncActors.add(aId);
    }
  }
  for (const aId of allActorIds) {
    const aKey = buildNodeKey("actor", aId);
    const encOnlyHidden = gmOnlyEncActors.has(aId) && !publicEncActors.has(aId);
    em.emit(
      sKey,
      scene.sourceId,
      aKey,
      aId,
      "related_to",
      "features",
      encOnlyHidden || em.isHidden(sKey) || em.isHidden(aKey),
      { type: "related_to", label: "appears in" },
    );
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
    { type: "related_to", label: "resolved from" },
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
      {
        type: "related_to",
        label: detail ? `follows from: ${detail}` : "follows from",
      },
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
    { type: "related_to", label: "setting for" },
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
  rev: ReverseSpec,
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
    rev,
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
        { type: "related_to", label: "contains" },
      );
    }
    const cHidden = isRecordFieldGmOnly(loc, "connections");
    for (const conn of loc.connections) {
      const tKey = buildNodeKey("location", conn.targetLocationId);
      const desc = conn.description?.trim();
      em.emit(
        lKey,
        loc.sourceId,
        tKey,
        conn.targetLocationId,
        "related_to",
        desc || "connects to",
        cHidden || em.isHidden(lKey) || em.isHidden(tKey),
        {
          type: "related_to",
          label: desc ? `connected from: ${desc}` : "connected from",
        },
      );
    }
  }
}

export function planConnectionEdges(
  input: EdgePlanningInput,
): EdgePlanningOutcome {
  const { doc, hasBriefing, hasEndings, reusedByNodeKey, hiddenByNodeKey } =
    input;
  const { emitter, edges, warnings, reusedEdgeNotes, isLimitExceeded } =
    createEdgeEmitter(
      doc,
      reusedByNodeKey,
      hiddenByNodeKey,
      input.existingById,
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
      { type: "related_to", label: "includes member" },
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
      { type: "related_to", label: "houses" },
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
      { type: "related_to", label: "contains item" },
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
      { type: "owns", label: "holds" },
    );
  }
  if (isLimitExceeded()) {
    return {
      ok: false,
      errors: [
        {
          code: "PAYLOAD_TOO_LARGE",
          message: `Emitted graph edges exceed MAX_MATERIALISE_EDGES (${MAX_MATERIALISE_EDGES}).`,
        },
      ],
    };
  }
  return { ok: true, result: { edges, warnings, reusedEdgeNotes } };
}
