/**
 * Shared 4-Beat Table Craft Markdown Renderer for Adventures (Phase 1).
 *
 * Used by local generation, one-pass AI parsing, and the staged pipeline
 * so Markdown formatting and <= 550 char solo-play clamping are never duplicated.
 */

import type { PublicGeneratorOutput } from "../public-generator-types";
import type { AdventureScenarioGraph } from "./adventure-scenario-graph";
import type {
  AdventureHorizonSketch,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";
import { clampSentenceBoundary } from "./adventure-scale";

export interface RenderedLocationInput {
  name: string;
  description: string;
  act?: 1 | 2 | 3 | 4;
  detailState?: "detailed" | "horizon";
  horizon?: AdventureHorizonSketch;
  hazard?: string;
  connectsTo?: string[];
  gatedBy?: string;
  role?: string;
  relation?: string;
  leverage?: string;
  dilemma?: string;
}

export interface RenderedNpcInput {
  name: string;
  role: string;
  act?: 1 | 2 | 3 | 4;
  detailState?: "detailed" | "horizon";
  horizon?: AdventureHorizonSketch;
  agenda?: string;
  tactic?: string;
  operatesAt?: string;
  opposes?: string;
  relation?: string;
  goal?: string;
  secret?: string;
  leverage?: string;
  dilemma?: string;
}

export interface RenderedEscalationBeat {
  phase: string;
  trigger: string;
  consequence: string;
}

export interface RenderedClimaxSetPiece {
  title: string;
  location: string;
  situation: string;
  dynamicElements: string;
  stakes: string;
  act?: 1 | 2 | 3 | 4;
  detailState?: "detailed" | "horizon";
  horizon?: AdventureHorizonSketch;
}

export interface RenderAdventureDocumentInput {
  title: string;
  summary: string;
  genre: string;
  archetype?: string;
  coldOpen?: string;
  initialSituation: string;
  primaryObjective: string;
  hiddenTruth?: string;
  midpointTurn?: string;
  keyLocations: (RenderedLocationInput | string)[];
  npcs: (RenderedNpcInput | string)[];
  threats: string[];
  discoveries: string[];
  escalationBeats?: (RenderedEscalationBeat | string)[];
  climaxSetPieces?: (RenderedClimaxSetPiece | string)[];
  complications: string[];
  rewards: string[];
  outcomes: string[];
  hooks: string[];
  adventureGraph?: AdventureScenarioGraph;
  adventureScenario?: AdventureScenarioDocument;
  playUpdates?: AdventureScenarioDocument["playUpdates"];
  status?: "active" | "draft";
  extraLabels?: string[];
}

function stripEmdashes(text: string): string {
  return text.replace(/\s*—\s*/g, ": ").trim();
}

function formatList(items: string[]): string {
  return items
    .map((item) => {
      const clean = item.trim();
      if (/^-\s*-/.test(clean)) {
        return clean.replace(/^-\s*-+/, "-").trim();
      }
      return clean.startsWith("- ") ? clean : `- ${clean}`;
    })
    .join("\n");
}

function pushLabeledBullets(
  pairs: ReadonlyArray<readonly [string, string | undefined]>,
): string[] {
  const out: string[] = [];
  for (const [label, value] of pairs) {
    if (value && value.trim()) {
      out.push(`  - **${label}:** ${stripEmdashes(value)}`);
    }
  }
  return out;
}

function ensurePeriod(value: string | undefined): string | undefined {
  if (!value || !value.trim()) return undefined;
  const clean = stripEmdashes(value);
  return clean.endsWith(".") ? clean : `${clean}.`;
}

function formatLegacyLocationCard(
  header: string,
  loc: RenderedLocationInput,
): string {
  const bullets = pushLabeledBullets([
    ["Role", loc.role],
    ["Relation", loc.relation],
    ["Leverage", loc.leverage],
    ["Dilemma", loc.dilemma],
  ]);
  return bullets.length > 0 ? `${header}\n${bullets.join("\n")}` : header;
}

function formatFourBeatLocationCard(
  header: string,
  loc: RenderedLocationInput,
): string {
  const baseConnections = loc.connectsTo?.length
    ? loc.connectsTo.map(stripEmdashes).join(", ")
    : loc.relation;
  const gateSuffix = loc.gatedBy
    ? ` (Gated by: ${stripEmdashes(loc.gatedBy)})`
    : "";
  const connections =
    baseConnections || loc.gatedBy
      ? `${baseConnections ? stripEmdashes(baseConnections) : "Local approaches"}${gateSuffix}`
      : undefined;
  const bullets = pushLabeledBullets([
    ["Set-Piece / Hazard", loc.hazard],
    ["Connections", connections],
    ["Leverage", loc.leverage],
    ["Dilemma", loc.dilemma],
  ]);
  return bullets.length > 0 ? `${header}\n${bullets.join("\n")}` : header;
}

function formatHorizonSketchCard(
  name: string,
  act: 1 | 2 | 3 | 4 | undefined,
  summaryText: string,
  horizon: AdventureHorizonSketch | undefined,
): string {
  const actNum = act ?? 2;
  const header = `**[Horizon — Act ${actNum}] ${stripEmdashes(name)}**: ${stripEmdashes(summaryText || `Act ${actNum} Horizon sketch awaiting play expansion.`)}`;
  const bullets = pushLabeledBullets([
    ["Hook", horizon?.hook],
    ["Stakes", horizon?.stakes],
    ["Gate", horizon?.gate],
    ["Faction", horizon?.factionOwner],
  ]);
  return bullets.length > 0 ? `${header}\n${bullets.join("\n")}` : header;
}

function formatLocationCard(loc: RenderedLocationInput | string): string {
  if (typeof loc === "string") return stripEmdashes(loc);
  const name = stripEmdashes(loc.name || "");
  if (loc.detailState === "horizon") {
    return formatHorizonSketchCard(
      name,
      loc.act,
      loc.description || `Act ${loc.act ?? 2} site awaiting play expansion.`,
      loc.horizon,
    );
  }
  const desc = stripEmdashes(loc.description || "");
  const header = name && desc ? `**${name}**: ${desc}` : name || desc;
  const usesFourBeat = Boolean(
    loc.hazard || (loc.connectsTo && loc.connectsTo.length > 0) || loc.gatedBy,
  );
  return usesFourBeat
    ? formatFourBeatLocationCard(header, loc)
    : formatLegacyLocationCard(header, loc);
}

function formatLegacyNpcCard(header: string, npc: RenderedNpcInput): string {
  const bullets = pushLabeledBullets([
    ["Relation", npc.relation],
    ["Wants", ensurePeriod(npc.goal)],
    ["Secret", npc.secret],
    ["Leverage", npc.leverage],
    ["Dilemma", npc.dilemma],
  ]);
  return bullets.length > 0 ? `${header}\n${bullets.join("\n")}` : header;
}

function formatFourBeatNpcCard(header: string, npc: RenderedNpcInput): string {
  const drive = [
    npc.agenda || npc.goal,
    npc.operatesAt ? `Operates at ${stripEmdashes(npc.operatesAt)}` : "",
    npc.opposes ? `Opposes ${stripEmdashes(npc.opposes)}` : "",
  ]
    .filter(Boolean)
    .map((s) => stripEmdashes(s!))
    .join(" | ");
  const secretAndLev = [
    npc.secret ? stripEmdashes(npc.secret) : "",
    npc.leverage ? `Leverage: ${stripEmdashes(npc.leverage)}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
  const bullets = pushLabeledBullets([
    ["Drive & Faction", drive],
    ["Active Move", ensurePeriod(npc.tactic || npc.goal)],
    ["Secret & Leverage", secretAndLev],
    ["Dilemma", npc.dilemma],
  ]);
  return bullets.length > 0 ? `${header}\n${bullets.join("\n")}` : header;
}

function formatNpcCard(npc: RenderedNpcInput | string): string {
  if (typeof npc === "string") return stripEmdashes(npc);
  const name = stripEmdashes(npc.name || "");
  const role = stripEmdashes(npc.role || "");
  if (npc.detailState === "horizon") {
    return formatHorizonSketchCard(
      name,
      npc.act,
      role || `Act ${npc.act ?? 2} faction actor awaiting expansion.`,
      npc.horizon,
    );
  }
  const header = name && role ? `**${name}**: ${role}` : name || role;
  const usesFourBeat = Boolean(
    npc.agenda || npc.tactic || npc.operatesAt || npc.opposes,
  );
  return usesFourBeat
    ? formatFourBeatNpcCard(header, npc)
    : formatLegacyNpcCard(header, npc);
}

function formatSituationBlock(
  coldOpen: string | undefined,
  initialSituation: string,
): string {
  const open = coldOpen?.trim();
  const sit = initialSituation.trim();
  if (!open) return clampSentenceBoundary(sit, 550);
  const prefixed = /^\*\*Cold Open:\*\*/i.test(open)
    ? open
    : `**Cold Open:** ${open}`;
  if (!sit || prefixed.toLowerCase().includes(sit.toLowerCase())) {
    return clampSentenceBoundary(prefixed, 550);
  }
  return clampSentenceBoundary(`${prefixed} ${sit}`, 550);
}

function formatEscalationBeats(
  beats: (RenderedEscalationBeat | string)[],
): string {
  return formatList(
    beats.map((b) => {
      if (typeof b === "string") return b;
      const phase = stripEmdashes(b.phase || "Beat");
      const trigger = stripEmdashes(b.trigger || "");
      const consequence = stripEmdashes(b.consequence || "");
      const body = [trigger, consequence].filter(Boolean).join(" -> ");
      return body ? `**${phase}**: ${body}` : `**${phase}**`;
    }),
  );
}

function formatSingleClimaxPiece(p: RenderedClimaxSetPiece | string): string {
  if (typeof p === "string") return p;
  const title = stripEmdashes(p.title || "Crucible");
  const loc = p.location ? ` (${stripEmdashes(p.location)})` : "";
  if (p.detailState === "horizon") {
    const actNum = p.act ?? 3;
    const header = `**[Horizon — Act ${actNum}] ${title}${loc}**: Awaiting Act ${actNum} play expansion.`;
    const sub = pushLabeledBullets([
      ["Hook", p.horizon?.hook],
      ["Stakes", p.horizon?.stakes],
    ]);
    return sub.length ? `${header}\n${sub.join("\n")}` : header;
  }
  const parts = [
    p.situation ? stripEmdashes(p.situation) : "",
    p.dynamicElements
      ? `Dynamic Element: ${stripEmdashes(p.dynamicElements)}`
      : "",
    p.stakes ? `Stakes: ${stripEmdashes(p.stakes)}` : "",
  ].filter(Boolean);
  return `**${title}${loc}**: ${parts.join(" ")}`;
}

function formatClimaxSetPieces(
  pieces: (RenderedClimaxSetPiece | string)[],
): string {
  return formatList(pieces.map(formatSingleClimaxPiece));
}

function renderContentMarkdown(input: RenderAdventureDocumentInput): string {
  const situationBody = formatSituationBlock(
    input.coldOpen,
    input.initialSituation,
  );
  const objectiveBody = clampSentenceBoundary(input.primaryObjective, 550);
  const locLines = input.keyLocations.map(formatLocationCard).filter(Boolean);
  const npcLines = input.npcs.map(formatNpcCard).filter(Boolean);
  const sec = (title: string, items: string[], trail = "\n") =>
    items.length > 0 ? `## ${title}\n${formatList(items)}${trail}` : "";

  return [
    `## Initial Situation`,
    situationBody,
    ``,
    `## Primary Objective & Pressure`,
    objectiveBody,
    ``,
    sec("Key Locations", locLines),
    sec("Important NPCs & Factions", npcLines),
    sec("Threats & Antagonists", input.threats),
    sec("Clues, Secrets & Discoveries", input.discoveries, ""),
  ]
    .filter(Boolean)
    .join("\n");
}

function renderLoreMarkdown(input: RenderAdventureDocumentInput): string {
  const truth = [
    input.hiddenTruth?.trim() || "",
    input.midpointTurn?.trim()
      ? `**Midpoint Turn:** ${input.midpointTurn.trim()}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const sec = (title: string, items: string[], trail = "\n") =>
    items.length > 0 ? `### ${title}\n${formatList(items)}${trail}` : "";

  const playUpdateLines = (input.playUpdates ?? []).map(
    (u) => `**${stripEmdashes(u.targetLabel)}**: ${stripEmdashes(u.summary)}`,
  );

  return [
    truth ? `### Hidden Truth & Midpoint Turn\n${truth}\n` : "",
    input.escalationBeats?.length
      ? `### Escalation & Act Beats\n${formatEscalationBeats(input.escalationBeats)}\n`
      : "",
    input.climaxSetPieces?.length
      ? `### Climax Crucible\n${formatClimaxSetPieces(input.climaxSetPieces)}\n`
      : "",
    sec("Play Updates & Table Choices", playUpdateLines),
    sec("Complications & Escalating Pressures", input.complications),
    sec("Rewards & Stakes", input.rewards),
    sec("Possible Outcomes", input.outcomes),
    sec("Adventure Hooks", input.hooks, ""),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Render an adventure into the canonical PublicGeneratorOutput shape. */
export function renderAdventureOutput(
  input: RenderAdventureDocumentInput,
): PublicGeneratorOutput {
  const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const labels = [
    "adventure",
    "event",
    slugify(input.genre),
    ...(input.archetype ? [slugify(input.archetype)] : []),
    ...(input.extraLabels ?? []),
  ];

  return {
    type: "note",
    kind: "adventure",
    title: input.title,
    summary: input.summary,
    content: renderContentMarkdown(input),
    lore: renderLoreMarkdown(input),
    labels,
    status: input.status ?? "active",
    ...(input.adventureGraph ? { adventureGraph: input.adventureGraph } : {}),
    ...(input.adventureScenario
      ? { adventureScenario: input.adventureScenario }
      : {}),
  };
}

function formatScenarioCardBullet(
  title: string,
  body: string,
  detailState: "detailed" | "horizon",
  act: 1 | 2 | 3 | 4,
  horizon?: AdventureHorizonSketch,
): string {
  const prefix = detailState === "horizon" ? `[Horizon — Act ${act}] ` : "";
  const cleanTitle = stripEmdashes(title);
  const cleanBody = stripEmdashes(body);
  const base = `**${prefix}${cleanTitle}**: ${cleanBody}`;
  if (detailState !== "horizon" || !horizon) return base;
  const sub = pushLabeledBullets([
    ["Hook", horizon.hook],
    ["Stakes", horizon.stakes],
    ["Gate", horizon.gate],
  ]);
  return sub.length ? `${base}\n${sub.join("\n")}` : base;
}

/**
 * Canonical renderer from a structured AdventureScenarioDocument to PublicGeneratorOutput.
 * Shared across initial generation and every Phase 2 Horizon expansion.
 */
export function renderAdventureScenarioToOutput(
  doc: AdventureScenarioDocument,
): PublicGeneratorOutput {
  return renderAdventureOutput({
    title: doc.title,
    summary: doc.summary,
    genre: doc.genre,
    archetype: doc.archetype,
    coldOpen: doc.lockedTruth.coldOpen,
    initialSituation: doc.lockedTruth.initialSituation,
    primaryObjective: doc.lockedTruth.primaryObjective,
    hiddenTruth: doc.lockedTruth.hiddenTruth,
    midpointTurn: doc.lockedTruth.midpointTurn,
    keyLocations: doc.locations.map((l) => ({
      name: l.name,
      description:
        l.detailState === "horizon"
          ? `Act ${l.act} Horizon site awaiting play expansion.`
          : l.description,
      act: l.act,
      detailState: l.detailState,
      horizon: l.horizon,
      hazard: l.hazard,
      connectsTo: l.connectsTo,
      gatedBy: l.gatedBy,
      role: l.role,
      relation: l.relation,
      leverage: l.leverage,
      dilemma: l.dilemma,
    })),
    npcs: doc.npcs.map((n) => ({
      name: n.name,
      role:
        n.detailState === "horizon"
          ? `${n.role} (Act ${n.act} Horizon)`
          : n.role,
      act: n.act,
      detailState: n.detailState,
      horizon: n.horizon,
      agenda: n.agenda,
      tactic: n.tactic,
      operatesAt: n.operatesAt,
      opposes: n.opposes,
      relation: n.relation,
      goal: n.goal,
      secret: n.secret,
      leverage: n.leverage,
      dilemma: n.dilemma,
    })),
    threats: doc.threats.map((t) =>
      formatScenarioCardBullet(
        t.title,
        t.escalates ? `${t.text} Escalates: ${t.escalates}` : t.text,
        t.detailState,
        t.act,
        t.horizon,
      ),
    ),
    discoveries: doc.discoveries.map((d) =>
      formatScenarioCardBullet(
        d.title,
        d.text,
        d.detailState,
        d.act,
        d.horizon,
      ),
    ),
    escalationBeats: doc.escalationBeats,
    climaxSetPieces: doc.climaxSetPieces,
    complications: doc.complications,
    rewards: doc.rewards,
    outcomes: doc.outcomes,
    hooks: doc.hooks,
    playUpdates: doc.playUpdates,
    adventureGraph: doc.graph,
    adventureScenario: doc,
  });
}
