#!/usr/bin/env bun
/**
 * Harvests privacy-safe artwork cue tuples from exported Solo Adventure Mode
 * diagnostic snapshots (e.g. from adventure-review-capture) and optionally posts
 * them to `POST /api/artwork-demand` on oracle-proxy.
 *
 * Usage:
 *   bun scripts/harvest-adventure-cues.ts <snapshot.json> [...more.json] [--post <oracle-proxy-url>]
 */
import { readFile } from "node:fs/promises";
import {
  CUE_SYNONYMS,
  isArtworkCue,
  extractVisualCueTokens,
  partitionVisualCues,
  projectPersonVisualCues,
  projectCreatureSubject,
  isNonPresentCharacterFact,
  normalizeCreatureCue,
  type VisualCharacterSubject,
  currentVisualContextCues,
  applyCurrentVisualContext,
  isTransientArtworkCue,
  type TypedVisualCues,
  matchArtwork,
  normalizeArtworkCues,
} from "../packages/adventure-artwork-engine/src/index";
import {
  type ArtworkDemandGenre,
  publicArtworkIds,
  publicDemandCues,
  validPublicDemandSelection,
} from "../packages/adventure-artwork-engine/src/demand-telemetry";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";

const PUBLIC_ARTWORK_IDS = publicArtworkIds(seedArtwork);

interface PlaceEntry {
  id: string;
  name: string;
  cues?: string[];
}

interface CharacterEntry {
  id: string;
  placeId?: string;
  sourceRecordId?: string;
  personId?: string;
  visualSubject?: VisualCharacterSubject;
  text: string;
  cues?: string[];
}

export interface DiagnosticSnapshot {
  state?: {
    places?: PlaceEntry[];
    currentPlaceId?: string | null;
    visibleState?: {
      situation?: CharacterEntry;
      location?: CharacterEntry;
      activeCharacters?: CharacterEntry[];
    };
  };
}

export interface HarvestedDemand {
  type: "location" | "npc" | "scene" | "atmosphere" | "monster";
  genre: ArtworkDemandGenre;
  knownCues: string[];
  unmappedCues: string[];
  demographicCues: string[];
  matchedAssetId: string | null;
}

const SAFE_RAW_CUE = /^[a-z0-9]+(?:[ -][a-z0-9]+)*$/;

function isReviewedCue(cue: string): boolean {
  return (
    isArtworkCue(CUE_SYNONYMS[cue] ?? cue) ||
    normalizeCreatureCue(cue).length > 0
  );
}

function isUnmappedCue(cue: string): boolean {
  return SAFE_RAW_CUE.test(cue) && cue.length <= 32 && !isReviewedCue(cue);
}

function containsPrivateText(
  cue: string,
  privateText: readonly string[],
): boolean {
  const normalizedCue = cue.replace(/[^a-z0-9]+/g, " ").trim();
  if (!normalizedCue) return true;
  return privateText.some((text) => {
    const normalizedText = text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    return ` ${normalizedText} `.includes(` ${normalizedCue} `);
  });
}

function collectUnmapped(
  rawCues: readonly string[] = [],
  privateText: readonly string[] = [],
): string[] {
  const normalized = rawCues.map((raw) =>
    raw.trim().toLowerCase().replace(/\s+/g, " "),
  );
  return [
    ...new Set(
      normalized.filter(
        (cue) => isUnmappedCue(cue) && !containsPrivateText(cue, privateText),
      ),
    ),
  ].sort();
}

function matchPlaceId(
  knownCues: readonly string[],
  genre: ArtworkDemandGenre,
): string | null {
  if (knownCues.length === 0) return null;
  const asset = matchArtwork(seedArtwork, {
    type: "location",
    genre,
    primaryCues: knownCues,
  });
  return asset ? asset.id : null;
}

function harvestPlace(
  place: PlaceEntry,
  genre: ArtworkDemandGenre,
  context?: readonly string[],
): HarvestedDemand | null {
  const rawCues = place.cues ?? [];
  const knownCues = normalizeArtworkCues(
    applyCurrentVisualContext(
      extractVisualCueTokens([...rawCues, place.name]),
      context?.filter(isTransientArtworkCue),
    ),
  ).sort();
  const unmappedCues = collectUnmapped(rawCues, [place.name]);
  if (knownCues.length + unmappedCues.length === 0) return null;

  return {
    type: "location",
    genre,
    knownCues,
    unmappedCues,
    demographicCues: [],
    matchedAssetId: matchPlaceId(knownCues, genre),
  };
}

function matchNpcId(
  genre: ArtworkDemandGenre,
  typed: TypedVisualCues,
): string | null {
  return (
    matchArtwork(seedArtwork, { type: "npc", genre, ...typed })?.id ?? null
  );
}

function matchNpcId(
  genre: ArtworkDemandGenre,
  typed: TypedVisualCues,
): string | null {
  return (
    matchArtwork(seedArtwork, { type: "npc", genre, ...typed })?.id ?? null
  );
}

function harvestCharacter(
  facts: readonly CharacterEntry[],
  genre: ArtworkDemandGenre,
): HarvestedDemand | null {
  const category = projectCreatureSubject(facts);
  if (category.kind === "absent") return null;
  const raw = facts.flatMap((fact) => fact.cues ?? []);
  const texts = facts.map((fact) => fact.text);
  const unmappedCues = collectUnmapped(raw, texts);
  if (category.kind === "monster")
    return {
      type: "monster",
      genre,
      knownCues: category.cues.toSorted(),
      unmappedCues,
      demographicCues: [],
      matchedAssetId: null,
    };
  const typed = projectPersonVisualCues({ facts: texts, structuredCues: raw });
  const knownCues = typed.primaryCues.toSorted();
  const demographicCues = typed.demographicCues.toSorted();
  if (knownCues.length + unmappedCues.length + demographicCues.length === 0)
    return null;
  return {
    type: "npc",
    genre,
    knownCues,
    unmappedCues,
    demographicCues,
    matchedAssetId: matchNpcId(genre, typed),
  };
}

function harvestAtmosphere(
  place: PlaceEntry,
  genre: ArtworkDemandGenre,
  context?: readonly string[],
): HarvestedDemand | null {
  const typed = partitionVisualCues(
    "atmosphere",
    applyCurrentVisualContext(
      extractVisualCueTokens([...(place.cues ?? []), place.name]),
      context,
    ),
  );
  const atmoCues = typed.primaryCues;
  if (atmoCues.length === 0) return null;
  const asset = matchArtwork(seedArtwork, {
    type: "atmosphere",
    genre,
    ...typed,
  });
  return {
    type: "atmosphere",
    genre,
    knownCues: atmoCues.sort(),
    unmappedCues: [],
    demographicCues: [],
    matchedAssetId: asset ? asset.id : null,
  };
}

function harvestScene(
  situation: CharacterEntry | undefined,
  place: PlaceEntry | undefined,
  genre: ArtworkDemandGenre,
  context?: readonly string[],
): HarvestedDemand | null {
  if (!situation?.text) return null;
  const knownCues = collectSceneKnownCues(situation, place, context);
  const unmappedCues = collectSceneUnmappedCues(situation, place);
  if (knownCues.length + unmappedCues.length === 0) return null;

  return {
    type: "scene",
    genre,
    knownCues,
    unmappedCues,
    demographicCues: [],
    matchedAssetId: matchSceneId(knownCues, genre),
  };
}

function collectSceneKnownCues(
  situation: CharacterEntry,
  place: PlaceEntry | undefined,
  context: readonly string[] | undefined,
): string[] {
  return normalizeArtworkCues(
    applyCurrentVisualContext(
      extractVisualCueTokens([
        situation.text,
        ...readCues(placeCues(place)),
        place?.name,
      ]),
      context,
    ),
  ).sort();
}

function readCues(cues: readonly string[] | undefined): readonly string[] {
  return cues ?? [];
}

function placeCues(
  place: PlaceEntry | undefined,
): readonly string[] | undefined {
  return place?.cues;
}

function placeName(place: PlaceEntry | undefined): string {
  return place?.name ?? "";
}

function collectSceneUnmappedCues(
  situation: CharacterEntry,
  place: PlaceEntry | undefined,
): string[] {
  return collectUnmapped(readCues(placeCues(place)), [
    placeName(place),
    situation.text,
  ]);
}

function matchSceneId(
  knownCues: readonly string[],
  genre: ArtworkDemandGenre,
): string | null {
  if (knownCues.length === 0) return null;
  const asset = matchArtwork(seedArtwork, {
    type: "scene",
    genre,
    primaryCues: knownCues,
  });
  return asset ? asset.id : null;
}

function historicalSubjectKey(fact: CharacterEntry): string {
  return fact.sourceRecordId
    ? `entity:${fact.sourceRecordId}`
    : `person:${fact.personId ?? fact.id}`;
}

function isHistoricalHere(
  fact: CharacterEntry,
  state: NonNullable<DiagnosticSnapshot["state"]>,
): boolean {
  return (
    !state.places?.length ||
    !fact.placeId ||
    fact.placeId === state.currentPlaceId
  );
}

function readActiveCharacters(
  state: NonNullable<DiagnosticSnapshot["state"]>,
): CharacterEntry[][] {
  const facts = (state.visibleState?.activeCharacters ?? []).filter(
    (fact) =>
      isHistoricalHere(fact, state) && !isNonPresentCharacterFact(fact.text),
  );
  return [...Map.groupBy(facts, historicalSubjectKey).values()];
}

function readSnapshotEntries(snapshot: DiagnosticSnapshot): {
  places: PlaceEntry[];
  characters: CharacterEntry[][];
} {
  const state = snapshot.state;
  if (!state) return { places: [], characters: [] };
  return {
    places: state.places ? state.places : [],
    characters: readActiveCharacters(state),
  };
}

function snapshotEnvironment(
  snapshot: DiagnosticSnapshot,
  rawPlaces: readonly PlaceEntry[],
) {
  const state = snapshot.state;
  const activePlace = rawPlaces.find(
    (place) => place.id === state?.currentPlaceId,
  );
  const context = currentVisualContextCues(
    activePlace?.id,
    state?.visibleState,
  );
  const placeContext = (place: PlaceEntry) =>
    place === activePlace ? context : undefined;
  return {
    activePlace,
    context,
    situation: state?.visibleState?.situation,
    placeContext,
  };
}

function snapshotEnvironment(
  snapshot: DiagnosticSnapshot,
  rawPlaces: readonly PlaceEntry[],
) {
  const state = snapshot.state;
  const activePlace = rawPlaces.find(
    (place) => place.id === state?.currentPlaceId,
  );
  const context = currentVisualContextCues(
    activePlace?.id,
    state?.visibleState,
  );
  const placeContext = (place: PlaceEntry) =>
    place === activePlace ? context : undefined;
  return {
    activePlace,
    context,
    situation: state?.visibleState?.situation,
    placeContext,
  };
}

export function harvestSnapshot(
  snapshot: DiagnosticSnapshot,
  genre: ArtworkDemandGenre = "fantasy",
): HarvestedDemand[] {
  const { places: rawPlaces, characters: rawChars } =
    readSnapshotEntries(snapshot);
  const { activePlace, context, situation, placeContext } = snapshotEnvironment(
    snapshot,
    rawPlaces,
  );
  const places = rawPlaces
    .map((place) => harvestPlace(place, genre, placeContext(place)))
    .filter((item): item is HarvestedDemand => item !== null);
  const atmospheres = rawPlaces
    .map((place) => harvestAtmosphere(place, genre, placeContext(place)))
    .filter((item): item is HarvestedDemand => item !== null);
  const scene = harvestScene(situation, activePlace, genre, context);
  const chars = rawChars
    .map((char) => harvestCharacter(char, genre))
    .filter((item): item is HarvestedDemand => item !== null);
  return [...places, ...atmospheres, ...(scene ? [scene] : []), ...chars];
}

function parseCliArgs(args: readonly string[]): {
  files: string[];
  postUrl?: string;
} {
  const postIdx = args.indexOf("--post");
  const postUrl =
    postIdx >= 0 && args[postIdx + 1]
      ? args[postIdx + 1]?.replace(/\/+$/, "")
      : undefined;
  const files = args.filter(
    (arg, i) => !arg.startsWith("--") && (postIdx < 0 || i !== postIdx + 1),
  );
  return { files, postUrl };
}

/** A historical replay is not evidence of the original catalogue/selection. */
export function toPublicLegacyDemand(
  item: HarvestedDemand,
): HarvestedDemand | null {
  const knownCues = publicDemandCues(item.knownCues, false, item.type);
  const demographicCues = publicDemandCues(
    item.demographicCues,
    true,
    item.type,
  );
  if (
    !validPublicDemandSelection(
      item.type,
      knownCues,
      demographicCues,
      item.matchedAssetId,
    )
  )
    return null;
  if (item.matchedAssetId && !PUBLIC_ARTWORK_IDS.has(item.matchedAssetId))
    return null;
  return {
    type: item.type,
    genre: item.genre,
    knownCues,
    unmappedCues: [],
    demographicCues,
    matchedAssetId: item.matchedAssetId,
  };
}

async function postItem(
  postUrl: string,
  item: HarvestedDemand,
): Promise<boolean> {
  try {
    const res = await fetch(`${postUrl}/api/artwork-demand`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(item),
    });
    const body = (await res.json()) as { ok?: boolean };
    if (res.ok && body.ok === true) return true;
    console.error(`Unconfirmed ${item.type} observation: ${res.status}`);
  } catch {
    console.error(`Unconfirmed ${item.type} observation (not retried)`);
  }
  return false;
}

async function postItems(
  postUrl: string,
  items: readonly HarvestedDemand[],
): Promise<void> {
  const eligible = items
    .map(toPublicLegacyDemand)
    .filter((item): item is HarvestedDemand => item !== null);
  let accepted = 0;
  for (const item of eligible) if (await postItem(postUrl, item)) accepted++;
  console.log(
    `Acknowledged ${accepted}/${items.length} historical observations (${items.length - eligible.length} skipped for privacy); not versioned live demand.`,
  );
}

async function main() {
  const { files, postUrl } = parseCliArgs(process.argv.slice(2));
  if (files.length === 0) {
    console.error(
      "Usage: bun scripts/harvest-adventure-cues.ts <snapshot.json> [...more.json] [--post <oracle-proxy-url>]",
    );
    process.exit(1);
  }
  const allItems: HarvestedDemand[] = [];
  for (const file of files) {
    allItems.push(
      ...harvestSnapshot(
        JSON.parse(await readFile(file, "utf8")) as DiagnosticSnapshot,
      ),
    );
  }
  console.log(JSON.stringify({ harvested: allItems }, null, 2));
  if (postUrl) await postItems(postUrl, allItems);
}

if (import.meta.main) {
  await main();
}
