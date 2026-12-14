import type {
  AdventureSession,
  CommittedAdventureTurn,
  StateFact,
} from "@codex/adventure-engine";
import {
  projectCreatureSubject,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import {
  type ArtworkPlaceEntity,
  type ArtworkPlaceSession,
} from "./current-place-selection.js";
import {
  computeTurnLandscapeReveals,
  replayTurnPlaceIds,
  type TurnLandscapeReveal,
} from "./turn-environment-artwork";
import { defaultArtworkCatalogue } from "./default-artwork-catalogue.js";
import {
  selectPresentNpcPortrait,
  type ArtworkNpcEntity,
  type ArtworkNpcSession,
  type NpcPortraitSelection,
} from "./npc-portrait-selection.js";

const DEFAULT_REINTRODUCE_NPC_AFTER_TURNS = 8;

export interface TurnNpcReveal {
  id: string;
  name: string;
  reason: "entered" | "reintroduced";
  selection: NpcPortraitSelection;
}

export interface TurnArtworkReveal {
  /** Single landscape slot (location, scene, or atmosphere). */
  location?: TurnLandscapeReveal;
  npcs: TurnNpcReveal[];
  monsters?: TurnNpcReveal[];
}

export interface ComputeTurnArtworkRevealsOptions {
  session:
    | (AdventureSession & ArtworkPlaceSession & ArtworkNpcSession)
    | null
    | undefined;
  activeVaultId: string | null | undefined;
  entities: Readonly<Record<string, ArtworkPlaceEntity & ArtworkNpcEntity>>;
  enabled: boolean;
  theme?: string;
  catalogue?: readonly ArtworkAsset[];
  reintroduceAfterTurns?: number;
  /** Invoked when `catalogue` is omitted, `peek()` is null, and `get()` settles with assets. */
  onCatalogueReady?: (assets: readonly ArtworkAsset[]) => void;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractFactLabel(fact: Pick<StateFact, "text">): string {
  const beforePunctuation = fact.text.split(/[,(—–]|\s+-\s+/)[0]?.trim() ?? "";
  return beforePunctuation || fact.text.trim();
}

function isCharacterMentionedInTurn(
  name: string,
  playerAction: string,
  narration: string,
): boolean {
  const haystack = `${playerAction}\n${narration}`;
  const trimmed = name.trim();
  if (!trimmed) return false;
  const parts = trimmed.split(/\s+/).filter((part) => part.length >= 3);
  const candidates = [trimmed, ...parts];
  return candidates.some((candidate) =>
    new RegExp(`\\b${escapeRegExp(candidate)}\\b`, "i").test(haystack),
  );
}

type ActiveCharEntry = {
  fact: StateFact;
  name: string;
  lastShownSequence: number | null;
};

interface TurnNpcResolutionContext {
  session: AdventureSession & ArtworkNpcSession & ArtworkPlaceSession;
  activeVaultId: string;
  entities: Readonly<Record<string, ArtworkNpcEntity>>;
  enabled: boolean;
  theme: string | undefined;
  catalogue: readonly ArtworkAsset[];
  currentPlaceId?: string;
  assignedAssetByFactKey: Map<string, string>;
  usedAssetIds: Set<string>;
}

function seedInitialActiveChars(
  session: AdventureSession,
  turns: readonly CommittedAdventureTurn[],
): Map<string, ActiveCharEntry> {
  const activeChars = new Map<string, ActiveCharEntry>();
  const addedInTurns = new Set<string>();
  for (const turn of turns) {
    for (const char of turn.visiblePatch?.activeCharacters?.add ?? []) {
      addedInTurns.add(char.id);
    }
  }
  for (const fact of session.visibleState.activeCharacters ?? []) {
    if (addedInTurns.has(fact.id)) continue;
    activeChars.set(fact.id, {
      fact,
      name: extractFactLabel(fact),
      lastShownSequence: null,
    });
  }
  return activeChars;
}

function findPinnedNpcSelection(
  npcSession: ArtworkNpcSession,
  assignedAssetId: string | undefined,
  ctx: TurnNpcResolutionContext,
): NpcPortraitSelection | null {
  if (!assignedAssetId) return null;
  const pinnedAsset = ctx.catalogue.find(
    (asset) => asset.id === assignedAssetId,
  );
  if (!pinnedAsset) return null;
  return selectPresentNpcPortrait(
    npcSession,
    ctx.activeVaultId,
    ctx.entities,
    ctx.enabled,
    ctx.theme,
    [pinnedAsset],
  );
}

function pickDiverseNpcSelection(
  fact: StateFact,
  overall: NpcPortraitSelection | null,
  unused: NpcPortraitSelection | null,
): NpcPortraitSelection | null {
  if (unused?.kind !== "catalogue" || overall?.kind !== "catalogue") {
    return overall ?? unused;
  }
  const factCues = new Set((fact.cues ?? []).map((cue) => cue.toLowerCase()));
  if (factCues.size === 0) return unused;
  const countOverlap = (cues: readonly string[]) =>
    cues.filter((cue) => factCues.has(cue.toLowerCase())).length;
  return countOverlap(unused.asset.primaryCues) >=
    countOverlap(overall.asset.primaryCues)
    ? unused
    : overall;
}

function portraitPinKey(fact: StateFact, subjectKey: string): string {
  if (fact.personId || subjectKey !== `person:${fact.id}`) return subjectKey;
  return `label:${extractFactLabel(fact).trim().toLowerCase() || fact.id}`;
}

function resolveNpcForTurn(
  fact: StateFact,
  ctx: TurnNpcResolutionContext,
): NpcPortraitSelection | null {
  const entity = fact.sourceRecordId
    ? ctx.entities[fact.sourceRecordId]
    : undefined;
  const historicalCreature =
    projectCreatureSubject([fact], entity).kind === "monster";
  const npcSession: ArtworkNpcSession = {
    ...ctx.session,
    // A later person link must not turn an earlier unknown creature into a named Vault record.
    ...(historicalCreature ? { people: [] } : {}),
    currentPlaceId: ctx.currentPlaceId,
    visibleState: {
      ...ctx.session.visibleState,
      activeCharacters: [fact],
    },
  };
  const overall = selectPresentNpcPortrait(
    npcSession,
    ctx.activeVaultId,
    ctx.entities,
    ctx.enabled,
    ctx.theme,
    ctx.catalogue,
  );
  if (overall?.subjectType === "monster" && !historicalCreature) return null;
  if (overall?.kind !== "catalogue" || overall.subjectType === "monster")
    return overall;
  return chooseTurnNpcArtwork(fact, ctx, npcSession, overall);
}

function chooseTurnNpcArtwork(
  fact: StateFact,
  ctx: TurnNpcResolutionContext,
  npcSession: ArtworkNpcSession,
  overall: Extract<NpcPortraitSelection, { kind: "catalogue" }>,
): NpcPortraitSelection | null {
  // Canonical and explicitly linked people keep their portraits even if their
  // visible labels change. Preserve the legacy label key for unlinked facts.
  const factKey = portraitPinKey(fact, overall.subjectKey);
  const pinned = findPinnedNpcSelection(
    npcSession,
    ctx.assignedAssetByFactKey.get(factKey),
    ctx,
  );
  if (pinned) return pinned;
  const unusedCatalogue = ctx.catalogue.filter(
    (asset) => !ctx.usedAssetIds.has(asset.id),
  );
  const unused =
    unusedCatalogue.length > 0
      ? selectPresentNpcPortrait(
          npcSession,
          ctx.activeVaultId,
          ctx.entities,
          ctx.enabled,
          ctx.theme,
          unusedCatalogue,
        )
      : null;

  const selection = pickDiverseNpcSelection(fact, overall, unused);
  if (selection?.kind === "catalogue") {
    ctx.assignedAssetByFactKey.set(factKey, selection.asset.id);
    ctx.usedAssetIds.add(selection.asset.id);
  }
  return selection;
}

function addTurnCharacters(
  chars: readonly StateFact[],
  sequence: number,
  activeChars: Map<string, ActiveCharEntry>,
  ctx: TurnNpcResolutionContext,
): { npcs: TurnNpcReveal[]; addedIds: Set<string> } {
  const npcs: TurnNpcReveal[] = [];
  const addedIds = new Set<string>();
  for (const char of chars) {
    addedIds.add(char.id);
    const name = extractFactLabel(char);
    activeChars.set(char.id, {
      fact: char,
      name,
      lastShownSequence: sequence,
    });
    const selection = resolveNpcForTurn(char, ctx);
    if (selection) {
      npcs.push({
        id: char.id,
        name: selection.name || name,
        reason: "entered",
        selection,
      });
    }
  }
  return { npcs, addedIds };
}

function updateTurnCharacters(
  chars: readonly StateFact[],
  activeChars: Map<string, ActiveCharEntry>,
): Set<string> {
  const updatedIds = new Set<string>();
  for (const char of chars) {
    updatedIds.add(char.id);
    const existing = activeChars.get(char.id);
    const name = extractFactLabel(char);
    if (existing) {
      existing.fact = char;
      existing.name = name;
    } else {
      activeChars.set(char.id, {
        fact: char,
        name,
        lastShownSequence: null,
      });
    }
  }
  return updatedIds;
}

function applyTurnCharacterPatches(
  turn: CommittedAdventureTurn,
  activeChars: Map<string, ActiveCharEntry>,
  ctx: TurnNpcResolutionContext,
): {
  npcs: TurnNpcReveal[];
  addedIds: Set<string>;
  updatedIds: Set<string>;
} {
  const charPatch = turn.visiblePatch?.activeCharacters;
  for (const removedId of charPatch?.removeIds ?? []) {
    activeChars.delete(removedId);
  }
  const { npcs, addedIds } = addTurnCharacters(
    charPatch?.add ?? [],
    turn.sequence,
    activeChars,
    ctx,
  );
  const updatedIds = updateTurnCharacters(charPatch?.update ?? [], activeChars);
  return { npcs, addedIds, updatedIds };
}

function revealReasonForMentionedChar(
  id: string,
  entry: ActiveCharEntry,
  turn: CommittedAdventureTurn,
  updatedIds: Set<string>,
  reintroduceAfterTurns: number,
): "entered" | "reintroduced" | null {
  const neverShown = entry.lastShownSequence === null;
  const dueForReintro =
    entry.lastShownSequence !== null &&
    turn.sequence - entry.lastShownSequence >= reintroduceAfterTurns;
  if (!neverShown && !dueForReintro) return null;

  const mentioned =
    updatedIds.has(id) ||
    isCharacterMentionedInTurn(entry.name, turn.playerAction, turn.narration);
  if (!mentioned) return null;
  return neverShown ? "entered" : "reintroduced";
}

function collectMentionedNpcReveals(
  turn: CommittedAdventureTurn,
  activeChars: Map<string, ActiveCharEntry>,
  addedIds: Set<string>,
  updatedIds: Set<string>,
  reintroduceAfterTurns: number,
  ctx: TurnNpcResolutionContext,
  npcs: TurnNpcReveal[],
): void {
  for (const [id, entry] of activeChars.entries()) {
    if (addedIds.has(id)) continue;
    const reason = revealReasonForMentionedChar(
      id,
      entry,
      turn,
      updatedIds,
      reintroduceAfterTurns,
    );
    if (!reason) continue;
    const selection = resolveNpcForTurn(entry.fact, ctx);
    if (!selection) continue;
    entry.lastShownSequence = turn.sequence;
    npcs.push({
      id,
      name: selection.name || entry.name,
      reason,
      selection,
    });
  }
}

function partitionCharacterReveals(
  characters: TurnNpcReveal[],
  sequence: number,
  lastCreatureReveal: Map<string, number>,
  reintroduceAfterTurns: number,
): Pick<TurnArtworkReveal, "npcs" | "monsters"> {
  const npcs: TurnNpcReveal[] = [];
  const monsters: TurnNpcReveal[] = [];
  for (const character of characters) {
    if (character.selection.subjectType !== "monster") {
      npcs.push(character);
      continue;
    }
    const key = character.selection.subjectKey;
    const last = lastCreatureReveal.get(key);
    if (last !== undefined && sequence - last < reintroduceAfterTurns) continue;
    lastCreatureReveal.set(key, sequence);
    monsters.push(character);
  }
  return { npcs, ...(monsters.length ? { monsters } : {}) };
}

function resolveSyncCatalogue(
  explicitCatalogue: readonly ArtworkAsset[] | undefined,
  onCatalogueReady?: (assets: readonly ArtworkAsset[]) => void,
): readonly ArtworkAsset[] {
  if (explicitCatalogue !== undefined) return explicitCatalogue;
  const peeked = defaultArtworkCatalogue.peek();
  if (peeked !== null) return peeked;
  if (onCatalogueReady) {
    void defaultArtworkCatalogue
      .get()
      .then((assets) => {
        if (assets) onCatalogueReady(assets);
      })
      .catch(() => {});
  }
  return [];
}

export function computeTurnArtworkReveals(
  options: ComputeTurnArtworkRevealsOptions,
): Map<number, TurnArtworkReveal> {
  const reveals = new Map<number, TurnArtworkReveal>();
  const {
    session,
    activeVaultId,
    entities,
    enabled,
    theme,
    catalogue: explicitCatalogue,
    reintroduceAfterTurns = DEFAULT_REINTRODUCE_NPC_AFTER_TURNS,
    onCatalogueReady,
  } = options;

  if (!enabled || !session || session.vaultId !== activeVaultId) {
    return reveals;
  }

  const turns = [...(session.turns ?? [])].sort(
    (a, b) => a.sequence - b.sequence,
  );
  if (turns.length === 0) return reveals;

  const catalogue = resolveSyncCatalogue(explicitCatalogue, onCatalogueReady);

  const activeChars = seedInitialActiveChars(session, turns);
  const ctx: TurnNpcResolutionContext = {
    session,
    activeVaultId,
    entities,
    enabled,
    theme,
    catalogue,
    assignedAssetByFactKey: new Map<string, string>(),
    usedAssetIds: new Set<string>(),
  };

  const landscapes = computeTurnLandscapeReveals(ctx, turns);
  const placeIds = replayTurnPlaceIds(session, turns);
  const lastCreatureReveal = new Map<string, number>();
  for (const turn of turns) {
    const landscape = landscapes.get(turn.sequence);
    ctx.currentPlaceId = placeIds.get(turn.sequence);

    const { npcs, addedIds, updatedIds } = applyTurnCharacterPatches(
      turn,
      activeChars,
      ctx,
    );
    collectMentionedNpcReveals(
      turn,
      activeChars,
      addedIds,
      updatedIds,
      reintroduceAfterTurns,
      ctx,
      npcs,
    );

    const characters = partitionCharacterReveals(
      npcs,
      turn.sequence,
      lastCreatureReveal,
      reintroduceAfterTurns,
    );
    if (landscape || characters.npcs.length || characters.monsters?.length) {
      reveals.set(turn.sequence, {
        ...(landscape ? { location: landscape } : {}),
        ...characters,
      });
    }
  }

  return reveals;
}

/** Async sibling that awaits `defaultArtworkCatalogue.get()` once when enabled and unloaded. */
export async function resolveTurnArtworkReveals(
  options: Omit<ComputeTurnArtworkRevealsOptions, "onCatalogueReady">,
): Promise<Map<number, TurnArtworkReveal>> {
  const { enabled, session, activeVaultId } = options;
  if (!enabled || !session || session.vaultId !== activeVaultId) {
    return new Map();
  }
  if ((session.turns ?? []).length === 0) {
    return new Map();
  }
  const catalogue =
    options.catalogue ??
    defaultArtworkCatalogue.peek() ??
    (await defaultArtworkCatalogue.get().catch(() => null)) ??
    [];
  return computeTurnArtworkReveals({
    ...options,
    catalogue,
  });
}
