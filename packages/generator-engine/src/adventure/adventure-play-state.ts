/**
 * Adventure Canvas Live Play-State, Escalation Clock & Brief Synthesis.
 */

import { normName, sameName } from "../adventure-name";
import {
  ADVENTURE_NODE_PLAY_STATES,
  MAX_OUTCOME_NOTE_CHARS,
  type AdventureNode,
  type AdventureNodePlayState,
} from "./adventure-graph-types";
import type {
  AdventureEscalationBeat,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";

export const MAX_CANVAS_BRIEF_CHARS = 1100;

export interface ResolvedEscalationBeat {
  index: number;
  phase: string;
  summary: string;
  act?: 1 | 2 | 3 | 4;
}

type BeatInput = AdventureEscalationBeat | ResolvedEscalationBeat | string;
type CanvasBeatSource = {
  metadata?: Record<string, unknown>;
  nodes?: readonly Pick<AdventureNode, "type" | "data">[];
};

export interface SynthesizePlayStateBriefInput {
  nodes: readonly Pick<AdventureNode, "id" | "type" | "data">[];
  escalationStep?: number;
  escalationBeats?: readonly BeatInput[];
  targetAct?: 2 | 3 | 4;
}

const PLAY_STATE_SET: ReadonlySet<string> = new Set(ADVENTURE_NODE_PLAY_STATES);

function cleanLine(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let out = "";
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    out += code >= 32 && code !== 127 ? ch : " ";
  }
  return out.replace(/\s+/g, " ").trim();
}

const asValidAct = (v: unknown): 1 | 2 | 3 | 4 | undefined =>
  v === 1 || v === 2 || v === 3 || v === 4 ? v : undefined;

/** Normalize an untrusted play-state value into one of the 4 canonical states. */
export function normalizeAdventurePlayState(
  value: unknown,
): AdventureNodePlayState {
  return typeof value === "string" && PLAY_STATE_SET.has(value)
    ? (value as AdventureNodePlayState)
    : "undiscovered";
}

/** Advance play-state through undiscovered -> active -> resolved -> burned -> undiscovered. */
export function cycleAdventurePlayState(
  current: unknown,
): AdventureNodePlayState {
  const idx = ADVENTURE_NODE_PLAY_STATES.indexOf(
    normalizeAdventurePlayState(current),
  );
  return ADVENTURE_NODE_PLAY_STATES[
    (idx + 1) % ADVENTURE_NODE_PLAY_STATES.length
  ];
}

/** Sanitize a 1-line GM table outcome note (strips control chars, collapses whitespace, max 180 chars). */
export function normalizeOutcomeNote(value: unknown): string | undefined {
  const cleaned = cleanLine(value);
  return cleaned
    ? cleaned.slice(0, MAX_OUTCOME_NOTE_CHARS).trim() || undefined
    : undefined;
}

/** Clamp an Escalation Clock step safely within 0..totalBeats. */
export function clampEscalationStep(step: unknown, totalBeats: number): number {
  const max =
    Number.isFinite(totalBeats) && totalBeats > 0 ? Math.floor(totalBeats) : 0;
  if (typeof step !== "number" || !Number.isFinite(step)) return 0;
  return Math.max(0, Math.min(max, Math.floor(step)));
}

function parseStringBeat(
  raw: string,
  index: number,
): ResolvedEscalationBeat | null {
  const clean = cleanLine(raw);
  if (!clean) return null;
  const m =
    clean.match(/^\*\*([^*]+)\*\*\s*(?::|-|—)?\s*(.*)$/) ??
    clean.match(/^([^:]{1,40}):\s*(.+)$/);
  if (!m) return { index, phase: `Beat ${index}`, summary: clean };
  return {
    index,
    phase: cleanLine(m[1]) || `Beat ${index}`,
    summary: cleanLine(m[2]),
  };
}

function parseRawBeat(
  raw: unknown,
  index: number,
): ResolvedEscalationBeat | null {
  if (typeof raw === "string") return parseStringBeat(raw, index);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const phase = cleanLine(rec.phase) || `Beat ${index}`;
  const summary =
    [cleanLine(rec.trigger), cleanLine(rec.consequence)]
      .filter(Boolean)
      .join(" -> ") || cleanLine(rec.summary);
  const act = asValidAct(rec.act);
  return { index, phase, summary, ...(act ? { act } : {}) };
}

/** Resolve Escalation Clock beats from scenario metadata, legacy situation node, or raw array. */
export function resolveCanvasEscalationBeats(
  canvasOrBeats?: CanvasBeatSource | readonly BeatInput[] | null,
): ResolvedEscalationBeat[] {
  if (!canvasOrBeats) return [];
  let rawBeats: unknown;
  if (Array.isArray(canvasOrBeats)) {
    rawBeats = canvasOrBeats;
  } else {
    const src = canvasOrBeats as CanvasBeatSource;
    const sb = (
      src.metadata?.adventureScenario as
        | { escalationBeats?: unknown }
        | undefined
    )?.escalationBeats;
    rawBeats =
      Array.isArray(sb) && sb.length > 0
        ? sb
        : src.nodes?.find(
            (n) => n.type === "situation" || n.data?.type === "situation",
          )?.data?.escalationBeats;
  }
  if (!Array.isArray(rawBeats)) return [];
  const out: ResolvedEscalationBeat[] = [];
  for (const item of rawBeats) {
    const beat = parseRawBeat(item, out.length + 1);
    if (beat) out.push(beat);
  }
  return out;
}

function formatBriefLine(
  prefix: "Burned" | "Resolved" | "Active" | "Noted",
  node: Pick<AdventureNode, "type" | "data">,
  note: string | undefined,
): string {
  const title = cleanLine(node.data?.title) || "Untitled";
  const kind = cleanLine(node.data?.type || node.type) || "node";
  const act = asValidAct(node.data?.act);
  return `${prefix}: ${title} (${act ? `${kind}, Act ${act}` : kind})${note ? ` — ${note}` : ""}`;
}

function clampBrief(lines: readonly string[]): string {
  const joined = lines.join("\n");
  if (joined.length <= MAX_CANVAS_BRIEF_CHARS) return joined;
  if (lines.length === 1)
    return `${lines[0].slice(0, MAX_CANVAS_BRIEF_CHARS - 3).trimEnd()}...`;
  for (let keep = lines.length - 1; keep >= 1; keep--) {
    const candidate = [
      ...lines.slice(0, keep),
      `(+${lines.length - keep} more canvas updates)`,
    ].join("\n");
    if (candidate.length <= MAX_CANVAS_BRIEF_CHARS) return candidate;
  }
  const suffix = `(+${lines.length - 1} more canvas updates)`;
  const budget = Math.max(0, MAX_CANVAS_BRIEF_CHARS - suffix.length - 4);
  return `${lines[0].slice(0, budget).trimEnd()}...\n${suffix}`;
}

/** Synthesize a deterministic, <= 1100-char `partyChoices` brief from Canvas play-states and Escalation Clock. */
export function synthesizeCanvasPlayStateBrief(
  input: SynthesizePlayStateBriefInput,
): string {
  const beats = resolveCanvasEscalationBeats(input.escalationBeats);
  const step = clampEscalationStep(input.escalationStep, beats.length);
  const items = input.nodes
    .map((node, index) => ({
      node,
      index,
      act: asValidAct(node.data?.act) ?? 99,
      state: normalizeAdventurePlayState(node.data?.playState),
      note: normalizeOutcomeNote(node.data?.outcomeNote),
    }))
    .sort((a, b) => a.act - b.act || a.index - b.index);

  const lines: string[] = [];
  if (step > 0 && beats.length > 0) {
    const b = beats[step - 1];
    lines.push(
      `Escalation Clock: ${step}/${beats.length} — ${b.phase}${b.summary ? `: ${b.summary}` : ""}`,
    );
  }
  for (const [state, label] of [
    ["burned", "Burned"],
    ["resolved", "Resolved"],
    ["active", "Active"],
  ] as const) {
    for (const item of items)
      if (item.state === state)
        lines.push(formatBriefLine(label, item.node, item.note));
  }
  for (const item of items) {
    if (item.state === "undiscovered" && item.note)
      lines.push(formatBriefLine("Noted", item.node, item.note));
  }
  return lines.length === 0 ? "" : clampBrief(lines);
}

interface CanvasNodeIndex {
  nodes: readonly AdventureNode[];
  byScenarioId: Map<string, AdventureNode[]>;
  byId: Map<string, AdventureNode[]>;
  byKindAndTitle: Map<string, AdventureNode[]>;
}

function pushIdx(
  map: Map<string, AdventureNode[]>,
  key: string,
  node: AdventureNode,
): void {
  if (!key) return;
  const list = map.get(key);
  if (list) list.push(node);
  else map.set(key, [node]);
}

function buildCanvasNodeIndex(
  nodes: readonly AdventureNode[],
): CanvasNodeIndex {
  const byScenarioId = new Map<string, AdventureNode[]>();
  const byId = new Map<string, AdventureNode[]>();
  const byKindAndTitle = new Map<string, AdventureNode[]>();
  for (const cn of nodes) {
    const sid = (cn.data as unknown as Record<string, unknown> | undefined)
      ?.scenarioNodeId;
    if (typeof sid === "string") pushIdx(byScenarioId, sid, cn);
    pushIdx(byId, cn.id, cn);
    const stripped = cn.id.replace(/^node-/, "");
    if (stripped !== cn.id) pushIdx(byId, stripped, cn);
    const nt = normName(cn.data?.title ?? "");
    if (nt) pushIdx(byKindAndTitle, `${cn.data?.type || cn.type}|${nt}`, cn);
  }
  return { nodes, byScenarioId, byId, byKindAndTitle };
}

function firstFree(
  list: readonly AdventureNode[] | undefined,
  used?: Set<string>,
): AdventureNode | undefined {
  return used ? list?.find((cn) => !used.has(cn.id)) : list?.[0];
}

function findCanvasMatch(
  index: CanvasNodeIndex,
  id: string,
  kind: string,
  title: string,
  used?: Set<string>,
): AdventureNode | undefined {
  const stripped = id.replace(/^node-/, "");
  const nt = normName(title);
  return (
    firstFree(index.byScenarioId.get(id), used) ??
    firstFree(index.byId.get(id), used) ??
    firstFree(index.byId.get(stripped), used) ??
    (nt
      ? firstFree(index.byKindAndTitle.get(`${kind}|${nt}`), used)
      : undefined) ??
    index.nodes.find(
      (cn) =>
        (!used || !used.has(cn.id)) &&
        (cn.data?.type || cn.type) === kind &&
        sameName(cn.data?.title ?? "", title),
    )
  );
}

/** Synchronize live Canvas node play-state, outcome notes, and escalationStep into an AdventureScenarioDocument copy. */
export function syncCanvasPlayStateIntoScenario(
  doc: AdventureScenarioDocument,
  nodes: readonly AdventureNode[],
  metadata?: Record<string, unknown>,
): AdventureScenarioDocument {
  const nextDoc = structuredClone(doc);
  const index = buildCanvasNodeIndex(nodes);
  const used = new Set<string>();
  nextDoc.graph.nodes = nextDoc.graph.nodes.map((gn) => {
    const match = findCanvasMatch(index, gn.id, gn.kind, gn.title, used);
    if (!match) return gn;
    used.add(match.id);
    const updated = { ...gn };
    if (match.data?.playState !== undefined)
      updated.playState = normalizeAdventurePlayState(match.data.playState);
    else delete updated.playState;
    const note = normalizeOutcomeNote(match.data?.outcomeNote);
    if (note !== undefined) updated.outcomeNote = note;
    else delete updated.outcomeNote;
    return updated;
  });
  const totalBeats = resolveCanvasEscalationBeats({
    metadata: { ...metadata, adventureScenario: nextDoc },
    nodes,
  }).length;
  if (metadata && Object.hasOwn(metadata, "escalationStep")) {
    if (metadata.escalationStep === undefined) delete nextDoc.escalationStep;
    else
      nextDoc.escalationStep = clampEscalationStep(
        metadata.escalationStep,
        totalBeats,
      );
  } else if (nextDoc.escalationStep !== undefined) {
    nextDoc.escalationStep = clampEscalationStep(
      nextDoc.escalationStep,
      totalBeats,
    );
  }
  return nextDoc;
}

function pickPreservedPlayState(
  node: AdventureNode,
  prev: AdventureNode | undefined,
): AdventureNodePlayState | undefined {
  const raw = node.data?.playState ?? prev?.data?.playState;
  return raw !== undefined ? normalizeAdventurePlayState(raw) : undefined;
}

function mergePreservedNode(
  node: AdventureNode,
  prev: AdventureNode | undefined,
): AdventureNode {
  const playState = pickPreservedPlayState(node, prev);
  const outcomeNote =
    normalizeOutcomeNote(node.data?.outcomeNote) ??
    normalizeOutcomeNote(prev?.data?.outcomeNote);
  if (playState === undefined && outcomeNote === undefined) return node;
  return {
    ...node,
    data: {
      ...node.data,
      ...(playState !== undefined ? { playState } : {}),
      ...(outcomeNote !== undefined ? { outcomeNote } : {}),
    },
  };
}

/** Preserve node `playState` and `outcomeNote` across topology regeneration / re-layout. */
export function preserveCanvasPlayStateOnNodes(
  nextNodes: readonly AdventureNode[],
  previousNodes: readonly AdventureNode[],
): AdventureNode[] {
  const index = buildCanvasNodeIndex(previousNodes);
  return nextNodes.map((node) =>
    mergePreservedNode(
      node,
      findCanvasMatch(
        index,
        node.id,
        node.data?.type || node.type,
        node.data?.title ?? "",
      ),
    ),
  );
}
