/**
 * Shared 4-Beat Table Craft Markdown Renderer for Adventures (Phase 1).
 *
 * Used by local generation, one-pass AI parsing, and the staged pipeline
 * so Markdown formatting is never duplicated.
 */

import type { PublicGeneratorOutput } from "../public-generator-types";
import type { AdventureScenarioGraph } from "./adventure-scenario-graph";
import type {
  AdventureClockSpec,
  AdventureHorizonSketch,
  AdventureRouteSummary,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";
import {
  type DiscoveryTableRow,
  renderClockTable,
  renderDiscoveryTable,
  renderRoutesTable,
} from "./adventure-topology-tables";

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
  /** Code-built travel times (#6149), shown under the objective. */
  routes?: string;
  /** How the countdown runs, from the structure's clock (#6188). */
  clock?: string;
  clockSpec?: AdventureClockSpec;
  routeSummary?: AdventureRouteSummary;
  hiddenTruth?: string;
  villainMotive?: string;
  midpointTurn?: string;
  keyLocations: (RenderedLocationInput | string)[];
  npcs: (RenderedNpcInput | string)[];
  threats: string[];
  discoveries: string[];
  discoveryRows?: DiscoveryTableRow[];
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

/**
 * Where one sentence ends and the next starts. A stop before a dash or a
 * lower-case word is inside the sentence, and so is the one in "St. Orlen".
 */
const SENTENCE_BREAK =
  /(\n+|(?<!\b(?:St|Mr|Mrs|Ms|Dr))[.!?]["'”’)*]*\s+(?=["'“‘(*]*[\p{Lu}\d]))/u;

/**
 * A pair of dashes in one sentence marks an aside, which reads with commas:
 * "a town — and its mayor — easier" is not "a town: and its mayor: easier".
 * A bold label, or the first of three dashes, still introduces what follows.
 */
function dashPairsToCommas(sentence: string): string {
  const parts = sentence.split(/\s*—\s*/);
  if (parts.length < 3 || parts.some((part) => !part.trim())) return sentence;
  const hasLead = parts.length % 2 === 0 || parts[0]!.endsWith("**");
  const lead = hasLead ? `${parts.shift()}: ` : "";
  return lead + parts.join(parts.length === 2 ? ": " : ", ");
}

export function stripAdventureEmdashes(text: string): string {
  return text
    .split(SENTENCE_BREAK)
    .map(dashPairsToCommas)
    .join("")
    .replace(/\s*—\s*/g, ": ")
    .trim();
}
const stripEmdashes = stripAdventureEmdashes;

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
  const bullets = pushLabeledBullets([
    ["Set-Piece / Hazard", loc.hazard],
    // The lock is on the way in to this place, not on its connections. The
    // adventure compiler (extract-markdown-sections.ts) reads this line back.
    [
      "Way In",
      loc.gatedBy ? `Locked; needs ${stripEmdashes(loc.gatedBy)}` : undefined,
    ],
    [
      "Connections",
      baseConnections ? stripEmdashes(baseConnections) : undefined,
    ],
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
  const bullets = pushLabeledBullets([
    ["Drive & Faction", drive],
    ["Active Move", ensurePeriod(npc.tactic || npc.goal)],
    ["Secret", npc.secret],
    ["Leverage", npc.leverage],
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

/** Label of the GM-only paragraph that follows the read-aloud cold open. */
export const GM_NOTE_LABEL = "**GM Note:**";

function formatSituationBlock(
  coldOpen: string | undefined,
  initialSituation: string,
): string {
  const open = coldOpen?.trim();
  const sit = initialSituation.trim();
  if (!open) return sit;
  return /^\*\*Cold Open:\*\*/i.test(open) ? open : `**Cold Open:** ${open}`;
}

function formatGmBriefingBlock(input: RenderAdventureDocumentInput): string {
  const open = input.coldOpen?.trim();
  const sit = input.initialSituation.trim();
  const parts: string[] = [];
  if (open && sit && !open.toLowerCase().includes(sit.toLowerCase())) {
    parts.push(`${GM_NOTE_LABEL} ${sit}`);
  }
  if (input.hiddenTruth?.trim()) {
    parts.push(`**Hidden Truth:** ${input.hiddenTruth.trim()}`);
  }
  if (input.villainMotive?.trim()) {
    parts.push(`**Villain Motive:** ${input.villainMotive.trim()}`);
  }
  if (input.midpointTurn?.trim()) {
    parts.push(`**Midpoint Turn:** ${input.midpointTurn.trim()}`);
  }
  return parts.length > 0 ? `## GM Briefing\n${parts.join("\n\n")}\n` : "";
}

function formatObjectiveBody(input: RenderAdventureDocumentInput): string {
  const objective = input.primaryObjective.trim();
  const clockBlock = input.clockSpec
    ? renderClockTable(input.clockSpec)
    : input.clock?.trim()
      ? `**Clock:** ${input.clock.trim()}`
      : "";
  const routesBlock = input.routeSummary
    ? renderRoutesTable(input.routeSummary)
    : input.routes?.trim()
      ? `**Routes:** ${input.routes.trim()}`
      : "";
  return [objective, clockBlock, routesBlock].filter(Boolean).join("\n\n");
}

function formatDiscoveriesSection(
  discoveries: string[],
  discoveryRows?: DiscoveryTableRow[],
): string {
  const table = discoveryRows?.length
    ? renderDiscoveryTable(discoveryRows)
    : "";
  const bullets = discoveries.length > 0 ? formatList(discoveries) : "";
  const body = [table, bullets].filter(Boolean).join("\n\n");
  return body ? `## Clues, Secrets & Discoveries\n${body}` : "";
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

export function formatSingleClimaxPiece(
  p: RenderedClimaxSetPiece | string,
): string {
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
  const objectiveBody = formatObjectiveBody(input);
  const gmBriefing = formatGmBriefingBlock(input);
  const locLines = input.keyLocations.map(formatLocationCard).filter(Boolean);
  const npcLines = input.npcs.map(formatNpcCard).filter(Boolean);
  const discoveriesSection = formatDiscoveriesSection(
    input.discoveries,
    input.discoveryRows,
  );
  const sec = (title: string, items: string[], trail = "\n") =>
    items.length > 0 ? `## ${title}\n${formatList(items)}${trail}` : "";

  return [
    `## Initial Situation`,
    situationBody,
    ``,
    `## Primary Objective & Pressure`,
    objectiveBody,
    ``,
    sec("Adventure Hooks", input.hooks),
    gmBriefing,
    sec("Key Locations", locLines),
    sec("Important NPCs & Factions", npcLines),
    sec("Threats & Antagonists", input.threats),
    discoveriesSection,
  ]
    .filter(Boolean)
    .join("\n");
}

function renderLoreMarkdown(input: RenderAdventureDocumentInput): string {
  const sec = (title: string, items: string[], trail = "\n") =>
    items.length > 0 ? `### ${title}\n${formatList(items)}${trail}` : "";

  const playUpdateLines = (input.playUpdates ?? []).map(
    (u) => `**${stripEmdashes(u.targetLabel)}**: ${stripEmdashes(u.summary)}`,
  );

  return [
    input.escalationBeats?.length
      ? `### Escalation & Act Beats\n${formatEscalationBeats(input.escalationBeats)}\n`
      : "",
    input.climaxSetPieces?.length
      ? `### Climax Crucible\n${formatClimaxSetPieces(input.climaxSetPieces)}\n`
      : "",
    sec("Play Updates & Table Choices", playUpdateLines),
    sec("Complications & Escalating Pressures", input.complications),
    sec("Rewards & Stakes", input.rewards),
    sec("Possible Outcomes", input.outcomes, ""),
  ]
    .filter(Boolean)
    .join("\n")
    .trimEnd();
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
