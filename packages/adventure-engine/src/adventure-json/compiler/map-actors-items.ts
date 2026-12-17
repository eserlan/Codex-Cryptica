import type {
  AdventureJsonActor,
  AdventureJsonFaction,
  AdventureJsonItem,
  AdventureJsonSecret,
  AdventureJsonUnresolved,
} from "../schema";
import {
  normalizeLookupName,
  type NameIndex,
  type ScopedIdAllocator,
} from "./id-allocator";
import type { CompilableAdventureScenarioDocument } from "./types";
import { pushHorizonNotice, pushUnresolvedLink } from "./unresolved-helpers";

interface FactionAccumulator {
  name: string;
  explicit: boolean;
  goals: Set<string>;
}

function registerFactionMeta(
  map: Map<string, FactionAccumulator>,
  raw: string | undefined,
  explicit: boolean,
): FactionAccumulator | undefined {
  const name = raw?.trim();
  if (!name) return undefined;
  const key = normalizeLookupName(name);
  let entry = map.get(key);
  if (!entry) {
    entry = { name, explicit, goals: new Set() };
    map.set(key, entry);
  } else if (explicit) {
    entry.explicit = true;
  }
  return entry;
}

/** Compile faction records referenced by NPCs or Horizon sketches. */
export function compileFactions(
  scenario: CompilableAdventureScenarioDocument,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
): AdventureJsonFaction[] {
  const factionMeta = new Map<string, FactionAccumulator>();
  for (const npc of scenario.npcs) {
    const entry = registerFactionMeta(factionMeta, npc.agenda, true);
    if (entry && npc.goal?.trim()) entry.goals.add(npc.goal.trim());
    registerFactionMeta(factionMeta, npc.horizon?.factionOwner, false);
  }
  for (const loc of scenario.locations) {
    registerFactionMeta(factionMeta, loc.horizon?.factionOwner, false);
  }

  return [...factionMeta.values()].map((meta) => {
    const id = alloc.allocate("faction", meta.name);
    nameIndex.addFaction(meta.name, id);
    const goals = [...meta.goals];
    return {
      id,
      name: meta.name,
      summary: `${meta.name} faction.`,
      ...(goals.length > 0 ? { goals } : {}),
      visibility: "player-visible",
      ...(goals.length > 0
        ? { fieldVisibility: { goals: "gm-only" as const } }
        : {}),
      epistemicStatus: meta.explicit ? "explicit" : "inferred",
      sourceRef: { section: "Key NPCs & Factions", anchor: id },
    };
  });
}

/** Compile actor records from scenario NPCs while protecting secrets and tactics. */
export function compileActors(
  scenario: CompilableAdventureScenarioDocument,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
  extraSecrets: AdventureJsonSecret[],
): { actors: AdventureJsonActor[]; actorSourceToId: Map<string, string> } {
  const actorSourceToId = new Map<string, string>();
  for (const npc of scenario.npcs) {
    const id = alloc.allocate("actor", npc.name);
    actorSourceToId.set(npc.id, id);
    nameIndex.addActor(npc.name, id, npc.id);
  }

  const actors: AdventureJsonActor[] = scenario.npcs.map((npc) =>
    compileSingleActor(
      npc,
      actorSourceToId.get(npc.id)!,
      alloc,
      nameIndex,
      unresolved,
      extraSecrets,
    ),
  );

  return { actors, actorSourceToId };
}

function collectNpcSecrets(
  npc: import("./types").CompilableNpcCard,
  id: string,
  locationId: string | undefined,
  alloc: ScopedIdAllocator,
  unresolved: AdventureJsonUnresolved[],
  extraSecrets: AdventureJsonSecret[],
): void {
  const isHorizon = npc.detailState === "horizon";
  const secretText = [
    npc.secret?.trim() ? `Secret: ${npc.secret.trim()}` : "",
    npc.leverage?.trim() ? `Leverage: ${npc.leverage.trim()}` : "",
    npc.dilemma?.trim() ? `Dilemma: ${npc.dilemma.trim()}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
  if (secretText) {
    extraSecrets.push({
      id: alloc.allocate("secret", `npc-${npc.id}`),
      text: `${npc.name}: ${secretText}`,
      relatedEntityIds: [id, ...(locationId ? [locationId] : [])],
      visibility: "gm-only",
      epistemicStatus: isHorizon ? "inferred" : "explicit",
    });
  }
  if (!isHorizon) return;
  pushHorizonNotice(
    unresolved,
    alloc,
    npc.act,
    "NPC",
    npc.name,
    id,
    "Key NPCs & Factions",
    npc.id,
  );
  if (npc.horizon?.stakes?.trim()) {
    extraSecrets.push({
      id: alloc.allocate("secret", `horizon-npc-${npc.id}`),
      text: `Act ${npc.act} stakes (${npc.name}): ${npc.horizon.stakes.trim()}`,
      relatedEntityIds: [id, ...(locationId ? [locationId] : [])],
      visibility: "gm-only",
      epistemicStatus: "inferred",
    });
  }
}

function buildActorMotivation(
  npc: import("./types").CompilableNpcCard,
): string {
  const agenda = npc.agenda?.trim();
  const goal = npc.goal?.trim();
  return [
    agenda ? `Agenda: ${agenda}` : "",
    goal && goal !== agenda ? `Goal: ${goal}` : "",
    npc.tactic ? `Tactic: ${npc.tactic}` : "",
    npc.opposes ? `Opposes: ${npc.opposes}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
}

function resolveActorLinks(
  npc: import("./types").CompilableNpcCard,
  id: string,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
): { locationId: string | undefined; factionId: string | undefined } {
  const operatesAt = npc.operatesAt?.trim();
  const locationId = operatesAt
    ? nameIndex.resolveLocationId(operatesAt)
    : undefined;
  if (operatesAt && !locationId) {
    pushUnresolvedLink(
      unresolved,
      alloc,
      id,
      operatesAt,
      `actors[${id}].locationId`,
    );
  }
  const opposes = npc.opposes?.trim();
  if (opposes && !nameIndex.resolveActorId(opposes, id)) {
    pushUnresolvedLink(unresolved, alloc, id, opposes, `actors[${id}].opposes`);
  }
  const factionId = nameIndex.resolveFactionId(
    npc.agenda || npc.horizon?.factionOwner,
  );
  return { locationId, factionId };
}

function compileSingleActor(
  npc: import("./types").CompilableNpcCard,
  id: string,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  unresolved: AdventureJsonUnresolved[],
  extraSecrets: AdventureJsonSecret[],
): AdventureJsonActor {
  const isHorizon = npc.detailState === "horizon";
  const { locationId, factionId } = resolveActorLinks(
    npc,
    id,
    alloc,
    nameIndex,
    unresolved,
  );
  const motivation = buildActorMotivation(npc);
  const summary = isHorizon
    ? npc.horizon?.hook?.trim() || npc.relation?.trim() || npc.name
    : npc.relation?.trim() || npc.name;

  collectNpcSecrets(npc, id, locationId, alloc, unresolved, extraSecrets);

  const role = npc.role?.trim();
  const epistemicStatus = !isHorizon
    ? "explicit"
    : npc.horizon?.hook?.trim()
      ? "inferred"
      : "unresolved";
  return {
    id,
    name: npc.name,
    kind: "character",
    summary,
    ...(role ? { role } : {}),
    ...(motivation ? { motivation } : {}),
    ...(factionId ? { factionId } : {}),
    ...(locationId ? { locationId } : {}),
    visibility: "player-visible",
    ...(motivation
      ? { fieldVisibility: { motivation: "gm-only" as const } }
      : {}),
    epistemicStatus,
    sourceRef: { section: "Key NPCs & Factions", anchor: npc.id },
  };
}

/** Compile scenario lockedTruth assets into items, masking "secretly critical" status. */
export function compileItems(
  scenario: CompilableAdventureScenarioDocument,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  extraSecrets: AdventureJsonSecret[],
): AdventureJsonItem[] {
  return scenario.lockedTruth.assets
    .filter((a) => a.name.trim())
    .map((asset) => {
      const id = alloc.allocate("item", asset.name);
      nameIndex.addEntity(asset.name, id);
      const locationId = nameIndex.resolveLocationId(asset.place);
      const actorId = nameIndex.resolveActorId(asset.heldBy);
      const isSecretlyCritical = asset.status
        .toLowerCase()
        .includes("secretly critical");
      const summary = isSecretlyCritical
        ? "Key scenario object located in play."
        : asset.status.trim() || asset.name;
      const desc = [
        asset.status.trim(),
        asset.place.trim() ? `Place: ${asset.place.trim()}` : "",
        asset.heldBy.trim() ? `Held by: ${asset.heldBy.trim()}` : "",
      ]
        .filter(Boolean)
        .join(" | ");
      if (isSecretlyCritical) {
        extraSecrets.push({
          id: alloc.allocate("secret", `asset-${id}`),
          text: `${asset.name}: ${desc}`,
          relatedEntityIds: [
            id,
            ...(locationId ? [locationId] : []),
            ...(actorId ? [actorId] : []),
          ],
          visibility: "gm-only",
          epistemicStatus: "explicit",
        });
      }
      return {
        id,
        name: asset.name,
        summary,
        ...(desc ? { description: desc } : {}),
        ...(locationId ? { locationId } : {}),
        ...(actorId ? { actorId } : {}),
        visibility: "player-visible",
        ...(isSecretlyCritical
          ? { fieldVisibility: { description: "gm-only" as const } }
          : {}),
        epistemicStatus: "explicit",
      };
    });
}
