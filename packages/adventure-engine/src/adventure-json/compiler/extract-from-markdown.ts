import {
  buildClimaxes,
  buildDiscoveries,
  buildEscalation,
  buildLocations,
  buildNpcs,
  buildThreats,
  findSection,
  parseBulletBlocks,
  parseSections,
  stripMarkdownTables,
} from "./extract-markdown-sections";
import {
  mergeTopologyFallback,
  parseClockTableFromSection,
  parseRoutesTableFromSection,
} from "./extract-markdown-tables";
import type {
  CompilableAdventureScenarioDocument,
  CompilableLegacyMarkdownInput,
  CompilableLocationCard,
} from "./types";

interface GmBriefingParsed {
  gmNote?: string;
  hiddenTruth?: string;
  villainMotive?: string;
  midpointTurn?: string;
}

const BRIEFING_FIELD_MAP: Record<string, keyof GmBriefingParsed> = {
  "gm note": "gmNote",
  "hidden truth": "hiddenTruth",
  "villain motive": "villainMotive",
  "midpoint turn": "midpointTurn",
};

const BRIEFING_LABEL_RE =
  /(?:^|\n)\s*(?:[-*]\s+)?\*\*(GM Note|Hidden Truth|Villain Motive|Midpoint Turn)(?::\*\*|\*\*:)[ \t]*/gi;

function splitGmBriefing(body: string): GmBriefingParsed {
  const normalized = body.replace(/\r\n/g, "\n").trim();
  if (!normalized) return {};
  const matches = [...normalized.matchAll(BRIEFING_LABEL_RE)];
  if (matches.length === 0) return { hiddenTruth: normalized };

  const result: GmBriefingParsed = {};
  const lead = normalized.slice(0, matches[0]!.index!).trim();
  if (lead) result.hiddenTruth = lead;

  matches.forEach((m, i) => {
    const key = BRIEFING_FIELD_MAP[m[1]!.toLowerCase()];
    const start = m.index! + m[0].length;
    const end = matches[i + 1]?.index ?? normalized.length;
    const value = normalized.slice(start, end).trim();
    if (key && value) result[key] = value;
  });
  return result;
}

function cleanObjectiveProse(rawObjective: string): string {
  const stripped = stripMarkdownTables(rawObjective);
  return stripped
    .replace(
      /(?:^|\n+)\*(?:Fastest route|Quickest way into)\b[^*\n]*\*\s*$/i,
      "",
    )
    .trim();
}

function parseSituationTexts(
  situationRaw: string,
  summary: string | undefined,
  content: string | undefined,
  briefingGmNote?: string,
): { coldOpen: string; initialSituation: string } {
  const coldOpenMatch = situationRaw.match(
    /^\*\*Cold Open:\*\*\s*(.+?)(?:\n\n|$)/is,
  );
  const coldOpen = coldOpenMatch?.[1]?.trim() ?? "";
  if (coldOpenMatch) {
    const inlineGmNote = situationRaw
      .slice(coldOpenMatch[0].length)
      .trim()
      .replace(/^\*\*GM Note:\*\*\s*/i, "");
    return {
      coldOpen,
      // Generated adventures place GM Note in ## GM Briefing (or inline in legacy drafts).
      initialSituation: inlineGmNote || briefingGmNote || coldOpen,
    };
  }
  return {
    coldOpen,
    initialSituation:
      situationRaw ||
      briefingGmNote ||
      summary?.trim() ||
      content?.trim() ||
      "",
  };
}

function parseTruthTexts(
  loreSections: Map<string, string>,
  contentSections: Map<string, string>,
): {
  gmNote?: string;
  hiddenTruth: string;
  villainMotive?: string;
  midpointTurn: string;
} {
  const gmBriefingBody =
    findSection(contentSections, ["gm briefing"]) ||
    findSection(loreSections, ["gm briefing"]);
  if (gmBriefingBody) {
    const parsed = splitGmBriefing(gmBriefingBody);
    return {
      ...(parsed.gmNote ? { gmNote: parsed.gmNote } : {}),
      hiddenTruth: parsed.hiddenTruth ?? "",
      ...(parsed.villainMotive ? { villainMotive: parsed.villainMotive } : {}),
      midpointTurn: parsed.midpointTurn ?? "",
    };
  }

  const truthBody =
    findSection(loreSections, ["hidden truth", "midpoint turn"]) ||
    findSection(contentSections, ["hidden truth", "midpoint turn"]);
  const midpointMatch = truthBody.match(/\*\*Midpoint Turn:\*\*\s*([\s\S]+)$/i);
  return {
    hiddenTruth: midpointMatch
      ? truthBody.slice(0, midpointMatch.index).trim()
      : truthBody.trim(),
    midpointTurn: midpointMatch?.[1]?.trim() ?? "",
  };
}

function wireLinearLocations(
  locations: CompilableLocationCard[],
  hasGraph: boolean,
): void {
  if (hasGraph || locations.length <= 1) return;
  for (let i = 0; i < locations.length - 1; i += 1) {
    if (locations[i]!.connectsTo.length === 0) {
      locations[i] = { ...locations[i]!, connectsTo: [locations[i + 1]!.name] };
    }
  }
}

function findFirstSection(
  primary: Map<string, string>,
  secondary: Map<string, string>,
  keywords: readonly string[],
): string {
  return findSection(primary, keywords) || findSection(secondary, keywords);
}

/** Extract a compilable scenario document from Phase 1 or legacy markdown. */
export function extractScenarioFromMarkdown(
  input: CompilableLegacyMarkdownInput,
): CompilableAdventureScenarioDocument | null {
  const title = input.title?.trim() ?? "";
  if (!title) return null;
  const contentSections = parseSections(input.content);
  const loreSections = parseSections(input.lore);
  const situationRaw = findSection(contentSections, ["initial situation"]);
  const rawObjective = findSection(contentSections, [
    "primary objective",
    "objective",
  ]);
  const { clockSpec, routeSummary } = mergeTopologyFallback(
    parseClockTableFromSection(rawObjective),
    parseRoutesTableFromSection(rawObjective),
    input.adventureTopology,
  );
  const objective = cleanObjectiveProse(rawObjective);
  const locations = buildLocations(
    findSection(contentSections, ["key locations", "locations"]),
    input.adventureGraph,
  );
  if (
    !situationRaw &&
    !objective &&
    locations.length === 0 &&
    !input.content?.trim()
  ) {
    return null;
  }

  const { gmNote, hiddenTruth, villainMotive, midpointTurn } = parseTruthTexts(
    loreSections,
    contentSections,
  );
  const { coldOpen, initialSituation } = parseSituationTexts(
    situationRaw,
    input.summary,
    input.content,
    gmNote,
  );
  const listLines = (kw: readonly string[], primary = loreSections) =>
    parseBulletBlocks(findSection(primary, kw)).map((b) => b.header);
  const hooksBody = findFirstSection(contentSections, loreSections, [
    "adventure hooks",
    "hooks",
  ]);
  wireLinearLocations(locations, Boolean(input.adventureGraph));

  const trimmedSummary = input.summary?.trim() || "";
  return {
    version: 1,
    prepMode: locations.some((l) => l.detailState === "horizon")
      ? "horizon"
      : "full",
    themeId: "workspace",
    genre: input.labels?.[2] || "Tabletop Adventure",
    archetype: input.labels?.[3] || "Scenario",
    scale: "Adventure",
    tone: "",
    title,
    summary: trimmedSummary,
    throughline: objective || trimmedSummary,
    lockedTruth: {
      coldOpen,
      initialSituation,
      primaryObjective: objective || trimmedSummary || title,
      ...(clockSpec ? { clockSpec } : {}),
      ...(routeSummary ? { routeSummary } : {}),
      hiddenTruth,
      ...(villainMotive ? { villainMotive } : {}),
      midpointTurn,
      assets: [],
    },
    locations,
    npcs: buildNpcs(
      findSection(contentSections, ["npcs", "factions"]),
      input.adventureGraph,
    ),
    threats: buildThreats(
      findSection(contentSections, ["threats", "antagonists"]),
    ),
    discoveries: buildDiscoveries(
      findSection(contentSections, ["clues", "discoveries", "secrets"]),
    ),
    escalationBeats: buildEscalation(
      findFirstSection(loreSections, contentSections, ["escalation"]),
    ),
    climaxSetPieces: buildClimaxes(
      findFirstSection(loreSections, contentSections, ["climax"]),
    ),
    complications: listLines(["complications"]),
    rewards: listLines(["rewards"]),
    outcomes: listLines(["outcomes"]),
    hooks: parseBulletBlocks(hooksBody).map((b) => b.header),
    graph: input.adventureGraph ?? { nodes: [], edges: [] },
    playUpdates: [],
  };
}
