export const GRAPH_SCALE_SIZES = [50, 250, 750] as const;
export type GraphScaleSize = (typeof GRAPH_SCALE_SIZES)[number];

export type CampaignConnection = {
  target: string;
  type: "friendly" | "enemy" | "neutral";
  label: string;
  strength: number;
};

export type CampaignFixtureEntity = {
  id: string;
  type: string;
  title: string;
  labels: string[];
  connections: CampaignConnection[];
  content: string;
  lore: string;
  updatedAt: number;
  modifiedAt: number;
};

export interface CampaignTopologySummary {
  entityCount: number;
  edgeCount: number;
  clusterCount: number;
  intraClusterEdges: number;
  bridgeEdges: number;
  intraClusterRatio: number;
  bridgeRatio: number;
  hubEntityId: string;
}

const CLUSTER_COUNTS: Record<GraphScaleSize, number> = {
  50: 5,
  250: 10,
  750: 15,
};

const CLUSTER_REGIONS = [
  "Greywater Reach",
  "Ashen Spire",
  "Saltmarsh Fen",
  "Ironford Vale",
  "Sunken Cloister",
  "Blackthorn March",
  "Cinderfall Basin",
  "Frosthollow Ridge",
  "Gilded Harbour",
  "Whispering Weald",
  "Shattered Causeway",
  "Oakhaven Crown",
  "Vespera Coast",
  "Duskwatch Crag",
  "Starfall Steppe",
] as const;

const FACTION_NAMES = [
  "The Lantern Guild",
  "Order of the Pale Seal",
  "Ironford Merchant Compact",
  "Wardens of the Salt Road",
  "Crimson Bell Syndicate",
  "Keepers of the Ash Archive",
  "Sable Anchor Fleet",
  "Vespera Conclave",
  "Thornwall Rangers",
  "Gilded Ledger Cabal",
  "Cinderforge Artisans",
  "Frosthollow Watch",
  "Sunken Choir",
  "Duskwatch Garrison",
  "Starfall Cartographers",
] as const;

const CHARACTER_PREFIXES = [
  "Captain",
  "Sister",
  "Magistrate",
  "Warden",
  "Archivist",
  "Marshal",
  "Broker",
  "Envoy",
  "Quartermaster",
  "Inquisitor",
  "chronicler",
  "Scout",
] as const;

const CHARACTER_GIVEN = [
  "Mira",
  "Ossric",
  "Anwen",
  "Alaric",
  "Sera",
  "Torin",
  "Vael",
  "Bram",
  "Isolde",
  "Kestrel",
  "Dorian",
  "Tamsin",
  "Corvus",
  "Nadia",
  "Garrick",
  "Linnea",
] as const;

const CHARACTER_SURNAMES = [
  "Vale",
  "Blackwood",
  "Ashford",
  "Kerr",
  "Morrow",
  "Vance",
  "Hawthorne",
  "Coldwater",
  "Mercer",
  "Redgrave",
  "Solis",
  "Dunstan",
] as const;

const LOCATION_NOUNS = [
  "Harbour Gate",
  "Watchtower",
  "Salt Wharf",
  "Reliquary",
  "Bell Foundry",
  "Cistern",
  "Bridgehouse",
  "Toll Keep",
  "Shrine",
  "Granary",
] as const;

const ITEM_ADJECTIVES = [
  "Tide",
  "Ashen",
  "Gilded",
  "Shattered",
  "Pale",
  "Iron",
  "Dusk",
  "Sable",
] as const;

const ITEM_NOUNS = [
  "Ledger",
  "Signet",
  "Astrolabe",
  "Keyring",
  "Charter",
  "Lantern",
  "Relic",
  "Compass",
] as const;

const INTRA_RELATIONS: ReadonlyArray<{
  label: string;
  type: "friendly" | "enemy" | "neutral";
}> = [
  { label: "Sworn ally of", type: "friendly" },
  { label: "Serves under", type: "friendly" },
  { label: "Stationed at", type: "neutral" },
  { label: "Controls trade at", type: "neutral" },
  { label: "Guards the seal of", type: "friendly" },
  { label: "Owes debt to", type: "neutral" },
  { label: "Rival within", type: "enemy" },
  { label: "Carries relic from", type: "neutral" },
];

const BRIDGE_RELATIONS: ReadonlyArray<{
  label: string;
  type: "friendly" | "enemy" | "neutral";
}> = [
  { label: "Spies on", type: "enemy" },
  { label: "Smuggles goods to", type: "neutral" },
  { label: "Border treaty with", type: "friendly" },
  { label: "Hunts in secret", type: "enemy" },
  { label: "Betrayed at", type: "enemy" },
  { label: "Secret envoy to", type: "neutral" },
  { label: "Blood feud with", type: "enemy" },
  { label: "Trade pact with", type: "friendly" },
];

/** Mulberry32 deterministic PRNG. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildTitle(
  type: string,
  clusterIndex: number,
  memberIndex: number,
  globalIndex: number,
): string {
  const region = CLUSTER_REGIONS[clusterIndex % CLUSTER_REGIONS.length];
  if (memberIndex === 0) {
    return FACTION_NAMES[clusterIndex % FACTION_NAMES.length];
  }
  if (memberIndex === 1) {
    return `${region} Citadel`;
  }
  if (type === "location") {
    const noun = LOCATION_NOUNS[globalIndex % LOCATION_NOUNS.length];
    return `${region} ${noun}`;
  }
  if (type === "item") {
    const adj = ITEM_ADJECTIVES[globalIndex % ITEM_ADJECTIVES.length];
    const noun = ITEM_NOUNS[(globalIndex + clusterIndex) % ITEM_NOUNS.length];
    return `The ${adj} ${noun} of ${region.split(" ")[0]}`;
  }
  const prefix = CHARACTER_PREFIXES[globalIndex % CHARACTER_PREFIXES.length];
  const given =
    CHARACTER_GIVEN[(globalIndex * 3 + clusterIndex) % CHARACTER_GIVEN.length];
  const surname =
    CHARACTER_SURNAMES[
      (globalIndex + clusterIndex * 2) % CHARACTER_SURNAMES.length
    ];
  const capitalizedPrefix = prefix.charAt(0).toUpperCase() + prefix.slice(1);
  return `${capitalizedPrefix} ${given} ${surname}`;
}

type EdgeAdder = (
  sourceId: string,
  targetId: string,
  relation: { label: string; type: "friendly" | "enemy" | "neutral" },
) => boolean;

function pickEntityType(memberIndex: number): string {
  if (memberIndex === 0) return "faction";
  if (memberIndex === 1 || memberIndex % 5 === 0) return "location";
  if (memberIndex % 7 === 0) return "item";
  return "character";
}

function buildClusterEntities(size: GraphScaleSize, clusterCount: number) {
  const entities: Record<string, CampaignFixtureEntity> = {};
  const clusters: string[][] = Array.from({ length: clusterCount }, () => []);

  for (let i = 0; i < size; i += 1) {
    const clusterIndex = i % clusterCount;
    const memberIndex = clusters[clusterIndex].length;
    const id = `c${clusterIndex}-e${i}`;
    const type = pickEntityType(memberIndex);
    entities[id] = {
      id,
      type,
      title: buildTitle(type, clusterIndex, memberIndex, i),
      labels: [`cluster-${clusterIndex}`],
      connections: [],
      content: `Deterministic campaign entity in ${CLUSTER_REGIONS[clusterIndex % CLUSTER_REGIONS.length]}.`,
      lore: "",
      updatedAt: i,
      modifiedAt: i,
    };
    clusters[clusterIndex].push(id);
  }
  return { entities, clusters };
}

function createEdgeAdder(
  entities: Record<string, CampaignFixtureEntity>,
): EdgeAdder {
  const edgeKeys = new Set<string>();
  return (sourceId, targetId, relation) => {
    if (sourceId === targetId) return false;
    const key =
      sourceId < targetId
        ? `${sourceId}::${targetId}`
        : `${targetId}::${sourceId}`;
    if (edgeKeys.has(key)) return false;
    edgeKeys.add(key);
    entities[sourceId].connections.push({
      target: targetId,
      type: relation.type,
      label: relation.label,
      strength: 1,
    });
    return true;
  };
}

function wireSingleClusterBackbone(
  members: string[],
  clusterIndex: number,
  addEdge: EdgeAdder,
): number {
  let count = 0;
  const factionHub = members[0];
  const locationHub = members[1] ?? factionHub;
  if (
    locationHub !== factionHub &&
    addEdge(factionHub, locationHub, INTRA_RELATIONS[3])
  ) {
    count += 1;
  }
  for (let m = 2; m < members.length; m += 1) {
    const hub = m % 2 === 0 ? factionHub : locationHub;
    const hubRel = INTRA_RELATIONS[(clusterIndex + m) % INTRA_RELATIONS.length];
    if (addEdge(members[m], hub, hubRel)) count += 1;

    const peer = members[m - 1];
    const peerRel =
      INTRA_RELATIONS[(clusterIndex + m * 3) % INTRA_RELATIONS.length];
    if (peer !== hub && addEdge(members[m], peer, peerRel)) count += 1;
  }
  return count;
}

function wireIntraClusterBackbone(
  clusters: string[][],
  addEdge: EdgeAdder,
): number {
  let count = 0;
  for (let c = 0; c < clusters.length; c += 1) {
    count += wireSingleClusterBackbone(clusters[c], c, addEdge);
  }
  return count;
}

function wireRandomIntraEdges(
  clusters: string[][],
  addEdge: EdgeAdder,
  rng: () => number,
  initialCount: number,
  targetCount: number,
): number {
  let count = initialCount;
  let guard = 0;
  while (count < targetCount && guard < targetCount * 10) {
    guard += 1;
    const members = clusters[Math.floor(rng() * clusters.length)];
    if (members.length < 2) continue;
    const a = members[Math.floor(rng() * members.length)];
    const b = members[Math.floor(rng() * members.length)];
    const rel = INTRA_RELATIONS[Math.floor(rng() * INTRA_RELATIONS.length)];
    if (addEdge(a, b, rel)) count += 1;
  }
  return count;
}

function wireBridgeEdges(
  clusters: string[][],
  addEdge: EdgeAdder,
  rng: () => number,
  targetCount: number,
): void {
  let count = 0;
  for (let c = 0; c < clusters.length; c += 1) {
    const next = (c + 1) % clusters.length;
    if (
      addEdge(
        clusters[c][0],
        clusters[next][0],
        BRIDGE_RELATIONS[c % BRIDGE_RELATIONS.length],
      )
    ) {
      count += 1;
    }
  }
  let guard = 0;
  while (count < targetCount && guard < targetCount * 12) {
    guard += 1;
    const c1 = Math.floor(rng() * clusters.length);
    let c2 = Math.floor(rng() * clusters.length);
    if (c1 === c2) c2 = (c1 + 1) % clusters.length;
    const a = clusters[c1][Math.floor(rng() * clusters[c1].length)];
    const b = clusters[c2][Math.floor(rng() * clusters[c2].length)];
    const rel = BRIDGE_RELATIONS[Math.floor(rng() * BRIDGE_RELATIONS.length)];
    if (addEdge(a, b, rel)) count += 1;
  }
}

/**
 * Generates a deterministic clustered campaign graph of 50, 250, or 750 entities
 * with faction/location hubs, ~75% intra-cluster edges, and ~25% bridge edges.
 */
export function createClusteredCampaignEntities(
  size: GraphScaleSize,
): Record<string, CampaignFixtureEntity> {
  const rng = createRng(0x5593 + size * 31);
  const { entities, clusters } = buildClusterEntities(
    size,
    CLUSTER_COUNTS[size],
  );
  const addEdge = createEdgeAdder(entities);
  const backboneCount = wireIntraClusterBackbone(clusters, addEdge);
  const intraEdges = wireRandomIntraEdges(
    clusters,
    addEdge,
    rng,
    backboneCount,
    Math.round(size * 2.25),
  );
  wireBridgeEdges(clusters, addEdge, rng, Math.round(intraEdges / 3));
  return entities;
}

function findHubEntityId(
  list: CampaignFixtureEntity[],
  degree: ReadonlyMap<string, number>,
): string {
  let hubEntityId = list[0]?.id ?? "";
  let bestDegree = -1;
  for (const entity of list) {
    const d = degree.get(entity.id) ?? 0;
    if (d > bestDegree || (d === bestDegree && entity.id < hubEntityId)) {
      bestDegree = d;
      hubEntityId = entity.id;
    }
  }
  return hubEntityId;
}

export function summarizeClusteredCampaign(
  entities: Record<string, CampaignFixtureEntity>,
): CampaignTopologySummary {
  const list = Object.values(entities);
  const clusters = new Set<string>();
  const degree = new Map<string, number>();
  let intraClusterEdges = 0;
  let bridgeEdges = 0;

  for (const entity of list) {
    const cluster = entity.labels[0] ?? "none";
    clusters.add(cluster);
    for (const conn of entity.connections) {
      const target = entities[conn.target];
      if (!target) continue;
      degree.set(entity.id, (degree.get(entity.id) ?? 0) + 1);
      degree.set(target.id, (degree.get(target.id) ?? 0) + 1);
      if (target.labels[0] === cluster) intraClusterEdges += 1;
      else bridgeEdges += 1;
    }
  }

  const edgeCount = intraClusterEdges + bridgeEdges;
  return {
    entityCount: list.length,
    edgeCount,
    clusterCount: clusters.size,
    intraClusterEdges,
    bridgeEdges,
    intraClusterRatio: edgeCount > 0 ? intraClusterEdges / edgeCount : 0,
    bridgeRatio: edgeCount > 0 ? bridgeEdges / edgeCount : 0,
    hubEntityId: findHubEntityId(list, degree),
  };
}
