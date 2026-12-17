/**
 * Prompt Builders for Horizon Mode Generation & Progressive Expansion (Phase 2).
 */

import { NAME_BAN_PROMPT } from "../naming-policy";
import type { DraftCheck } from "../staged-runtime";
import type { AdventureScaleProfile } from "./adventure-scale";
import type {
  AdventureExpandTarget,
  AdventurePrepMode,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";

const EXPANDABLE_HORIZON_KINDS = new Set(["location", "npc", "clue", "threat"]);

const MAX_PARTY_CHOICES_CHARS = 1500;

/**
 * Sanitize user-supplied "What happened so far / Party choices" context before
 * placing it inside delimited prompt blocks.
 */
export function sanitizePartyChoices(raw?: string): string {
  if (!raw) return "";
  let clean = "";
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (
      (code >= 32 && code !== 127) ||
      code === 9 ||
      code === 10 ||
      code === 13
    ) {
      clean += ch;
    } else {
      clean += " ";
    }
  }
  return clean.replace(/\r\n/g, "\n").trim().slice(0, MAX_PARTY_CHOICES_CHARS);
}

/**
 * Directive injected into Stage 2/3 & one-pass prompts when `prepMode === "horizon"`.
 */
export function buildHorizonModeDirective(
  profile: AdventureScaleProfile,
): string {
  const finalAct = profile.acts.at(-1) ?? 3;
  return [
    `HORIZON PREP MODE ("Prep Act I Only — Expand Later", ${profile.label}):`,
    `- Keep the FULL scenario graph connected upfront (every location's connectsTo, isEntry, gatedBy, every NPC's operatesAt, agenda, opposes, and every discovery's foundAt/opens).`,
    `- ACT I (act: 1): Set "detailState": "detailed" with complete 4-beat table craft (description, hazard, leverage, dilemma; NPC role, agenda, tactic, secret, leverage, dilemma).`,
    `- ACTS II-${finalAct} (act: 2..${finalAct}): Set "detailState": "horizon" and include "horizon": { "hook": "...", "stakes": "...", "gate": "...", "factionOwner": "..." } as compact forward-looking sketches instead of full scene prose.`,
    `- Establish >= ${profile.minDistinctAgendas} distinct faction agendas and signed "opposes" links upfront even for Horizon NPCs.`,
  ].join("\n");
}

function summarizeLockedCanon(doc: AdventureScenarioDocument): string {
  const detailedLocs = doc.locations
    .filter((l) => l.detailState === "detailed")
    .map(
      (l) =>
        `- [Loc ${l.id}] ${l.name} (Act ${l.act}): ${l.description} | Connects: ${l.connectsTo.join(", ") || "none"}${l.gatedBy ? ` | Gated: ${l.gatedBy}` : ""}`,
    );
  const detailedNpcs = doc.npcs
    .filter((n) => n.detailState === "detailed")
    .map(
      (n) =>
        `- [NPC ${n.id}] ${n.name} (Act ${n.act}): ${n.role} | Agenda: ${n.agenda ?? n.goal ?? ""} | OperatesAt: ${n.operatesAt ?? ""} | Opposes: ${n.opposes ?? ""}`,
    );
  const detailedClues = doc.discoveries
    .filter((d) => d.detailState === "detailed")
    .map(
      (d) =>
        `- [Clue ${d.id}] ${d.title}: ${d.text} (foundAt: ${d.foundAt.join(", ")}; opens: ${d.opens})`,
    );

  return [
    `TITLE: ${doc.title}`,
    `THROUGHLINE: ${doc.throughline}`,
    `LOCKED TRUTH (DO NOT ALTER):`,
    `- Cold Open: ${doc.lockedTruth.coldOpen}`,
    `- Initial Situation: ${doc.lockedTruth.initialSituation}`,
    `- Primary Objective: ${doc.lockedTruth.primaryObjective}`,
    `- Hidden Truth (GM-only): ${doc.lockedTruth.hiddenTruth}`,
    `- Midpoint Turn: ${doc.lockedTruth.midpointTurn}`,
    ``,
    `ALREADY DETAILED CANON (DO NOT OVERWRITE OR RENAME):`,
    ...(detailedLocs.length ? detailedLocs : ["- (none yet)"]),
    ...detailedNpcs,
    ...detailedClues,
  ].join("\n");
}

function summarizeTargetsAndNeighbors(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
): { targetIds: string[]; summary: string } {
  const targetNodes =
    target.kind === "climax"
      ? []
      : doc.graph.nodes.filter((n) =>
          target.kind === "node"
            ? n.id === target.nodeId && EXPANDABLE_HORIZON_KINDS.has(n.kind)
            : n.act === target.act &&
              n.detailState === "horizon" &&
              EXPANDABLE_HORIZON_KINDS.has(n.kind),
        );
  const targetIds = targetNodes.map((n) => n.id);
  const lines = targetNodes.map((n) => {
    const h = n.horizon;
    const neighbors = doc.graph.edges
      .filter((e) => e.from === n.id || e.to === n.id)
      .map((e) => `${e.from} -[${e.type}]-> ${e.to}`)
      .slice(0, 6)
      .join("; ");
    return `- Node "${n.id}" (${n.kind}, Act ${n.act}, tier: ${n.tier}, title: "${n.title}"): Hook="${h?.hook ?? ""}", Stakes="${h?.stakes ?? ""}", Gate="${h?.gate ?? ""}", Faction="${h?.factionOwner ?? ""}" | Edges: ${neighbors || "none"}`;
  });

  const targetClimaxes =
    target.kind === "climax"
      ? doc.climaxSetPieces.filter((c) => c.id === target.climaxId)
      : target.kind === "act"
        ? doc.climaxSetPieces.filter(
            (c) => c.act === target.act && c.detailState === "horizon",
          )
        : [];
  const targetClimaxIds = new Set(targetClimaxes.map((c) => c.id));
  for (const c of targetClimaxes) {
    lines.push(
      `- Climax "${c.id}" (Act ${c.act}, location: "${c.location}", title: "${c.title}"): Hook="${c.horizon?.hook ?? ""}", Stakes="${c.horizon?.stakes ?? ""}"`,
    );
  }

  const remainingHorizon = [
    ...doc.graph.nodes
      .filter(
        (n) =>
          n.detailState === "horizon" &&
          EXPANDABLE_HORIZON_KINDS.has(n.kind) &&
          !targetIds.includes(n.id),
      )
      .map(
        (n) =>
          `- [Remaining Horizon ${n.id}] Act ${n.act} ${n.kind} "${n.title}": ${n.horizon?.hook ?? ""}`,
      ),
    ...doc.climaxSetPieces
      .filter((c) => c.detailState === "horizon" && !targetClimaxIds.has(c.id))
      .map(
        (c) =>
          `- [Remaining Horizon ${c.id}] Act ${c.act} climax "${c.title}": ${c.horizon?.hook ?? ""}`,
      ),
  ];

  return {
    targetIds,
    summary: [
      `TARGET HORIZON NODE(S) TO EXPAND INTO FULL 4-BEAT TABLE CRAFT:`,
      ...lines,
      ...(remainingHorizon.length
        ? [
            "",
            `REMAINING DOWNSTREAM HORIZON SKETCHES (may adapt hooks if party choices shift stakes):`,
            ...remainingHorizon,
          ]
        : []),
    ].join("\n"),
  };
}

/**
 * Build prompt pair for expanding either a single Horizon Node or an entire Act.
 */
export function buildHorizonExpandPrompt(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  partyChoices?: string,
): { systemInstruction: string; userMessage: string } {
  const cleanChoices = sanitizePartyChoices(partyChoices);
  const { summary } = summarizeTargetsAndNeighbors(doc, target);

  const systemInstruction = `You are a master TTRPG scenario architect expanding prepped Horizon sketches into full 4-beat table craft.
Rules:
1. NEVER alter lockedTruth, throughline, title, or any already-detailed node's canon.
2. Expand ONLY the requested target Horizon node(s) with crisp, playable 4-beat table craft (hazards, leverage, dilemmas, active moves, secrets).
3. Maintain graph playability: every gated location MUST have at least one reachable unlocking discovery BEFORE entering that gated location (zero key-behind-lock softlocks). If party choices destroyed or missed an earlier clue, add a reachable backup discovery or alternate route in "newDiscoveries" / "addEdges".
4. Return ONLY valid JSON matching the requested schema. ${NAME_BAN_PROMPT}`;

  const choicesBlock = cleanChoices
    ? `\nPARTY CHOICES / TABLE EVENTS (user-supplied context; adapt newly detailed cards and downstream horizon hooks around these events, never altering lockedTruth):\n<<<\n${cleanChoices}\n>>>\n`
    : "";

  const userMessage = `${summarizeLockedCanon(doc)}

${summary}
${choicesBlock}
Return ONLY a JSON object with this exact shape (omit empty arrays if unused):
{
  "expandedLocations": [
    { "id": "target node id", "name": "exact name", "description": "1-2 vivid sentences", "hazard": "", "leverage": "", "dilemma": "", "connectsTo": ["Existing location name"], "gatedBy": "" }
  ],
  "expandedNpcs": [
    { "id": "target node id", "name": "exact name", "role": "", "agenda": "", "tactic": "", "goal": "", "secret": "", "leverage": "", "dilemma": "", "operatesAt": "", "opposes": "" }
  ],
  "expandedThreats": [
    { "id": "target node id", "title": "", "text": "1-2 sentences", "escalates": "", "involves": [""] }
  ],
  "expandedDiscoveries": [
    { "id": "target node id", "title": "", "text": "1-2 sentences", "foundAt": ["Reachable location or NPC name"], "opens": "Target location or decision", "involves": [""] }
  ],
  "expandedClimaxes": [
    { "id": "target climax id", "situation": "", "dynamicElements": "", "stakes": "" }
  ],
  "newDiscoveries": [
    { "title": "", "text": "Backup or scoped clue", "foundAt": ["Already-reachable location name"], "opens": "Target location name", "involves": [""] }
  ],
  "addEdges": [
    { "from": "existing node id", "to": "existing node id", "type": "leads_to | holds_clue | requires | opposes | threatens | resolves_to", "label": "" }
  ],
  "updatedHorizonHooks": [
    { "nodeId": "remaining horizon node id", "hook": "", "stakes": "", "gate": "", "factionOwner": "" }
  ],
  "playUpdateSummary": "1 sentence summarizing how this expansion adapted to table choices (or empty if none)."
}`;

  return { systemInstruction, userMessage };
}

/**
 * Targeted single-retry prompt when AI expansion violates graph or naming invariants.
 */
export function buildHorizonRepairPrompt(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  errors: string[],
  rawDraft: string,
): string {
  const targetDesc =
    target.kind === "node"
      ? `node "${target.nodeId}"`
      : target.kind === "climax"
        ? `climax "${target.climaxId}"`
        : `Act ${target.act} horizon nodes`;
  return [
    `Your previous Horizon expansion JSON for ${targetDesc} in "${doc.title}" failed validation:`,
    ...errors.map((e) => `- ${e}`),
    ``,
    `Previous draft:`,
    rawDraft.slice(0, 2000),
    ``,
    `Return ONLY a corrected JSON object fixing every error above while preserving lockedTruth and already-detailed canon.`,
  ].join("\n");
}

/**
 * Validate Horizon-specific stage constraints (Act I detailed + Acts II-IV horizon).
 */
export function checkHorizonCastRequirements(
  locations: Record<string, unknown>[],
  prepMode: AdventurePrepMode,
  scaleProfile: AdventureScaleProfile,
): DraftCheck {
  const hard: string[] = [];
  const soft: string[] = [];
  if (prepMode !== "horizon" || scaleProfile.id === "one-shot") {
    return { hard, soft };
  }
  const hasAct1Detailed = locations.some(
    (l) =>
      (Number(l.act) === 1 || l.isEntry === true) &&
      l.detailState !== "horizon",
  );
  if (!hasAct1Detailed) {
    hard.push(
      "Horizon mode requires at least one detailed Act I entry location.",
    );
  }
  if (
    !locations.some((l) => l.detailState === "horizon") &&
    locations.length >= 2
  ) {
    soft.push(
      'In Horizon mode, mark Acts II-IV locations with detailState: "horizon" and a { hook, stakes } sketch.',
    );
  }
  return { hard, soft };
}
