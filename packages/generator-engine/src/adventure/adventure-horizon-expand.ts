/**
 * Progressive Horizon Expansion Orchestrator & Canvas Synthesis (Phase 2).
 */

import { asArray, asRecord, parseFencedJson } from "../llm-response-utils";
import {
  collectBannedOrReusedNameProblems,
  trimmedText as text,
  trimmedTexts as texts,
} from "../adventure-name";
import { type Rng, defaultRng } from "../random-utils";
import { throwIfAborted } from "../staged-runtime";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import {
  buildHorizonExpandPrompt,
  buildHorizonRepairPrompt,
  sanitizePartyChoices,
} from "./adventure-horizon-prompts";
import {
  expandAdventureHorizonLocal,
  resolveTargetNodes,
} from "./adventure-horizon-local";
import { renderAdventureScenarioToOutput } from "./adventure-local-renderer";
import { analyzeScenarioGraph } from "./adventure-scenario-analyzer";
import type { AdventureEdgeType } from "./adventure-graph-types";
import type { AdventureScenarioNode } from "./adventure-scenario-graph";
export { synthesizeScenarioDocumentFromCanvas } from "./adventure-horizon-canvas";
import type {
  AdventureExpandResult,
  AdventureExpandTarget,
  AdventureHorizonSketch,
  AdventureLocationCard,
  AdventureNpcCard,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";

export interface ExpandAdventureHorizonOptions {
  useAI?: boolean;
  partyChoices?: string;
  signal?: AbortSignal;
  complete?: (
    systemInstruction: string,
    userMessage: string,
  ) => Promise<string>;
  rng?: Rng;
  now?: () => number;
}

type Json = Record<string, unknown>;

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof DOMException && error.name === "AbortError";
}

function indexPatches(raw: unknown): Map<string, Json> {
  return new Map(
    asArray(raw)
      .map(asRecord)
      .map((r) => [text(r.id), r] as const),
  );
}

function patchLocation(
  loc: AdventureLocationCard,
  patch: Json | undefined,
  choices: string,
  collectedNewNames: string[],
): AdventureLocationCard {
  if (!patch) return loc;
  const proposedName = text(patch.name);
  if (proposedName && proposedName.toLowerCase() !== loc.name.toLowerCase()) {
    collectedNewNames.push(proposedName);
  }
  const connectsTo = texts(patch.connectsTo);
  return {
    ...loc,
    detailState: "detailed",
    description:
      text(patch.description) ||
      loc.description ||
      loc.horizon?.hook ||
      loc.name,
    hazard: text(patch.hazard) || loc.hazard,
    leverage: text(patch.leverage) || loc.leverage,
    dilemma: text(patch.dilemma) || loc.dilemma,
    ...(connectsTo.length ? { connectsTo } : {}),
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

function patchNpc(
  npc: AdventureNpcCard,
  patch: Json | undefined,
  choices: string,
  collectedNewNames: string[],
): AdventureNpcCard {
  if (!patch) return npc;
  const proposedName = text(patch.name);
  if (proposedName && proposedName.toLowerCase() !== npc.name.toLowerCase()) {
    collectedNewNames.push(proposedName);
  }
  return {
    ...npc,
    detailState: "detailed",
    role: text(patch.role) || npc.role,
    agenda: text(patch.agenda) || npc.agenda,
    tactic: text(patch.tactic) || npc.tactic,
    goal: text(patch.goal) || npc.goal,
    secret: text(patch.secret) || npc.secret,
    leverage: text(patch.leverage) || npc.leverage,
    dilemma: text(patch.dilemma) || npc.dilemma,
    ...(choices ? { expandedFromPlayContext: choices } : {}),
  };
}

function appendNewDiscoveries(
  nextDoc: AdventureScenarioDocument,
  rawList: unknown,
  defaultAct: 1 | 2 | 3 | 4,
  choices: string,
  collectedNewNames: string[],
): void {
  for (const rawNew of asArray(rawList).map(asRecord)) {
    const title = text(rawNew.title);
    const body = text(rawNew.text);
    if (!title || !body) continue;
    collectedNewNames.push(title);
    const clueId = `clue-exp-${nextDoc.discoveries.length}`;
    const foundAt = texts(rawNew.foundAt);
    const opens = text(rawNew.opens);
    nextDoc.discoveries.push({
      id: clueId,
      title,
      act: defaultAct,
      detailState: "detailed",
      text: body,
      foundAt,
      opens,
      involves: texts(rawNew.involves),
      ...(choices ? { expandedFromPlayContext: choices } : {}),
    });
    nextDoc.graph.nodes.push({
      id: clueId,
      kind: "clue",
      title,
      act: defaultAct,
      tier: "core",
      detailState: "detailed",
      ...(choices ? { expandedFromPlayContext: choices } : {}),
    });
    linkNewDiscoveryEdges(nextDoc, clueId, foundAt, opens);
  }
}

function linkNewDiscoveryEdges(
  nextDoc: AdventureScenarioDocument,
  clueId: string,
  foundAt: readonly string[],
  opens: string,
): void {
  for (const locName of foundAt) {
    const src = nextDoc.graph.nodes.find(
      (n) => n.title.toLowerCase() === locName.toLowerCase(),
    );
    if (src) {
      nextDoc.graph.edges.push({
        from: src.id,
        to: clueId,
        type: "holds_clue",
        label: "holds clue",
      });
    }
  }
  if (!opens) return;
  const dst = nextDoc.graph.nodes.find(
    (n) => n.title.toLowerCase() === opens.toLowerCase(),
  );
  if (!dst) return;
  nextDoc.graph.edges.push({
    from: clueId,
    to: dst.id,
    type: "leads_to",
    label: "opens",
  });
  if (dst.gatedBy) {
    nextDoc.graph.edges.push({
      from: dst.id,
      to: clueId,
      type: "requires",
      label: "requires",
    });
  }
}

function mergeHorizonSketch(
  current: AdventureHorizonSketch | undefined,
  patch: Json,
): AdventureHorizonSketch {
  const gate = text(patch.gate) || current?.gate;
  const factionOwner = text(patch.factionOwner) || current?.factionOwner;
  return {
    hook: text(patch.hook) || current?.hook || "",
    stakes: text(patch.stakes) || current?.stakes || "",
    ...(gate ? { gate } : {}),
    ...(factionOwner ? { factionOwner } : {}),
  };
}

function updateGraphNodeFromPatch(
  node: AdventureScenarioNode,
  targetSet: ReadonlySet<string>,
  hookUpdates: ReadonlyMap<string, Json>,
  choices: string,
): AdventureScenarioNode {
  if (targetSet.has(node.id)) {
    return {
      ...node,
      detailState: "detailed",
      ...(choices ? { expandedFromPlayContext: choices } : {}),
    };
  }
  if (node.detailState !== "horizon") return node;
  const patch = hookUpdates.get(node.id);
  return patch
    ? { ...node, horizon: mergeHorizonSketch(node.horizon, patch) }
    : node;
}

function applyAiExpansionPatch(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  targetIds: readonly string[],
  parsed: Json,
  choices: string,
  now: () => number,
): { candidate: AdventureScenarioDocument; errors: string[] } {
  const targetSet = new Set(targetIds);
  const nextDoc: AdventureScenarioDocument = structuredClone(doc);
  const errors: string[] = [];
  const collectedNewNames: string[] = [];

  const expLocs = indexPatches(parsed.expandedLocations);
  const expNpcs = indexPatches(parsed.expandedNpcs);
  const expThreats = indexPatches(parsed.expandedThreats);
  const expDiscs = indexPatches(parsed.expandedDiscoveries);

  nextDoc.locations = nextDoc.locations.map((loc) =>
    targetSet.has(loc.id)
      ? patchLocation(loc, expLocs.get(loc.id), choices, collectedNewNames)
      : loc,
  );
  nextDoc.npcs = nextDoc.npcs.map((npc) =>
    targetSet.has(npc.id)
      ? patchNpc(npc, expNpcs.get(npc.id), choices, collectedNewNames)
      : npc,
  );
  nextDoc.threats = nextDoc.threats.map((threat) => {
    const patch = targetSet.has(threat.id)
      ? expThreats.get(threat.id)
      : undefined;
    if (!patch) return threat;
    return {
      ...threat,
      detailState: "detailed",
      text: text(patch.text) || threat.text,
      escalates: text(patch.escalates) || threat.escalates,
      ...(choices ? { expandedFromPlayContext: choices } : {}),
    };
  });
  nextDoc.discoveries = nextDoc.discoveries.map((disc) => {
    const patch = targetSet.has(disc.id) ? expDiscs.get(disc.id) : undefined;
    if (!patch) return disc;
    const foundAt = texts(patch.foundAt);
    const opens = text(patch.opens);
    return {
      ...disc,
      detailState: "detailed",
      text: text(patch.text) || disc.text,
      ...(foundAt.length ? { foundAt } : {}),
      ...(opens ? { opens } : {}),
      ...(choices ? { expandedFromPlayContext: choices } : {}),
    };
  });

  appendNewDiscoveries(
    nextDoc,
    parsed.newDiscoveries,
    target.kind === "act" ? target.act : 2,
    choices,
    collectedNewNames,
  );

  const nodeIds = new Set(nextDoc.graph.nodes.map((n) => n.id));
  for (const rawEdge of asArray(parsed.addEdges).map(asRecord)) {
    const from = text(rawEdge.from);
    const to = text(rawEdge.to);
    if (!nodeIds.has(from) || !nodeIds.has(to)) continue;
    nextDoc.graph.edges.push({
      from,
      to,
      type: (text(rawEdge.type) || "leads_to") as AdventureEdgeType,
      ...(text(rawEdge.label) ? { label: text(rawEdge.label) } : {}),
    });
  }

  const hookUpdates = new Map(
    asArray(parsed.updatedHorizonHooks)
      .map(asRecord)
      .map((r) => [text(r.nodeId), r] as const),
  );
  nextDoc.graph.nodes = nextDoc.graph.nodes.map((node) =>
    updateGraphNodeFromPatch(node, targetSet, hookUpdates, choices),
  );

  if (collectedNewNames.length > 0) {
    errors.push(...collectBannedOrReusedNameProblems(collectedNewNames, []));
  }
  if (expLocs.size + expNpcs.size + expThreats.size + expDiscs.size === 0) {
    errors.push("Expansion response did not expand any requested target node.");
  }

  const analysis = analyzeScenarioGraph(
    nextDoc.graph,
    resolveAdventureScaleProfile(nextDoc.scale),
  );
  errors.push(...analysis.hard);

  const playSummary = text(parsed.playUpdateSummary) || choices;
  if (playSummary) {
    nextDoc.playUpdates.push({
      id: `play-update-${nextDoc.playUpdates.length + 1}`,
      targetLabel:
        target.kind === "act" ? `Act ${target.act}` : targetIds.join(", "),
      summary: playSummary,
      timestamp: new Date(now()).toISOString(),
    });
  }

  return { candidate: nextDoc, errors };
}

async function attemptAiHorizonExpansion(params: {
  doc: AdventureScenarioDocument;
  target: AdventureExpandTarget;
  targetIds: string[];
  choices: string;
  complete: NonNullable<ExpandAdventureHorizonOptions["complete"]>;
  signal: AbortSignal | undefined;
  now: () => number;
}): Promise<{ result?: AdventureExpandResult; errorSummary: string }> {
  const { doc, target, targetIds, choices, complete, signal, now } = params;
  const { systemInstruction, userMessage } = buildHorizonExpandPrompt(
    doc,
    target,
    choices,
  );
  let lastErrors: string[] = [];
  let rawDraft = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const msg =
        attempt === 0
          ? userMessage
          : buildHorizonRepairPrompt(doc, target, lastErrors, rawDraft);
      rawDraft = await complete(systemInstruction, msg);
      throwIfAborted(signal);

      const parsed = parseFencedJson<Json>(rawDraft);
      const { candidate, errors } = applyAiExpansionPatch(
        doc,
        target,
        targetIds,
        parsed,
        choices,
        now,
      );
      if (errors.length === 0) {
        return {
          result: {
            document: candidate,
            output: renderAdventureScenarioToOutput(candidate),
            expandedNodeIds: targetIds,
            warnings: [],
            aiFallback: false,
          },
          errorSummary: "",
        };
      }
      lastErrors = errors;
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      lastErrors = [
        error instanceof Error
          ? error.message
          : "Invalid AI expansion response",
      ];
    }
  }
  return { errorSummary: lastErrors[0] ?? "unavailable" };
}

/**
 * Expand one Horizon node or an entire Act, with 1 AI repair pass and deterministic offline fallback.
 */
export async function expandAdventureHorizonTarget(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  options: ExpandAdventureHorizonOptions = {},
): Promise<AdventureExpandResult> {
  const signal = options.signal;
  throwIfAborted(signal);

  const { nodes: targetNodes, warning } = resolveTargetNodes(doc, target);
  if (targetNodes.length === 0) {
    return {
      document: doc,
      output: renderAdventureScenarioToOutput(doc),
      expandedNodeIds: [],
      warnings: warning ? [warning] : [],
      aiFallback: false,
    };
  }

  const targetIds = targetNodes.map((n) => n.id);
  const rng = options.rng ?? defaultRng;
  const now = options.now ?? Date.now;
  const choices = sanitizePartyChoices(options.partyChoices);

  if (!options.useAI || !options.complete) {
    return expandAdventureHorizonLocal(doc, target, choices, rng, now);
  }

  const aiOutcome = await attemptAiHorizonExpansion({
    doc,
    target,
    targetIds,
    choices,
    complete: options.complete,
    signal,
    now,
  });
  if (aiOutcome.result) return aiOutcome.result;

  const localResult = expandAdventureHorizonLocal(
    doc,
    target,
    choices,
    rng,
    now,
  );
  return {
    ...localResult,
    aiFallback: true,
    warnings: [
      `AI expansion fell back to local tables (${aiOutcome.errorSummary}).`,
      ...localResult.warnings,
    ],
  };
}
