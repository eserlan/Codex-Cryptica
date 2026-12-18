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
  const summary = cleanLine(m[2]);
  if (!summary) return null;
  return {
    index,
    phase: cleanLine(m[1]) || `Beat ${index}`,
    summary,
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
  if (!summary) return null;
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

function formatMoreSuffix(omittedCount: number): string {
  return `(+${omittedCount} more canvas updates)`;
}

function clampBrief(lines: readonly string[]): string {
  let totalLen = lines.length > 0 ? lines.length - 1 : 0;
  for (const line of lines) {
    totalLen += line.length;
    if (totalLen > MAX_CANVAS_BRIEF_CHARS) break;
  }
  if (totalLen <= MAX_CANVAS_BRIEF_CHARS) return lines.join("\n");
  if (lines.length === 1) {
    return `${lines[0].slice(0, MAX_CANVAS_BRIEF_CHARS - 3).trimEnd()}...`;
  }
  let keep = 0;
  let prefixLen = 0;
  for (let i = 0; i < lines.length - 1; i++) {
    const nextPrefixLen = prefixLen + (i > 0 ? 1 : 0) + lines[i].length;
    const suffix = formatMoreSuffix(lines.length - (i + 1));
    if (nextPrefixLen + 1 + suffix.length > MAX_CANVAS_BRIEF_CHARS) break;
    prefixLen = nextPrefixLen;
    keep = i + 1;
  }
  if (keep > 0) {
    return `${lines.slice(0, keep).join("\n")}\n${formatMoreSuffix(lines.length - keep)}`;
  }
  const suffix = formatMoreSuffix(lines.length - 1);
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
  byExactId: Map<string, AdventureNode[]>;
  byScenarioId: Map<string, AdventureNode[]>;
  byStrippedId: Map<string, AdventureNode[]>;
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
  const byExactId = new Map<string, AdventureNode[]>();
  const byScenarioId = new Map<string, AdventureNode[]>();
  const byStrippedId = new Map<string, AdventureNode[]>();
  const byKindAndTitle = new Map<string, AdventureNode[]>();
  for (const cn of nodes) {
    pushIdx(byExactId, cn.id, cn);
    const sid = (cn.data as unknown as Record<string, unknown> | undefined)
      ?.scenarioNodeId;
    if (typeof sid === "string") pushIdx(byScenarioId, sid, cn);
    const stripped = cn.id.replace(/^node-/, "");
    if (stripped !== cn.id) pushIdx(byStrippedId, stripped, cn);
    const nt = normName(cn.data?.title ?? "");
    if (nt) pushIdx(byKindAndTitle, `${cn.data?.type || cn.type}|${nt}`, cn);
  }
  return { nodes, byExactId, byScenarioId, byStrippedId, byKindAndTitle };
}

function firstFree(
  list: readonly AdventureNode[] | undefined,
  used: Set<AdventureNode>,
): AdventureNode | undefined {
  return list?.find((cn) => !used.has(cn));
}

function findStrippedIdMatch(
  index: CanvasNodeIndex,
  id: string,
  used: Set<AdventureNode>,
): AdventureNode | undefined {
  const stripped = id.replace(/^node-/, "");
  return (
    firstFree(index.byStrippedId.get(stripped), used) ??
    (stripped !== id
      ? firstFree(index.byExactId.get(stripped), used)
      : undefined)
  );
}

function findTitleCanvasMatch(
  index: CanvasNodeIndex,
  kind: string,
  title: string,
  used: Set<AdventureNode>,
): AdventureNode | undefined {
  const nt = normName(title);
  return (
    (nt
      ? firstFree(index.byKindAndTitle.get(`${kind}|${nt}`), used)
      : undefined) ??
    index.nodes.find(
      (cn) =>
        !used.has(cn) &&
        (cn.data?.type || cn.type) === kind &&
        sameName(cn.data?.title ?? "", title),
    )
  );
}

function runMatchPass<T>(
  targets: readonly T[],
  matched: (AdventureNode | undefined)[],
  used: Set<AdventureNode>,
  pick: (t: T) => AdventureNode | undefined,
): void {
  targets.forEach((t, i) => {
    if (matched[i]) return;
    const hit = pick(t);
    if (hit) {
      used.add(hit);
      matched[i] = hit;
    }
  });
}

function matchNodesFourPass<T>(
  targets: readonly T[],
  sourceNodes: readonly AdventureNode[],
  getKey: (t: T) => { id: string; kind: string; title: string },
): (AdventureNode | undefined)[] {
  const index = buildCanvasNodeIndex(sourceNodes);
  const used = new Set<AdventureNode>();
  const matched: (AdventureNode | undefined)[] = Array.from({
    length: targets.length,
  });
  runMatchPass(targets, matched, used, (t) =>
    firstFree(index.byExactId.get(getKey(t).id), used),
  );
  runMatchPass(targets, matched, used, (t) =>
    firstFree(index.byScenarioId.get(getKey(t).id), used),
  );
  runMatchPass(targets, matched, used, (t) =>
    findStrippedIdMatch(index, getKey(t).id, used),
  );
  runMatchPass(targets, matched, used, (t) => {
    const { kind, title } = getKey(t);
    return findTitleCanvasMatch(index, kind, title, used);
  });
  return matched;
}

/** Synchronize live Canvas node play-state, outcome notes, and escalationStep into an AdventureScenarioDocument copy. */
export function syncCanvasPlayStateIntoScenario(
  doc: AdventureScenarioDocument,
  nodes: readonly AdventureNode[],
  metadata?: Record<string, unknown>,
): AdventureScenarioDocument {
  const nextDoc = structuredClone(doc);
  const matches = matchNodesFourPass(nextDoc.graph.nodes, nodes, (gn) => ({
    id: gn.id,
    kind: gn.kind,
    title: gn.title,
  }));
  nextDoc.graph.nodes = nextDoc.graph.nodes.map((gn, i) => {
    const match = matches[i];
    if (!match) return gn;
    const updated = { ...gn };
    const data = match.data;
    if (data && Object.hasOwn(data, "playState")) {
      if (data.playState === undefined) delete updated.playState;
      else updated.playState = normalizeAdventurePlayState(data.playState);
    }
    if (data && Object.hasOwn(data, "outcomeNote")) {
      const note = normalizeOutcomeNote(data.outcomeNote);
      if (note !== undefined) updated.outcomeNote = note;
      else delete updated.outcomeNote;
    }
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
  const raw =
    node.data && Object.hasOwn(node.data, "playState")
      ? node.data.playState
      : prev?.data?.playState;
  return raw !== undefined ? normalizeAdventurePlayState(raw) : undefined;
}

function mergePreservedNode(
  node: AdventureNode,
  prev: AdventureNode | undefined,
): AdventureNode {
  const playState = pickPreservedPlayState(node, prev);
  const outcomeNote =
    node.data && Object.hasOwn(node.data, "outcomeNote")
      ? normalizeOutcomeNote(node.data.outcomeNote)
      : normalizeOutcomeNote(prev?.data?.outcomeNote);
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
  const matches = matchNodesFourPass(nextNodes, previousNodes, (node) => ({
    id: node.id,
    kind: node.data?.type || node.type,
    title: node.data?.title ?? "",
  }));
  return nextNodes.map((node, i) => mergePreservedNode(node, matches[i]));
}
