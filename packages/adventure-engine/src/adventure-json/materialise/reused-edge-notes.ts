import type { ReusedEdgeNote } from "./edge-emitter";
import { buildNodeKey, normalizeEntityLabels } from "./labels-and-ids";
import { planConnectionEdges } from "./plan-edges";
import type { NodePlanningResult } from "./plan-nodes";
import type {
  AdventureMaterialisationPlan,
  AdventureMaterialisationResult,
  ExistingEntitySummary,
  MaterialisationDocument,
  MaterialisationWarning,
  PlannedEntityNode,
  ReusedEntityPlan,
} from "./types";

interface ReusedEdgeNoteContext {
  nodes: PlannedEntityNode[];
  notes: readonly ReusedEdgeNote[];
  doc: MaterialisationDocument;
  packageHash: string;
  adventureLabel: string;
  reusedByNodeKey: Map<string, ReusedEntityPlan>;
}

const REUSED_RELATIONSHIPS_SOURCE_ID = "reused-relationships";

const toBlock = (notes: readonly ReusedEdgeNote[]) =>
  `### Reused Entity Relationships\n${notes.map((n) => `- ${n.text}`).join("\n")}`;

function buildRelationshipsNote(
  ctx: ReusedEdgeNoteContext,
  notes: readonly ReusedEdgeNote[],
): PlannedEntityNode {
  const { doc, packageHash, adventureLabel, reusedByNodeKey } = ctx;
  const rootNodeKey = buildNodeKey("root", "root");
  const reusedRoot = reusedByNodeKey.get(rootNodeKey);
  return {
    nodeKey: buildNodeKey("gm-briefing", REUSED_RELATIONSHIPS_SOURCE_ID),
    sourceId: REUSED_RELATIONSHIPS_SOURCE_ID,
    role: "gm-briefing",
    type: "note",
    kind: "gm-briefing",
    title: `${doc.title} — Reused Entity Relationships`,
    parentNodeKey: rootNodeKey,
    ...(reusedRoot ? { parentEntityId: reusedRoot.entityId } : {}),
    content: "",
    lore: toBlock(notes),
    labels: normalizeEntityLabels([adventureLabel, "hidden"]),
    aliases: [],
    visibility: "hidden",
    adventureSource: {
      packageId: doc.packageId,
      packageVersion: doc.packageVersion,
      packageHash,
      actorIds: [],
      encounterIds: [],
      sourceTitle: doc.source.title,
      ...(doc.source.authors?.length
        ? { sourceAuthors: [...doc.source.authors] }
        : {}),
      ...(doc.source.license ? { sourceLicense: doc.source.license } : {}),
      sourceId: REUSED_RELATIONSHIPS_SOURCE_ID,
      sourceFormat: doc.sourceFormat,
      sourceRole: "gm-briefing",
      adventureLabel,
    },
  };
}

function applyReusedEdgeNotes(ctx: ReusedEdgeNoteContext): void {
  const { nodes, notes } = ctx;
  if (notes.length === 0) return;
  const targetNode =
    nodes.find((n) => n.role === "gm-briefing") ??
    nodes.find((n) => n.role === "root");
  if (targetNode) {
    targetNode.lore = [targetNode.lore, toBlock(notes)]
      .filter(Boolean)
      .join("\n\n");
    return;
  }
  // Saving again must not add a note for links an earlier save already noted.
  const unseen = notes.filter((n) => !n.seenBefore);
  if (unseen.length > 0) nodes.push(buildRelationshipsNote(ctx, unseen));
}

function assemblePlan(
  doc: MaterialisationDocument,
  packageHash: string,
  adventureLabel: string,
  snapshotMode: "embedded" | "external-ref",
  nodeResult: NodePlanningResult,
  edges: AdventureMaterialisationPlan["edges"],
  warnings: MaterialisationWarning[],
): AdventureMaterialisationPlan {
  const { nodes, reusedEntities, matchDecisions, ambiguities } = nodeResult;
  return {
    packageId: doc.packageId,
    packageVersion: doc.packageVersion,
    packageHash,
    sourceFormat: doc.sourceFormat,
    sourceTitle: doc.source.title,
    adventureLabel,
    rootNodeKey: "root:root",
    snapshotMode,
    nodes,
    edges,
    reusedEntities,
    matchDecisions,
    ambiguities,
    warnings,
    summary: {
      createdCount: nodes.length,
      reusedCount: reusedEntities.length,
      edgeCount: edges.length,
      ambiguityCount: ambiguities.length,
      warningCount: warnings.length,
      hiddenCount: nodes.filter((n) => n.visibility === "hidden").length,
    },
  };
}

export function planEdgesAndNotes(
  doc: MaterialisationDocument,
  packageHash: string,
  adventureLabel: string,
  snapshotMode: "embedded" | "external-ref",
  nodeResult: NodePlanningResult,
  baseWarnings: MaterialisationWarning[],
  existingById: ReadonlyMap<string, ExistingEntitySummary>,
): AdventureMaterialisationResult {
  const { nodes, reusedByNodeKey, hiddenByNodeKey } = nodeResult;
  const hasRole = (role: string, key: string) =>
    nodes.some((n) => n.role === role) || reusedByNodeKey.has(key);
  const edgeRes = planConnectionEdges({
    doc,
    hasBriefing: hasRole("gm-briefing", "gm-briefing:gm-briefing"),
    hasEndings: hasRole("ending", "ending:endings"),
    reusedByNodeKey,
    hiddenByNodeKey,
    existingById,
  });
  if (!edgeRes.ok)
    return { ok: false, errors: edgeRes.errors, warnings: baseWarnings };
  applyReusedEdgeNotes({
    nodes,
    notes: edgeRes.result.reusedEdgeNotes,
    doc,
    packageHash,
    adventureLabel,
    reusedByNodeKey,
  });
  return {
    ok: true,
    plan: assemblePlan(
      doc,
      packageHash,
      adventureLabel,
      snapshotMode,
      nodeResult,
      edgeRes.result.edges,
      [...baseWarnings, ...edgeRes.result.warnings],
    ),
  };
}
