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
} from "./extract-markdown-sections";
import type {
  CompilableAdventureScenarioDocument,
  CompilableLegacyMarkdownInput,
  CompilableLocationCard,
} from "./types";

function parseSituationTexts(
  situationRaw: string,
  summary: string | undefined,
  content: string | undefined,
): { coldOpen: string; initialSituation: string } {
  const coldOpenMatch = situationRaw.match(
    /^\*\*Cold Open:\*\*\s*(.+?)(?:\n\n|$)/is,
  );
  const coldOpen = coldOpenMatch?.[1]?.trim() ?? "";
  if (coldOpenMatch) {
    return {
      coldOpen,
      // Generated adventures label the GM-only paragraph "**GM Note:**".
      initialSituation:
        situationRaw
          .slice(coldOpenMatch[0].length)
          .trim()
          .replace(/^\*\*GM Note:\*\*\s*/i, "") || coldOpen,
    };
  }
  return {
    coldOpen,
    initialSituation: situationRaw || summary?.trim() || content?.trim() || "",
  };
}

function parseTruthTexts(
  loreSections: Map<string, string>,
  contentSections: Map<string, string>,
): { hiddenTruth: string; midpointTurn: string } {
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

/** Extract a compilable scenario document from Phase 1 or legacy markdown. */
export function extractScenarioFromMarkdown(
  input: CompilableLegacyMarkdownInput,
): CompilableAdventureScenarioDocument | null {
  const title = input.title?.trim() ?? "";
  if (!title) return null;
  const contentSections = parseSections(input.content);
  const loreSections = parseSections(input.lore);
  const situationRaw = findSection(contentSections, ["initial situation"]);
  const objective = findSection(contentSections, [
    "primary objective",
    "objective",
  ]);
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

  const { coldOpen, initialSituation } = parseSituationTexts(
    situationRaw,
    input.summary,
    input.content,
  );
  const { hiddenTruth, midpointTurn } = parseTruthTexts(
    loreSections,
    contentSections,
  );
  const listLines = (kw: readonly string[]) =>
    parseBulletBlocks(findSection(loreSections, kw)).map((b) => b.header);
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
      hiddenTruth,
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
    escalationBeats: buildEscalation(findSection(loreSections, ["escalation"])),
    climaxSetPieces: buildClimaxes(
      findSection(loreSections, ["climax"]) ||
        findSection(contentSections, ["climax"]),
    ),
    complications: listLines(["complications"]),
    rewards: listLines(["rewards"]),
    outcomes: listLines(["outcomes"]),
    hooks: listLines(["hooks"]),
    graph: input.adventureGraph ?? { nodes: [], edges: [] },
    playUpdates: [],
  };
}
