import {
  actOf,
  assignOptionalStrings,
  canvasNodeTitle,
  collectIncidentTitles,
  dedupeStrings,
  detailStateOf,
  firstDefined,
  firstNonEmpty,
  firstStr,
  omitUndefined,
  readCanvasHorizon,
  readEditableDescription,
  readOwnOptionalString,
  str,
  strArray,
  tierOf,
  type CanvasEdgeContext,
} from "./extract-canvas-helpers";
import type {
  CompilableAct,
  CompilableAdventureEdge,
  CompilableAdventureNode,
  CompilableCanvasNode,
  CompilableDetailState,
  CompilableDiscoveryCard,
  CompilableHorizonSketch,
  CompilableLocationCard,
  CompilableNpcCard,
  CompilableThreatCard,
  CompilableTier,
} from "./types";

const LEAD_EDGES = new Set(["leads_to"]);
const OPPOSES_EDGES = new Set(["opposes"]);
const THREAT_EDGES = new Set(["threatens", "fears", "leads_to"]);
const CLUE_HOLD_EDGES = new Set(["holds_clue"]);
const DISCOVERY_NPC_EDGES = new Set([
  "holds_clue",
  "requires",
  "leads_to",
  "opposes",
]);
const LOC_KINDS = new Set(["location"]);
const NPC_KINDS = new Set(["npc"]);
const ENTITY_KINDS = new Set(["location", "npc"]);

function resolveTierFlags(
  d: Record<string, unknown>,
  tier: CompilableTier | undefined,
  base: { isEntry?: boolean; isCrucible?: boolean },
): { isEntry?: true; isCrucible?: true } {
  const out: { isEntry?: true; isCrucible?: true } = {};
  if (d.isEntry === true || tier === "entry" || base.isEntry) {
    out.isEntry = true;
  }
  if (d.isCrucible === true || tier === "crucible" || base.isCrucible) {
    out.isCrucible = true;
  }
  return out;
}

export function toGraphNode(
  cn: CompilableCanvasNode,
  scenarioId: string,
  kind: string,
  base?: CompilableAdventureNode,
): CompilableAdventureNode {
  const d = cn.data ?? {};
  const b: Partial<CompilableAdventureNode> = base ?? {};
  const defaultTier: CompilableTier = kind === "situation" ? "entry" : "core";
  const tier = tierOf(d.tier, firstDefined(b.tier, defaultTier));
  const horizon = firstDefined(readCanvasHorizon(d), b.horizon);
  const opt = assignOptionalStrings(
    d,
    base as Partial<Record<string, unknown>> | undefined,
    ["gatedBy", "agenda", "expandedFromPlayContext"],
  );
  const title = firstNonEmpty(canvasNodeTitle(cn), b.title, scenarioId);
  const defaultAct: CompilableAct = kind === "situation" ? 1 : 2;
  return {
    id: scenarioId,
    kind,
    title,
    act: actOf(d.act, firstDefined(b.act, defaultAct)!),
    detailState: detailStateOf(
      d.detailState,
      firstDefined(b.detailState, "detailed")!,
    ),
    ...resolveTierFlags(d, tier, b),
    ...opt,
    ...omitUndefined({ tier, horizon }),
  };
}

function resolveLocationConnects(
  ctx: CanvasEdgeContext,
  scenarioId: string,
  data: Record<string, unknown>,
  base: CompilableLocationCard | undefined,
): string[] {
  const edgeLocs = collectIncidentTitles(
    ctx,
    scenarioId,
    LEAD_EDGES,
    LOC_KINDS,
    "outgoing",
  );
  const dataLocs = strArray(data.connectsTo);
  if (edgeLocs.length > 0) return dedupeStrings([...edgeLocs, ...dataLocs]);
  if (dataLocs.length > 0 || ctx.authoritativeEdges) return dataLocs;
  return [...(base?.connectsTo ?? [])];
}

export function buildLocationCardFromCanvas(
  cn: CompilableCanvasNode,
  scenarioId: string,
  ctx: CanvasEdgeContext,
  base?: CompilableLocationCard,
  fallbackIndex = 0,
): CompilableLocationCard {
  const d = cn.data ?? {};
  const b: Partial<CompilableLocationCard> = base ?? {};
  const name = firstStr(
    d,
    ["title", "label", "name"],
    firstDefined(b.name, `Location ${fallbackIndex + 1}`)!,
  );
  const detailState = detailStateOf(
    d.detailState,
    firstDefined(b.detailState, "detailed")!,
  );
  const tier = tierOf(d.tier, firstDefined(b.tier, "core"));
  const horizon = firstDefined(readCanvasHorizon(d), b.horizon);
  const gatedBy =
    firstNonEmpty(str(d.gatedBy), horizon?.gate, b.gatedBy) || undefined;
  const fallbackDesc = firstDefined(
    b.description,
    detailState === "horizon" ? "" : name,
  )!;
  const opt = assignOptionalStrings(
    d,
    base as Partial<Record<string, unknown>> | undefined,
    [
      "hazard",
      "leverage",
      "dilemma",
      "role",
      "relation",
      "expandedFromPlayContext",
    ],
  );
  return {
    ...b,
    id: scenarioId,
    name,
    act: actOf(d.act, firstDefined(b.act, 2)!),
    detailState,
    connectsTo: resolveLocationConnects(ctx, scenarioId, d, base),
    description: readEditableDescription(d, fallbackDesc),
    ...resolveTierFlags(d, tier, b),
    ...opt,
    ...omitUndefined({ tier, gatedBy, horizon }),
  };
}

function resolveNpcAgenda(
  d: Record<string, unknown>,
  base: Partial<CompilableNpcCard>,
): { goal?: string; agenda?: string } {
  const goal = readOwnOptionalString(d, "wants", base.goal);
  const rawAgenda = readOwnOptionalString(d, "agenda", base.agenda);
  const agendaChanged = Object.hasOwn(d, "agenda") && d.agenda !== base.agenda;
  const baselineGoal = firstDefined(base.goal, base.agenda);
  const wantsChanged = Object.hasOwn(d, "wants") && goal !== baselineGoal;
  return {
    goal,
    agenda: wantsChanged && !agendaChanged ? goal : rawAgenda,
  };
}

function resolveNpcRole(
  d: Record<string, unknown>,
  act: CompilableAct,
  base: Partial<CompilableNpcCard>,
): string {
  const explicit = str(d.role);
  if (explicit) return explicit;
  const rawDesc = readEditableDescription(d, "");
  const isHorizonLabel =
    Boolean(base.role) &&
    rawDesc.toLowerCase() ===
      `${base.role!.toLowerCase()} (act ${act} horizon)`;
  if (!base.id && rawDesc && !isHorizonLabel) return rawDesc;
  return firstNonEmpty(base.role, "Faction actor");
}

export function buildNpcCardFromCanvas(
  cn: CompilableCanvasNode,
  scenarioId: string,
  ctx: CanvasEdgeContext,
  base?: CompilableNpcCard,
): CompilableNpcCard {
  const d = cn.data ?? {};
  const b: Partial<CompilableNpcCard> = base ?? {};
  const name = firstStr(
    d,
    ["title", "label", "name"],
    firstDefined(b.name, scenarioId)!,
  );
  const act = actOf(d.act, firstDefined(b.act, 2)!);
  const { goal, agenda } = resolveNpcAgenda(d, b);
  const horizon = firstDefined(readCanvasHorizon(d), b.horizon);
  const operatesAt =
    firstNonEmpty(
      collectIncidentTitles(ctx, scenarioId, LEAD_EDGES, LOC_KINDS, "both")[0],
      str(d.operatesAt),
      ctx.authoritativeEdges ? undefined : b.operatesAt,
    ) || undefined;
  const opposes =
    firstNonEmpty(
      collectIncidentTitles(
        ctx,
        scenarioId,
        OPPOSES_EDGES,
        NPC_KINDS,
        "outgoing",
      )[0],
      str(d.opposes),
      ctx.authoritativeEdges ? undefined : b.opposes,
    ) || undefined;
  const opt = assignOptionalStrings(
    d,
    base as Partial<Record<string, unknown>> | undefined,
    ["tactic", "leverage", "dilemma", "relation", "expandedFromPlayContext"],
  );
  const secret = readOwnOptionalString(d, "secret", b.secret);
  return {
    ...b,
    id: scenarioId,
    name,
    act,
    detailState: detailStateOf(
      d.detailState,
      firstDefined(b.detailState, "detailed")!,
    ),
    role: resolveNpcRole(d, act, b),
    ...opt,
    ...omitUndefined({
      operatesAt,
      opposes,
      agenda,
      goal,
      secret,
      horizon,
    }),
  };
}

function isUnchangedRenderedThreat(
  rawDesc: string,
  base: CompilableThreatCard | undefined,
): boolean {
  if (!base?.text || !base.escalates) return false;
  return (
    rawDesc.toLowerCase() ===
    `${base.text} Escalates: ${base.escalates}`.toLowerCase()
  );
}

function parseThreatBody(
  d: Record<string, unknown>,
  title: string,
  base: CompilableThreatCard | undefined,
): { text: string; escalates?: string } {
  const b: Partial<CompilableThreatCard> = base ?? {};
  const text = firstDefined(b.text, title)!;
  const escalates = firstNonEmpty(str(d.escalates), b.escalates) || undefined;
  const rawDesc = readEditableDescription(d, "");
  if (!rawDesc || isUnchangedRenderedThreat(rawDesc, base)) {
    return { text, escalates };
  }
  const splitMatch = rawDesc.match(/^([\s\S]*?)\s+Escalates:\s*([\s\S]+)$/i);
  if (splitMatch) {
    return {
      text: splitMatch[1]!.trim() || title,
      escalates: splitMatch[2]!.trim(),
    };
  }
  return { text: rawDesc, escalates };
}

interface StoryCardBaseFields {
  title?: string;
  act?: CompilableAct;
  detailState?: CompilableDetailState;
  horizon?: CompilableHorizonSketch;
  expandedFromPlayContext?: string;
}

function buildStoryCardBase<T extends StoryCardBaseFields>(
  cn: CompilableCanvasNode,
  scenarioId: string,
  base?: T,
) {
  const d = cn.data ?? {};
  const b: Partial<T> = base ?? {};
  const title = firstStr(
    d,
    ["title", "label"],
    firstDefined(b.title, scenarioId)!,
  );
  const horizon = firstDefined(readCanvasHorizon(d), b.horizon);
  const opt = assignOptionalStrings(
    d,
    base as Partial<Record<string, unknown>> | undefined,
    ["expandedFromPlayContext"],
  );
  return {
    d,
    b,
    envelope: {
      ...b,
      id: scenarioId,
      title,
      act: actOf(d.act, firstDefined(b.act, 2)!),
      detailState: detailStateOf(
        d.detailState,
        firstDefined(b.detailState, "detailed")!,
      ),
      ...opt,
      ...omitUndefined({ horizon }),
    },
  };
}

export function buildThreatCardFromCanvas(
  cn: CompilableCanvasNode,
  scenarioId: string,
  ctx: CanvasEdgeContext,
  base?: CompilableThreatCard,
): CompilableThreatCard {
  const { d, b, envelope } = buildStoryCardBase(cn, scenarioId, base);
  const { text, escalates } = parseThreatBody(d, envelope.title, base);
  const edgeInvolves = collectIncidentTitles(
    ctx,
    scenarioId,
    THREAT_EDGES,
    ENTITY_KINDS,
    "both",
  );
  return {
    ...envelope,
    text,
    involves: dedupeStrings([
      ...edgeInvolves,
      ...strArray(d.involves),
      ...(ctx.authoritativeEdges ? [] : (b.involves ?? [])),
    ]),
    ...omitUndefined({ escalates }),
  };
}

function resolveClueEdgeTarget(
  edge: CompilableAdventureEdge,
  clueId: string,
): string | null {
  if (edge.type === "requires" && edge.to === clueId) return edge.from;
  const isOutgoing =
    edge.type === "requires" ||
    edge.type === "leads_to" ||
    edge.type === "resolves_to";
  return edge.from === clueId && isOutgoing ? edge.to : null;
}

function findClueOpensTitle(
  ctx: CanvasEdgeContext,
  clueId: string,
): string | undefined {
  const candidateEdges = ctx.incidentByNode
    ? (ctx.incidentByNode.get(clueId) ?? [])
    : ctx.edges;
  for (const edge of candidateEdges) {
    const targetId = resolveClueEdgeTarget(edge, clueId);
    if (!targetId) continue;
    const title = ctx.titleById.get(targetId);
    if (title) return title;
  }
  return undefined;
}

function resolveDiscoveryFoundAt(
  ctx: CanvasEdgeContext,
  scenarioId: string,
  d: Record<string, unknown>,
  baseFoundAt: readonly string[] | undefined,
): string[] {
  const edgeFoundAt = collectIncidentTitles(
    ctx,
    scenarioId,
    CLUE_HOLD_EDGES,
    ENTITY_KINDS,
    "both",
  );
  const dataFoundAt = strArray(d.foundAt);
  if (
    ctx.authoritativeEdges ||
    edgeFoundAt.length > 0 ||
    dataFoundAt.length > 0
  ) {
    return dedupeStrings([...edgeFoundAt, ...dataFoundAt]);
  }
  return [...(baseFoundAt ?? [])];
}

export function buildDiscoveryCardFromCanvas(
  cn: CompilableCanvasNode,
  scenarioId: string,
  ctx: CanvasEdgeContext,
  base?: CompilableDiscoveryCard,
): CompilableDiscoveryCard {
  const { d, b, envelope } = buildStoryCardBase(cn, scenarioId, base);
  const foundAt = resolveDiscoveryFoundAt(ctx, scenarioId, d, b.foundAt);
  const npcNeighbors = collectIncidentTitles(
    ctx,
    scenarioId,
    DISCOVERY_NPC_EDGES,
    NPC_KINDS,
    "both",
  );
  const text =
    readEditableDescription(d, firstDefined(b.text, envelope.title)!) ||
    envelope.title;
  return {
    ...envelope,
    text,
    foundAt,
    opens: firstNonEmpty(
      findClueOpensTitle(ctx, scenarioId),
      str(d.opens),
      ctx.authoritativeEdges ? undefined : b.opens,
    ),
    involves: dedupeStrings([
      ...npcNeighbors,
      ...strArray(d.involves),
      ...(ctx.authoritativeEdges ? [] : (b.involves ?? [])),
    ]),
  };
}
