import { classifyArtworkOutcome } from "./artwork-outcomes";
import { normalizeArtworkCue, isNpcAncestryCue } from "./cues";
import { isCreatureAnchor } from "./creature-cues";
import {
  collectArtworkDemandPayloads,
  type ReadyArtworkCatalogue,
} from "./demand-payload";
import {
  attributeDemand,
  type OriginDemand,
  type ArtworkCatalogueReadiness,
} from "./demand-telemetry";
import { matchArtworkWithEvidence, type ArtworkCues } from "./matching";
import { partitionVisualCues } from "./visual-cues";
import type { ArtworkAsset } from "./catalogue";
import { selectIllustration, type LibrarySubject } from "./library";

export interface GeneratedSubject {
  type: "npc" | "location" | "monster";
  fields: readonly unknown[];
  /** Verify the actual selection locally. Title words never become telemetry cues. */
  display?: { subject: LibrarySubject; theme: string };
}
const genres = {
  fantasy: "fantasy",
  "classic fantasy": "fantasy",
  "dark fantasy": "fantasy",
  "high fantasy": "fantasy",
  "urban fantasy": "fantasy",
  horror: "horror",
  "gothic horror": "horror",
  modern: "contemporary",
  contemporary: "contemporary",
  "sci-fi": "science-fiction",
  "science fiction": "science-fiction",
  "science-fiction": "science-fiction",
  cyberpunk: "cyberpunk",
  "cyberpunk / corporate": "cyberpunk",
  "sci-fi / space opera": "science-fiction",
  "space opera": "science-fiction",
  "space opera resistance": "science-fiction",
  "optimistic exploration sci-fi": "science-fiction",
  "cosmic horror": "horror",
  "vampire / gothic noir": "horror",
  "modern conspiracy": "contemporary",
} as const;
function semanticGenre(value: string) {
  const key = value.trim().toLowerCase();
  return Object.hasOwn(genres, key) ? genres[key as keyof typeof genres] : null;
}
const aliases = new Map([
  ["bartender", "innkeeper"],
  ["inn", "tavern"],
  ["temple & shrine", "temple"],
  ["natural cavern network", "cave"],
  ["abandoned ruins", "ruins"],
  ["natural beast", "beast"],
  ["undead / reanimated", "undead"],
  ["construct / artificial life", "construct"],
  ["aberration / eldritch horror", "aberration"],
]);
function reviewedFields(fields: readonly unknown[]) {
  return fields.slice(0, 24).flatMap((raw) => {
    if (typeof raw !== "string" || raw.length > 48) return [];
    const word = raw.trim().toLowerCase();
    return [aliases.get(word) ?? normalizeArtworkCue(word) ?? word];
  });
}
function hasAnchor(type: GeneratedSubject["type"], cues: readonly string[]) {
  if (type === "monster")
    return cues.some((c) => c !== "creature" && isCreatureAnchor(c));
  if (type === "npc") return cues.some((c) => !isNpcAncestryCue(c));
  return cues.length > 0;
}
// A title can influence the public image. Verify its selection without adding
// title words to the observation or silently substituting a different asset.
function selectedMatch(
  assets: ArtworkAsset[],
  query: ArtworkCues,
  display: GeneratedSubject["display"],
) {
  if (!display) return matchArtworkWithEvidence(assets, query);
  const subject = display.subject;
  if (subject.image || subject.illustrationId || subject.silhouette)
    return undefined;
  const actual = selectIllustration(assets, subject, display.theme);
  if (actual) return matchArtworkWithEvidence([actual], query) ?? undefined;
  return matchArtworkWithEvidence(assets, query) ? undefined : null;
}
function project(
  catalogue: ReadyArtworkCatalogue,
  requestedGenre: NonNullable<ReturnType<typeof semanticGenre>>,
  subject: GeneratedSubject,
  assets: ArtworkAsset[],
) {
  const { type, display } = subject;
  const genre =
    requestedGenre === "cyberpunk" ? "science-fiction" : requestedGenre;
  const cues = partitionVisualCues(type, reviewedFields(subject.fields));
  if (!hasAnchor(type, cues.primaryCues)) return null;
  const query = { type, genre, ...cues };
  const hit = selectedMatch(assets, query, display);
  if (hit === undefined) return null;
  const slot = assessedSlot(query, hit);
  const [base] = collectArtworkDemandPayloads(
    {
      genre,
      place: type === "location" ? slot : null,
      npcs: type === "npc" ? [slot] : [],
      monsters: type === "monster" ? [slot] : [],
    },
    catalogue,
  );
  return base
    ? attributeDemand(base, hit?.asset, {
        origin: "public-generator",
        signalKind: "generated",
        requestedGenre,
      })
    : null;
}

/** One observation per signature. Give each type a turn before filling remaining slots. */
export function generatorDemand(
  catalogue: ArtworkCatalogueReadiness,
  genre: string,
  subjects: readonly GeneratedSubject[],
): OriginDemand[] {
  const requested = semanticGenre(genre);
  if (!requested || catalogue.status !== "ready" || !catalogue.publicAssets)
    return [];
  const assets = Array.from(catalogue.publicAssets.values());
  const rows = new Map<string, OriginDemand>();
  for (const subject of subjects.slice(0, 24)) {
    const row = project(catalogue, requested, subject, assets);
    if (row) rows.set(JSON.stringify(row), row);
  }
  const unique = Array.from(rows.values());
  const first = new Map<string, OriginDemand>();
  for (const row of unique) if (!first.has(row.type)) first.set(row.type, row);
  return [...new Set([...first.values(), ...unique])].slice(0, 3);
}

function assessedSlot(
  query: ReturnType<typeof partitionVisualCues> & {
    type: GeneratedSubject["type"];
    genre: OriginDemand["genre"];
  },
  hit: ReturnType<typeof matchArtworkWithEvidence>,
) {
  const { type } = query;
  const assessment = classifyArtworkOutcome({
    ...query,
    unmapped: false,
    candidateEvidence: hit?.evidence,
    selection: hit
      ? { source: "catalogue", assetType: type, evidence: hit.evidence }
      : { source: "none" },
  });
  return {
    assessment,
    cues: query.primaryCues,
    settingCues: query.settingCues,
    demographicCues: query.demographicCues,
    match: hit?.asset.id ?? null,
  };
}
