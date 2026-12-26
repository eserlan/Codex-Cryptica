/**
 * Player-safe guest projection for Vault Canvases.
 *
 * Ensures Adventure Canvases project through an explicit allowlist and never
 * leak unrevealed Horizon nodes or GM-only Hook/Stakes/Gate descriptions into
 * guest exports.
 */

const ADVENTURE_NODE_TYPES = new Set([
  "situation",
  "location",
  "npc",
  "clue",
  "threat",
  "outcome",
]);

const GM_ONLY_CANVAS_METADATA_KEYS = [
  "adventureScenario",
  "sourceLore",
  "scenarioGraph",
  "lastHorizonExpandedAt",
  "escalationStep",
] as const;

const GM_ONLY_CANVAS_NODE_DATA_KEYS = [
  "expandedFromPlayContext",
  "hiddenTruth",
  "villainMotive",
  "secret",
  "midpointTurn",
  "escalationBeats",
  "climaxSetPiece",
  "horizon",
  "detailState",
  "act",
  "tier",
  "scenarioNodeId",
  "agenda",
  "tactic",
  "wants",
  "leverage",
  "dilemma",
  "hazard",
  "gatedBy",
  "playState",
  "outcomeNote",
] as const;

const PLAYER_SAFE_ADVENTURE_NODE_DATA_KEYS = [
  "title",
  "type",
  "summary",
  "description",
  "role",
  "relation",
  "entityCategory",
  "canLaunchDungeon",
  "width",
  "height",
  "rotation",
  "zIndex",
  "color",
  "cardView",
] as const;

const HORIZON_TITLE_PREFIX = /^\[horizon\s*(?:-|—)\s*act\s*\d+\]/i;
const SUB_BULLET_TITLES = new Set(["hook", "stakes", "gate", "faction"]);

interface AdventureHorizonIndex {
  horizonNodeIds: Set<string>;
  horizonTexts: Set<string>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function normalizeLeakText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\s*(?:—|–|:|\s-\s)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function addHorizonSketchTexts(horizon: unknown, texts: Set<string>): void {
  const rec = asRecord(horizon);
  if (!rec) return;
  for (const key of ["hook", "stakes", "gate", "factionOwner"] as const) {
    const normalized = normalizeLeakText(rec[key]);
    if (normalized.length >= 4) {
      texts.add(normalized);
    }
  }
}

function collectHorizonFromGraphNodes(
  nodes: unknown,
  horizonNodeIds: Set<string>,
  horizonTexts: Set<string>,
): void {
  if (!Array.isArray(nodes)) return;
  for (const entry of nodes) {
    const node = asRecord(entry);
    if (!node) continue;
    if (node.detailState === "horizon" && typeof node.id === "string") {
      horizonNodeIds.add(node.id);
    }
    if (node.detailState === "horizon" || node.horizon !== undefined) {
      addHorizonSketchTexts(node.horizon, horizonTexts);
    }
  }
}

function collectHorizonFromScenarioCards(
  scenario: Record<string, unknown> | null,
  horizonTexts: Set<string>,
): void {
  if (!scenario) return;
  const listKeys = [
    "locations",
    "npcs",
    "threats",
    "discoveries",
    "climaxSetPieces",
  ] as const;
  for (const listKey of listKeys) {
    const list = scenario[listKey];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const rec = asRecord(item);
      if (rec && (rec.detailState === "horizon" || rec.horizon !== undefined)) {
        addHorizonSketchTexts(rec.horizon, horizonTexts);
      }
    }
  }
}

function collectHorizonFromRawCanvasNodes(
  rawNodes: unknown,
  horizonNodeIds: Set<string>,
  horizonTexts: Set<string>,
): void {
  if (!Array.isArray(rawNodes)) return;
  for (const entry of rawNodes) {
    const node = asRecord(entry);
    const data = asRecord(node?.data);
    if (!node || !data) continue;
    if (data.detailState !== "horizon" && data.horizon === undefined) continue;
    addHorizonSketchTexts(data.horizon, horizonTexts);
    if (typeof data.scenarioNodeId === "string") {
      horizonNodeIds.add(data.scenarioNodeId);
    }
    if (typeof node.id === "string") {
      horizonNodeIds.add(node.id);
      horizonNodeIds.add(node.id.replace(/^node-/, ""));
    }
  }
}

function buildAdventureHorizonIndex(canvas: unknown): AdventureHorizonIndex {
  const horizonNodeIds = new Set<string>();
  const horizonTexts = new Set<string>();
  const c = asRecord(canvas);
  const metadata = asRecord(c?.metadata);
  const scenario = asRecord(metadata?.adventureScenario);
  const scenarioGraph = asRecord(metadata?.scenarioGraph);

  collectHorizonFromGraphNodes(
    asRecord(scenario?.graph)?.nodes,
    horizonNodeIds,
    horizonTexts,
  );
  collectHorizonFromGraphNodes(
    scenarioGraph?.nodes,
    horizonNodeIds,
    horizonTexts,
  );
  collectHorizonFromScenarioCards(scenario, horizonTexts);
  collectHorizonFromRawCanvasNodes(c?.nodes, horizonNodeIds, horizonTexts);

  return { horizonNodeIds, horizonTexts };
}

function isAdventureCanvasNode(node: Record<string, unknown>): boolean {
  const data = asRecord(node.data);
  const nodeType = typeof node.type === "string" ? node.type : "";
  const dataType = typeof data?.type === "string" ? data.type : "";
  return (
    ADVENTURE_NODE_TYPES.has(nodeType) || ADVENTURE_NODE_TYPES.has(dataType)
  );
}

function hasHorizonMarkers(data: Record<string, unknown>): boolean {
  if (data.detailState === "horizon" || data.horizon !== undefined) {
    return true;
  }
  const rawTitle = typeof data.title === "string" ? data.title.trim() : "";
  return Boolean(rawTitle) && HORIZON_TITLE_PREFIX.test(rawTitle);
}

function matchesHorizonGraphId(
  node: Record<string, unknown>,
  data: Record<string, unknown>,
  horizonNodeIds: ReadonlySet<string>,
): boolean {
  if (!isAdventureCanvasNode(node) || horizonNodeIds.size === 0) return false;
  const scenarioNodeId =
    typeof data.scenarioNodeId === "string" ? data.scenarioNodeId : "";
  const nodeId = typeof node.id === "string" ? node.id : "";
  const strippedId = nodeId.replace(/^node-/, "");
  return [scenarioNodeId, nodeId, strippedId].some(
    (id) => id && horizonNodeIds.has(id),
  );
}

function candidateMatchesSecretText(
  candidate: string,
  isSubBullet: boolean,
  horizonTexts: ReadonlySet<string>,
): boolean {
  if (horizonTexts.has(candidate)) return true;
  for (const secretText of horizonTexts) {
    if (secretText.length < 6) continue;
    if (candidate.includes(secretText)) return true;
    if (isSubBullet && candidate === secretText) return true;
  }
  return false;
}

function matchesHorizonCanaryText(
  data: Record<string, unknown>,
  horizonTexts: ReadonlySet<string>,
): boolean {
  if (horizonTexts.size === 0) return false;
  const candidateTexts = [
    normalizeLeakText(data.description),
    normalizeLeakText(data.summary),
  ].filter(Boolean);
  const rawTitle = typeof data.title === "string" ? data.title.trim() : "";
  const isSubBullet = SUB_BULLET_TITLES.has(
    rawTitle.replace(/:$/, "").toLowerCase(),
  );
  return candidateTexts.some((candidate) =>
    candidateMatchesSecretText(candidate, isSubBullet, horizonTexts),
  );
}

function isUnrevealedHorizonNode(
  node: Record<string, unknown>,
  index: AdventureHorizonIndex,
): boolean {
  const data = asRecord(node.data);
  if (!data) return false;
  return (
    hasHorizonMarkers(data) ||
    matchesHorizonGraphId(node, data, index.horizonNodeIds) ||
    matchesHorizonCanaryText(data, index.horizonTexts)
  );
}

function projectPlayerSafeAdventureData(
  data: Record<string, unknown>,
  includedEntityIds: ReadonlySet<string>,
): Record<string, unknown> {
  const projected: Record<string, unknown> = {};
  for (const key of PLAYER_SAFE_ADVENTURE_NODE_DATA_KEYS) {
    if (data[key] !== undefined) {
      projected[key] = data[key];
    }
  }
  if (
    typeof data.entityId === "string" &&
    includedEntityIds.has(data.entityId)
  ) {
    projected.entityId = data.entityId;
  }
  return projected;
}

function projectPlayerSafeHorizonLinkedData(
  node: Record<string, unknown>,
  data: Record<string, unknown>,
  entityId: string,
): Record<string, unknown> {
  return {
    ...(typeof data.title === "string" ? { title: data.title } : {}),
    type: typeof data.type === "string" ? data.type : node.type,
    entityId,
    ...(typeof data.entityCategory === "string"
      ? { entityCategory: data.entityCategory }
      : {}),
  };
}

function sanitizeLegacyNodeData(
  data: unknown,
  includedEntityIds: ReadonlySet<string>,
): unknown {
  const rec = asRecord(data);
  if (!rec) return data;
  const sanitized: Record<string, unknown> = { ...rec };
  for (const key of GM_ONLY_CANVAS_NODE_DATA_KEYS) {
    delete sanitized[key];
  }
  if (
    typeof sanitized.entityId === "string" &&
    !includedEntityIds.has(sanitized.entityId)
  ) {
    delete sanitized.entityId;
  }
  return sanitized;
}

function sanitizeCanvasMetadata(
  metadata: unknown,
  includedEntityIds: ReadonlySet<string>,
): Record<string, unknown> | undefined {
  const rec = asRecord(metadata);
  if (!rec) return metadata as Record<string, unknown> | undefined;
  const sanitized: Record<string, unknown> = { ...rec };
  for (const key of GM_ONLY_CANVAS_METADATA_KEYS) {
    delete sanitized[key];
  }
  if (
    sanitized.sourceEntityId !== undefined &&
    (typeof sanitized.sourceEntityId !== "string" ||
      !includedEntityIds.has(sanitized.sourceEntityId))
  ) {
    delete sanitized.sourceEntityId;
  }
  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

function resolveIncludedEntityId(
  dataRecord: Record<string, unknown> | null,
  includedEntityIds: ReadonlySet<string>,
): string | undefined {
  return typeof dataRecord?.entityId === "string" &&
    includedEntityIds.has(dataRecord.entityId)
    ? dataRecord.entityId
    : undefined;
}

function stripTopLevelGmKeys(
  nodeRecord: Record<string, unknown>,
  extra?: Partial<Record<string, unknown>>,
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = extra
    ? { ...nodeRecord, ...extra }
    : { ...nodeRecord };
  for (const key of GM_ONLY_CANVAS_NODE_DATA_KEYS) {
    delete cleaned[key];
  }
  return cleaned;
}

function sanitizeCanvasNodeEntry(
  rawNode: unknown,
  horizonIndex: AdventureHorizonIndex,
  includedEntityIds: ReadonlySet<string>,
): Record<string, unknown> | null {
  const nodeRecord = asRecord(rawNode);
  if (!nodeRecord) return null;
  if (
    nodeRecord.type === "entity" &&
    !includedEntityIds.has(String(nodeRecord.entityId ?? ""))
  ) {
    return null;
  }

  const dataRecord = asRecord(nodeRecord.data);
  if (isUnrevealedHorizonNode(nodeRecord, horizonIndex)) {
    const linkedEntityId = resolveIncludedEntityId(
      dataRecord,
      includedEntityIds,
    );
    if (!linkedEntityId) {
      // Omit unrevealed Horizon nodes (and stray Horizon sub-bullet nodes) completely
      return null;
    }
    return stripTopLevelGmKeys(nodeRecord, {
      data: projectPlayerSafeHorizonLinkedData(
        nodeRecord,
        dataRecord ?? {},
        linkedEntityId,
      ),
    });
  }

  if (dataRecord !== null) {
    const nextData = isAdventureCanvasNode(nodeRecord)
      ? projectPlayerSafeAdventureData(dataRecord, includedEntityIds)
      : sanitizeLegacyNodeData(dataRecord, includedEntityIds);
    return stripTopLevelGmKeys(nodeRecord, { data: nextData });
  }

  return stripTopLevelGmKeys(nodeRecord);
}

function sanitizeSingleCanvas(
  canvas: any,
  includedEntityIds: ReadonlySet<string>,
): any {
  const horizonIndex = buildAdventureHorizonIndex(canvas);
  const nodes = (canvas.nodes || [])
    .map((rawNode: unknown) =>
      sanitizeCanvasNodeEntry(rawNode, horizonIndex, includedEntityIds),
    )
    .filter(
      (node: Record<string, unknown> | null): node is Record<string, unknown> =>
        Boolean(node),
    );

  const nodeIds = new Set(nodes.map((n: any) => n.id));
  const edges = (canvas.edges || []).filter(
    (e: any) => nodeIds.has(e.source) && nodeIds.has(e.target),
  );
  const sanitizedMetadata = sanitizeCanvasMetadata(
    canvas.metadata,
    includedEntityIds,
  );
  const nextCanvas = { ...canvas, nodes, edges };
  if (sanitizedMetadata === undefined) {
    delete nextCanvas.metadata;
  } else {
    nextCanvas.metadata = sanitizedMetadata;
  }
  return nextCanvas;
}

export function sanitizeGuestCanvases(
  canvases: readonly any[],
  includedEntityIds: ReadonlySet<string>,
): any[] {
  return canvases
    .filter((c) => c.playerVisible === true)
    .map((c) => sanitizeSingleCanvas(c, includedEntityIds));
}
