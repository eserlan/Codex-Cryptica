/**
 * Countable measures of one generated adventure (#6099). Pure: it reads the
 * finished scenario document and says nothing about whether the writing is
 * good — that is the judge's job (adventure-eval-judge.ts).
 */

import {
  MAX_KEY_TERM_USES,
  overusedTerms,
  repeatedPhrases,
} from "../packages/generator-engine/src/adventure/adventure-writing-rules";
import type { AdventureScenarioDocument } from "../packages/generator-engine/src/adventure/adventure-scenario-types";

export interface AdventureMetrics {
  /** Length of the rendered page, for reading the counts against. */
  words: number;
  /** Words used more often than the writing rules allow. */
  overusedTerms: number;
  /** Uses of the most repeated of those words (0 when none). */
  worstTermCount: number;
  /** Four-word phrases stated in three or more paragraphs. */
  restatedPhrases: number;
  locations: number;
  /** Linked location pairs over possible pairs, 0 to 1. */
  linkDensity: number;
  /** Four or more locations, every one linked to every other. */
  completeGraph: boolean;
  midpointClues: number;
  midpointCluePlaces: number;
  /** At least two midpoint clues, found at two different places. */
  midpointEarned: boolean;
  /** Distinct places the party can reach the climax from. */
  climaxRoutes: number;
  hasClock: boolean;
  /** The clock gives a count, a duration or a named time. */
  clockCounted: boolean;
  /** The adventure's structural shape, for measuring variety. */
  shape: string;
}

const present = (values: (string | undefined)[]): string[] =>
  values.filter((v): v is string => Boolean(v?.trim()));

/** The page a GM reads, one string per paragraph or list line. */
export const paragraphs = (rendered: string): string[] =>
  rendered.split(/\n+/).filter((line) => line.trim() && !line.startsWith("#"));

const key = (name: string | undefined) => (name ?? "").trim().toLowerCase();

/** Undirected links between locations, as index pairs "i-j". */
function locationLinks(doc: AdventureScenarioDocument): Set<string> {
  const index = new Map(doc.locations.map((l, i) => [key(l.name), i]));
  const links = new Set<string>();
  doc.locations.forEach((location, i) => {
    for (const target of location.connectsTo) {
      const j = index.get(key(target));
      if (j === undefined || j === i) continue;
      links.add(`${Math.min(i, j)}-${Math.max(i, j)}`);
    }
  });
  return links;
}

/** Indices of the locations linked to the one at `at`. */
function linkedTo(at: number, links: ReadonlySet<string>): number[] {
  return [...links].flatMap((link) => {
    const [a, b] = link.split("-").map(Number) as [number, number];
    if (a === at) return [b];
    return b === at ? [a] : [];
  });
}

/** Places where a discovery opening `place` is found. */
function clueSources(doc: AdventureScenarioDocument, place: string): string[] {
  return doc.discoveries
    .filter((d) => key(d.opens) === place)
    .flatMap((d) => d.foundAt.map(key));
}

/** Places that lead into the climax, by a link or by a discovery. */
function climaxSources(
  doc: AdventureScenarioDocument,
  links: ReadonlySet<string>,
): Set<string> {
  const climax = key(doc.climaxSetPieces[0]?.location);
  if (!climax) return new Set();
  const at = doc.locations.findIndex((l) => key(l.name) === climax);
  const linked = linkedTo(at, links).map((i) => key(doc.locations[i]?.name));
  return new Set(
    [...linked, ...clueSources(doc, climax)].filter(
      (from) => from && from !== climax,
    ),
  );
}

const NUMBER =
  "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty[\\w-]*|thirty|forty[\\w-]*|a few|half an?)";
const UNIT =
  "(?:hours?|days?|minutes?|nights?|weeks?|months?|stages?|turns?|rounds?|watch(?:es)?|bells?|tides?|cycles?|sessions?)";
const COUNTED = new RegExp(
  `\\b${NUMBER}\\b(?:[\\s-]+(?!of\\b)[\\w'’]+){0,2}?[\\s-]+${UNIT}\\b`,
  "i",
);
const NAMED_TIME =
  /\b(?:before|by|until|at|on)\s+(?:the\s+)?(?:next\s+)?(?:dawn|dusk|midnight|noon|sunrise|sunset|nightfall|daybreak|first light|solstice|equinox|eclipse|high tide|full moon|new moon)\b/i;
const PRESSURE =
  /\b(?:before|until|within|deadline|clock|timer|countdown|running out|each stage)\b/i;

export function readClock(objective: string) {
  const clockCounted = COUNTED.test(objective) || NAMED_TIME.test(objective);
  return {
    hasClock: clockCounted || PRESSURE.test(objective),
    clockCounted,
  };
}

function measureProse(rendered: string) {
  const prose = paragraphs(rendered);
  const overused = overusedTerms(prose, MAX_KEY_TERM_USES, 1000);
  return {
    words: rendered.split(/\s+/).filter(Boolean).length,
    overusedTerms: overused.length,
    worstTermCount: overused[0]?.count ?? 0,
    restatedPhrases: repeatedPhrases(prose, 3, 1000).length,
  };
}

function measureMidpoint(doc: AdventureScenarioDocument) {
  const clues = doc.discoveries.filter((d) => d.foreshadowsMidpoint);
  const places = new Set(present(clues.flatMap((d) => d.foundAt.map(key))))
    .size;
  return {
    midpointClues: clues.length,
    midpointCluePlaces: places,
    midpointEarned: clues.length >= 2 && places >= 2,
  };
}

function measureGeography(doc: AdventureScenarioDocument) {
  const links = locationLinks(doc);
  const n = doc.locations.length;
  const possible = (n * (n - 1)) / 2;
  const climaxRoutes = climaxSources(doc, links).size;
  const degrees = doc.locations.map((_, i) => linkedTo(i, links).length);
  const gated = doc.locations.filter((l) => l.gatedBy?.trim()).length;
  return {
    locations: n,
    linkDensity: possible ? links.size / possible : 0,
    completeGraph: n >= 4 && links.size === possible,
    climaxRoutes,
    shape: `L${n} E${links.size} d${degrees.sort().join("")} g${gated} c${climaxRoutes}`,
  };
}

/** Prose is measured on the rendered page; structure on the document. */
export function measureAdventure(
  doc: AdventureScenarioDocument,
  rendered: string,
): AdventureMetrics {
  return {
    ...measureProse(rendered),
    ...measureGeography(doc),
    ...measureMidpoint(doc),
    ...readClock(doc.lockedTruth.primaryObjective),
  };
}
