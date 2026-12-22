import type {
  AdventureSession,
  CommittedAdventureTurn,
} from "@codex/adventure-engine";
import type { TurnArtworkReveal } from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
import type {
  SoloPlayerArtworkSelection,
  SoloPlayerArtworkItem,
  SoloPlayerTurnArtwork,
  SoloPlayerPerson,
  SoloPlayerPlace,
} from "./solo-player-types.js";
import { mentionsToken, type TextGuard } from "./solo-player-text.js";

function isArtworkTextSafe(
  value: unknown,
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): string | null {
  const safe = guard.safeText(value);
  if (!safe) return null;
  return matchesBlockedTerm(safe) ? null : safe;
}

function sanitizeArtworkSelection(
  selection: SoloPlayerArtworkSelection,
  safeName: string,
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): SoloPlayerArtworkSelection {
  const raw = selection as Record<string, unknown>;
  const safeAlt =
    isArtworkTextSafe(raw.alt, matchesBlockedTerm, guard) ?? safeName;
  const cleaned: Record<string, unknown> = { ...raw, alt: safeAlt };
  // Never pass unvetted freeform entity descriptions into solo artwork metadata.
  delete cleaned.description;
  if ("name" in raw) {
    cleaned.name =
      isArtworkTextSafe(raw.name, matchesBlockedTerm, guard) ?? safeName;
  }
  return cleaned as SoloPlayerArtworkSelection;
}

function buildArtworkItem(
  id: string,
  kind: SoloPlayerArtworkItem["kind"],
  name: string,
  rawSelection: SoloPlayerArtworkSelection,
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): SoloPlayerArtworkItem {
  const selection = sanitizeArtworkSelection(
    rawSelection,
    name,
    matchesBlockedTerm,
    guard,
  );
  const alt =
    isArtworkTextSafe(
      (selection as { alt?: unknown }).alt,
      matchesBlockedTerm,
      guard,
    ) ?? name;
  return { id, kind, name, alt, title: name, selection };
}

function isAllowedName(
  candidate: string,
  allowedNamesLower: ReadonlySet<string>,
  turnCorpusLower: string,
): boolean {
  const norm = candidate.trim().toLowerCase();
  return (
    Boolean(norm) &&
    (allowedNamesLower.has(norm) || mentionsToken(turnCorpusLower, norm))
  );
}

function projectCharacterArtworkList(
  entries: NonNullable<TurnArtworkReveal["npcs"]>,
  kind: "npc" | "monster",
  allowedCharacterNames: ReadonlySet<string>,
  turnCorpusLower: string,
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): SoloPlayerArtworkItem[] {
  const out: SoloPlayerArtworkItem[] = [];
  for (const entry of entries) {
    const name = guard.safeText(entry.name);
    if (!name) continue;
    if (!isAllowedName(name, allowedCharacterNames, turnCorpusLower)) continue;
    out.push(
      buildArtworkItem(
        entry.id,
        kind,
        name,
        entry.selection,
        matchesBlockedTerm,
        guard,
      ),
    );
  }
  return out;
}

function buildAllowedArtworkNames(
  session: AdventureSession,
  knownPeople: readonly SoloPlayerPerson[],
  knownPlaces: readonly SoloPlayerPlace[],
): { places: Set<string>; people: Set<string> } {
  const places = new Set(
    knownPlaces.flatMap((place) => [
      place.name.toLowerCase(),
      ...place.aliases.map((alias) => alias.toLowerCase()),
    ]),
  );
  const people = new Set(
    knownPeople.flatMap((person) => [
      person.name.toLowerCase(),
      ...person.aliases.map((alias) => alias.toLowerCase()),
    ]),
  );
  for (const fact of session.visibleState.activeCharacters) {
    const label = fact.text
      .split(/[,(—–]|\s+-\s+/)[0]
      ?.trim()
      .toLowerCase();
    if (label) people.add(label);
  }
  return { places, people };
}

function syntheticEnvironmentLabel(
  selection: SoloPlayerArtworkSelection,
): string | null {
  if (selection.kind !== "catalogue") return null;
  const asset = (selection as { asset?: { type?: string } }).asset;
  if (asset?.type === "scene") return "Scene illustration";
  if (asset?.type === "atmosphere") return "Atmosphere illustration";
  if (asset?.type === "location") return "Location illustration";
  return null;
}

function projectLocationArtwork(
  sequence: number,
  reveal: TurnArtworkReveal["location"],
  allowedPlaces: ReadonlySet<string>,
  turnCorpusLower: string,
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): SoloPlayerArtworkItem | undefined {
  if (!reveal) return undefined;
  const selection = reveal.selection as SoloPlayerArtworkSelection;
  const rawPlaceName = guard.safeText(reveal.name);
  const placeName =
    rawPlaceName &&
    !matchesBlockedTerm(rawPlaceName) &&
    isAllowedName(rawPlaceName, allowedPlaces, turnCorpusLower)
      ? rawPlaceName
      : syntheticEnvironmentLabel(selection);
  if (!placeName) return undefined;
  return buildArtworkItem(
    `location:${sequence}`,
    "location",
    placeName,
    reveal.selection,
    matchesBlockedTerm,
    guard,
  );
}

function projectTurnArtwork(
  sequence: number,
  reveal: TurnArtworkReveal,
  turn: CommittedAdventureTurn,
  allowed: { places: ReadonlySet<string>; people: ReadonlySet<string> },
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): SoloPlayerTurnArtwork | null {
  const turnCorpusLower =
    `${turn.playerAction}\n${turn.narration}`.toLowerCase();
  const location = projectLocationArtwork(
    sequence,
    reveal.location,
    allowed.places,
    turnCorpusLower,
    matchesBlockedTerm,
    guard,
  );
  const npcs = projectCharacterArtworkList(
    reveal.npcs,
    "npc",
    allowed.people,
    turnCorpusLower,
    matchesBlockedTerm,
    guard,
  );
  const monsters = projectCharacterArtworkList(
    reveal.monsters ?? [],
    "monster",
    allowed.people,
    turnCorpusLower,
    matchesBlockedTerm,
    guard,
  );
  if (!location && npcs.length === 0 && monsters.length === 0) return null;
  return { ...(location ? { location } : {}), npcs, monsters };
}

export function projectArtworkByTurn(
  session: AdventureSession,
  artworkReveals: ReadonlyMap<number, TurnArtworkReveal> | null | undefined,
  knownPeople: readonly SoloPlayerPerson[],
  knownPlaces: readonly SoloPlayerPlace[],
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): Record<number, SoloPlayerTurnArtwork> {
  const output: Record<number, SoloPlayerTurnArtwork> = {};
  if (!artworkReveals || artworkReveals.size === 0) return output;
  const turnBySeq = new Map(session.turns.map((turn) => [turn.sequence, turn]));
  const allowed = buildAllowedArtworkNames(session, knownPeople, knownPlaces);
  for (const [sequence, reveal] of artworkReveals.entries()) {
    const turn = turnBySeq.get(sequence);
    if (!turn) continue;
    const projected = projectTurnArtwork(
      sequence,
      reveal,
      turn,
      allowed,
      matchesBlockedTerm,
      guard,
    );
    if (projected) output[sequence] = projected;
  }
  return output;
}
