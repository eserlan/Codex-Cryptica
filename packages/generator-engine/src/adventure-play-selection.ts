import { type IdGenerator, systemIdGenerator } from "@codex/runtime";
import { GM_NOTE_LABEL } from "./adventure/adventure-local-renderer";
import { clampSentenceBoundary } from "./adventure/adventure-scale";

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
  const primaryObjective = findSection(contentSections, [
    "primary objective",
    "objective",
  ]);

  if (!initialSituation || !primaryObjective) {
    throw new AdventureSelectionError("missing-player-section");
  }

  const threats = findSection(contentSections, ["threats", "antagonists"]);
  const discoveries = findSection(contentSections, [
    "clues",
    "secrets",
    "discoveries",
  ]);
  const hiddenTruthSection =
    findSection(loreSections, ["hidden truth", "midpoint turn"]) ??
    findSection(contentSections, ["hidden truth", "midpoint turn"]);
  const climaxSection =
    findSection(loreSections, ["climax crucible", "climax"]) ??
    findSection(contentSections, ["climax crucible", "climax"]);
  const complications = findSection(loreSections, ["complications"]);
  const rewards = findSection(loreSections, ["rewards", "stakes"]);
  const outcomes = findSection(loreSections, ["outcomes"]);

  if (!threats || !outcomes) {
    throw new AdventureSelectionError("missing-gm-section");
  }

  const keyLocationsBody = findSection(contentSections, [
    "key locations",
    "locations",
  ]);
  const startingLocations = extractTopLevelBullets(keyLocationsBody);

  const npcsBody = findSection(contentSections, ["npcs", "factions"]);
  const npcsAndFactions = extractItemsOrLines(npcsBody);

  const truthParts = [
    hiddenTruthSection
      ? `Hidden Truth & Midpoint Turn: ${hiddenTruthSection.trim()}`
      : "",
    gmNote,
    `Threats: ${threats.trim()}`,
    discoveries ? `Discoveries: ${discoveries.trim()}` : "",
    complications ? `Complications: ${complications.trim()}` : "",
  ].filter(Boolean);
  const truth = clampText(truthParts.join("\n\n"), 600);

  const investigatedParts = [
    `Possible Outcomes: ${outcomes.trim()}`,
    climaxSection ? `Climax Crucible: ${climaxSection.trim()}` : "",
    rewards ? `Rewards & Stakes: ${rewards.trim()}` : "",
  ].filter(Boolean);
  const ifInvestigated = clampText(investigatedParts.join("\n\n"), 600);

  const resolvedManualId = manualId ?? idGenerator.uuid();

  return {
    origin: {
      kind: "manual",
      manualId: resolvedManualId,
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
