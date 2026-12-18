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

/** Compile faction records referenced by explicit Horizon `factionOwner` fields. */
export function compileFactions(
  scenario: CompilableAdventureScenarioDocument,
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
): AdventureJsonFaction[] {
  const factionMeta = new Map<string, FactionAccumulator>();
  for (const npc of scenario.npcs) {
    const entry = registerFactionMeta(
      factionMeta,
      npc.horizon?.factionOwner,
      false,
    );
    if (entry && npc.goal?.trim()) entry.goals.add(npc.goal.trim());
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

function formatNpcSecretText(npc: import("./types").CompilableNpcCard): string {
  const parts: string[] = [];
  if (npc.secret?.trim()) parts.push(`Secret: ${npc.secret.trim()}`);
  if (npc.leverage?.trim()) parts.push(`Leverage: ${npc.leverage.trim()}`);
  if (npc.dilemma?.trim()) parts.push(`Dilemma: ${npc.dilemma.trim()}`);
  return parts.join(" | ");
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
  const relatedEntityIds = locationId ? [id, locationId] : [id];
  const secretText = formatNpcSecretText(npc);
  if (secretText) {
    extraSecrets.push({
      id: alloc.allocate("secret", `npc-${npc.id}`),
      text: `${npc.name}: ${secretText}`,
      relatedEntityIds,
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
  const stakes = npc.horizon?.stakes?.trim();
  if (!stakes) return;
  extraSecrets.push({
    id: alloc.allocate("secret", `horizon-npc-${npc.id}`),
    text: `Act ${npc.act} stakes (${npc.name}): ${stakes}`,
    relatedEntityIds,
    visibility: "gm-only",
    epistemicStatus: "inferred",
  });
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
  // Never infer faction links from GM-only NPC agendas; resolve only explicit affiliation.
  const factionId = nameIndex.resolveFactionId(npc.horizon?.factionOwner);
  return { locationId, factionId };
}

function actorSummaryAndStatus(
  npc: import("./types").CompilableNpcCard,
  isHorizon: boolean,
): {
  summary: string;
  epistemicStatus: "explicit" | "inferred" | "unresolved";
} {
  const relation = npc.relation?.trim();
  const hook = npc.horizon?.hook?.trim();
  if (!isHorizon) {
    return {
      summary: relation || npc.name,
      epistemicStatus: "explicit",
    };
  }
  return {
    summary: hook || relation || npc.name,
    epistemicStatus: hook ? "inferred" : "unresolved",
  };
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
  const { summary, epistemicStatus } = actorSummaryAndStatus(npc, isHorizon);
  collectNpcSecrets(npc, id, locationId, alloc, unresolved, extraSecrets);

  const actor: AdventureJsonActor = {
    id,
    name: npc.name,
    kind: "character",
    summary,
    visibility: "player-visible",
    epistemicStatus,
    sourceRef: { section: "Key NPCs & Factions", anchor: npc.id },
  };
  const role = npc.role?.trim();
  if (role) actor.role = role;
  if (motivation) {
    actor.motivation = motivation;
    actor.fieldVisibility = { motivation: "gm-only" };
  }
  if (factionId) actor.factionId = factionId;
  if (locationId) actor.locationId = locationId;
  return actor;
}

function formatAssetDescription(
  asset: CompilableAdventureScenarioDocument["lockedTruth"]["assets"][number],
): string {
  const parts: string[] = [];
  if (asset.status.trim()) parts.push(asset.status.trim());
  if (asset.place.trim()) parts.push(`Place: ${asset.place.trim()}`);
  if (asset.heldBy.trim()) parts.push(`Held by: ${asset.heldBy.trim()}`);
  return parts.join(" | ");
}

function recordSecretlyCriticalItem(
  itemName: string,
  desc: string,
  id: string,
  locationId: string | undefined,
  actorId: string | undefined,
  alloc: ScopedIdAllocator,
  extraSecrets: AdventureJsonSecret[],
): void {
  const relatedEntityIds = [id];
  if (locationId) relatedEntityIds.push(locationId);
  if (actorId) relatedEntityIds.push(actorId);
  extraSecrets.push({
    id: alloc.allocate("secret", `asset-${id}`),
    text: `${itemName}: ${desc}`,
    relatedEntityIds,
    visibility: "gm-only",
    epistemicStatus: "explicit",
  });
}

function compileSingleItem(
  asset: CompilableAdventureScenarioDocument["lockedTruth"]["assets"][number],
  alloc: ScopedIdAllocator,
  nameIndex: NameIndex,
  extraSecrets: AdventureJsonSecret[],
): AdventureJsonItem {
  const id = alloc.allocate("item", asset.name);
  nameIndex.addEntity(asset.name, id);
  const locationId = nameIndex.resolveLocationId(asset.place);
  const actorId = nameIndex.resolveActorId(asset.heldBy);
  const isSecretlyCritical = asset.status
    .toLowerCase()
    .includes("secretly critical");
  const desc = formatAssetDescription(asset);
  if (isSecretlyCritical) {
    recordSecretlyCriticalItem(
      asset.name,
      desc,
      id,
      locationId,
      actorId,
      alloc,
      extraSecrets,
    );
  }
  const item: AdventureJsonItem = {
    id,
    name: asset.name,
    summary: isSecretlyCritical
      ? "Key scenario object located in play."
      : asset.status.trim() || asset.name,
    visibility: "player-visible",
    epistemicStatus: "explicit",
  };
  if (desc) item.description = desc;
  if (locationId) item.locationId = locationId;
  if (actorId) item.actorId = actorId;
  if (isSecretlyCritical) item.fieldVisibility = { description: "gm-only" };
  return item;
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
    .map((asset) => compileSingleItem(asset, alloc, nameIndex, extraSecrets));
}
