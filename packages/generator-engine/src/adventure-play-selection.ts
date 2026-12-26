import { type IdGenerator, systemIdGenerator } from "@codex/runtime";
import { GM_NOTE_LABEL } from "./adventure/adventure-local-renderer";
import { clampSentenceBoundary } from "./adventure/adventure-scale";
import {
  splitGmBriefingSection,
  stripMarkdownTables,
} from "./adventure/adventure-topology-tables";

export interface SelectedAdventureForPlay {
  origin: {
    kind: "manual";
    manualId: string;
    sourceRecordId?: string;
  };
  playerVisible: {
    title: string;
    openingSituation: string;
    primaryObjective: string;
    startingLocations: string[];
  };
  gmOnly: {
    truth: string;
    ifInvestigated: string;
    npcsAndFactions: string[];
  };
}

export class AdventureSelectionError extends Error {
  constructor(
    readonly reason:
      | "invalid-adventure-draft"
      | "missing-player-section"
      | "missing-gm-section",
  ) {
    super("Cannot select this adventure: " + reason);
    this.name = "AdventureSelectionError";
  }
}

function clampText(value: string, maxLength = 600): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return trimmed.slice(0, maxLength - 1).trimEnd() + "…";
}

function parseMarkdownSections(markdown: string): Map<string, string> {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const headingRegex = /^#{1,3}\s+(.+)$/gm;
  const matches = [...normalized.matchAll(headingRegex)];
  const sections = new Map<string, string>();

  for (let i = 0; i < matches.length; i++) {
    const match = matches[i]!;
    const name = match[1]!.trim().toLowerCase();
    const start = match.index! + match[0].length;
    const end = matches[i + 1]?.index ?? normalized.length;
    const body = normalized
      .slice(start, end)
      .replace(/^(?:[ \t]*\n)+/, "")
      .trimEnd();
    sections.set(name, body);
  }

  return sections;
}

function findSection(
  sections: Map<string, string>,
  keywords: readonly string[],
): string | undefined {
  for (const [name, body] of sections.entries()) {
    if (keywords.some((kw) => name.includes(kw))) {
      return body;
    }
  }
  return undefined;
}

function extractLines(
  body: string | undefined,
  topLevelOnly: boolean,
): string[] {
  if (!body) return [];
  const normalized = body.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const bulletLines = (topLevelOnly ? lines : lines.map((line) => line.trim()))
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, "").trim())
    .filter(Boolean);

  if (bulletLines.length > 0 || topLevelOnly) return bulletLines;

  return lines.map((line) => line.trim()).filter(Boolean);
}

/**
 * Extract only top-level markdown bullets (zero leading indentation) so
 * indented GM sub-bullets (`  - **Leverage:**`, `  - **Dilemma:**`, etc.)
 * never leak into player-visible location lists.
 */
function extractTopLevelBullets(body: string | undefined): string[] {
  return extractLines(body, true);
}

function extractItemsOrLines(body: string | undefined): string[] {
  return extractLines(body, false);
}

/** Players only get the read-aloud opening; the GM's note after it stays GM-only. */
function splitSituation(sections: Map<string, string>) {
  const section = findSection(sections, ["initial situation"]) ?? "";
  const at = section.indexOf(GM_NOTE_LABEL);
  if (at < 0) return { initialSituation: section.trim(), gmNote: "" };
  return {
    initialSituation: section.slice(0, at).trim(),
    gmNote: `GM Note: ${section.slice(at + GM_NOTE_LABEL.length).trim()}`,
  };
}

function resolveTruthLead(
  contentSections: Map<string, string>,
  loreSections: Map<string, string>,
  gmNote: string,
): { leadParts: string[]; resolvedGmNote: string } {
  const gmBriefingSection =
    findSection(contentSections, ["gm briefing"]) ??
    findSection(loreSections, ["gm briefing"]);
  if (gmBriefingSection) {
    const briefing = splitGmBriefingSection(gmBriefingSection);
    const resolvedGmNote =
      gmNote || (briefing.gmNote ? `GM Note: ${briefing.gmNote}` : "");
    return {
      resolvedGmNote,
      leadParts: [
        briefing.hiddenTruth ? `Hidden Truth: ${briefing.hiddenTruth}` : "",
        briefing.villainMotive
          ? `Villain Motive: ${briefing.villainMotive}`
          : "",
        briefing.midpointTurn ? `Midpoint Turn: ${briefing.midpointTurn}` : "",
      ],
    };
  }
  const hiddenTruthSection =
    findSection(loreSections, ["hidden truth", "midpoint turn"]) ??
    findSection(contentSections, ["hidden truth", "midpoint turn"]);
  return {
    resolvedGmNote: gmNote,
    leadParts: [
      hiddenTruthSection
        ? `Hidden Truth & Midpoint Turn: ${hiddenTruthSection.trim()}`
        : "",
    ],
  };
}

function buildGmTruthText(params: {
  contentSections: Map<string, string>;
  loreSections: Map<string, string>;
  gmNote: string;
  threats: string;
  discoveries?: string;
  complications?: string;
}): string {
  const { leadParts, resolvedGmNote } = resolveTruthLead(
    params.contentSections,
    params.loreSections,
    params.gmNote,
  );
  const truthParts = [
    ...leadParts,
    resolvedGmNote,
    `Threats: ${params.threats.trim()}`,
    params.discoveries ? `Discoveries: ${params.discoveries.trim()}` : "",
    params.complications ? `Complications: ${params.complications.trim()}` : "",
  ].filter(Boolean);

  return clampText(truthParts.join("\n\n"), 600);
}

export function selectAdventureForPlay(
  draft: {
    title?: string;
    summary?: string;
    content?: string;
    lore?: string;
  },
  sourceRecordId?: string,
  manualId?: string,
  idGenerator: IdGenerator = systemIdGenerator,
): SelectedAdventureForPlay {
  if (
    !draft ||
    typeof draft.title !== "string" ||
    !draft.title.trim() ||
    typeof draft.content !== "string" ||
    typeof draft.lore !== "string"
  ) {
    throw new AdventureSelectionError("invalid-adventure-draft");
  }

  const contentSections = parseMarkdownSections(draft.content);
  const loreSections = parseMarkdownSections(draft.lore);

  const { initialSituation, gmNote } = splitSituation(contentSections);
  const rawPrimaryObjective = findSection(contentSections, [
    "primary objective",
    "objective",
  ]);

  if (!initialSituation || !rawPrimaryObjective) {
    throw new AdventureSelectionError("missing-player-section");
  }
  const primaryObjective =
    stripMarkdownTables(rawPrimaryObjective).trim() ||
    rawPrimaryObjective.trim();

  const threats = findSection(contentSections, ["threats", "antagonists"]);
  const discoveries = findSection(contentSections, [
    "clues",
    "secrets",
    "discoveries",
  ]);
  const climaxSection =
    findSection(loreSections, ["climax crucible", "climax"]) ??
    findSection(contentSections, ["climax crucible", "climax"]);
  const complications = findSection(loreSections, ["complications"]);
  const rewards = findSection(loreSections, ["rewards", "stakes"]);
  const outcomes = findSection(loreSections, ["outcomes"]);

  if (!threats || !outcomes) {
    throw new AdventureSelectionError("missing-gm-section");
  }

  const startingLocations = extractTopLevelBullets(
    findSection(contentSections, ["key locations", "locations"]),
  );
  const npcsAndFactions = extractItemsOrLines(
    findSection(contentSections, ["npcs", "factions"]),
  );

  const truth = buildGmTruthText({
    contentSections,
    loreSections,
    gmNote,
    threats,
    discoveries,
    complications,
  });

  const investigatedParts = [
    `Possible Outcomes: ${outcomes.trim()}`,
    climaxSection ? `Climax Crucible: ${climaxSection.trim()}` : "",
    rewards ? `Rewards & Stakes: ${rewards.trim()}` : "",
  ].filter(Boolean);
  const ifInvestigated = clampText(investigatedParts.join("\n\n"), 600);

  return {
    origin: {
      kind: "manual",
      manualId: manualId ?? idGenerator.uuid(),
      ...(sourceRecordId ? { sourceRecordId } : {}),
    },
    playerVisible: {
      title: clampText(draft.title),
      openingSituation: clampSentenceBoundary(initialSituation, 600),
      primaryObjective: clampSentenceBoundary(primaryObjective, 600),
      startingLocations,
    },
    gmOnly: {
      truth,
      ifInvestigated,
      npcsAndFactions,
    },
  };
}
