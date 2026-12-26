/**
 * Graph-First Stage 1–3 Validation Checks for Adventure Generation (Phase 1).
 */

import { asArray, asRecord } from "../llm-response-utils";
import {
  collectBannedOrReusedNameProblems,
  ordinaryWordNameProblems,
  findNamed,
  normName,
  sameName,
  trimmedText as text,
  trimmedTexts as texts,
} from "../adventure-name";
import {
  type AdventureGeneratorOptions,
  seedFidelityProblems,
  userSuppliedText,
} from "../public-adventure";
import type { DraftCheck } from "../staged-runtime";
import {
  type AdventureCountRange,
  type AdventureScaleProfile,
  beatActOrderProblem,
  MAX_CAST_DILEMMAS,
  resolveAdventureScaleProfile,
} from "./adventure-scale";
import {
  type StageStructure,
  analyzeScenarioGraph,
  buildScenarioGraphFromStages,
} from "./adventure-scenario-graph";
import { escapeRegExp } from "../alien-race-prose-checks";
import { descriptivePlaceProblems } from "./adventure-writing-rules";
import {
  castNameEntries,
  similarCastNameProblems,
} from "./adventure-cast-names";
import { checkHorizonCastRequirements } from "./adventure-horizon-prompts";
import { unnamedDeciderProblems } from "./adventure-key-people";
import { endingProblems } from "./adventure-endings";
import { turnRouteProblems } from "./adventure-journey";
import { turnClockProblems } from "./adventure-midpoint-clock";
import { villainProblem } from "./adventure-plan-cast";
import type { AdventurePrepMode } from "./adventure-scenario-types";
import {
  type LabelledText,
  nearDuplicateEntries,
  secretRepeatsClueProblems,
  tacticSpoilerProblems,
} from "./adventure-content-rules";
import {
  holderName,
  isPartyName,
  npcHolderName,
  opensIsDecision,
  stage3RouteProblem,
} from "./adventure-staged-route-hints";

type Json = Record<string, unknown>;

export const isKnownName = (name: string, known: readonly string[]) =>
  known.some((k) => sameName(name, k));

export function distinctNames(names: string[]): string[] {
  const out: string[] = [];
  for (const n of names) if (n && !isKnownName(n, out)) out.push(n);
  return out;
}

const nameProblems = collectBannedOrReusedNameProblems;

const SITUATION_FIELDS = [
  "title",
  "summary",
  "throughline",
  "initialSituation",
  "primaryObjective",
] as const;

const SOFT_SITUATION_FIELDS = [
  "coldOpen",
  "hiddenTruth",
  "midpointTurn",
] as const;

const ASSET_STATUSES = [
  "essential",
  "expendable",
  "optional",
  "secretly critical",
];

export interface AdventureAsset {
  name: string;
  status: string;
  place: string;
  heldBy: string;
}

/**
 * Who holds an asset; empty for a machine or system, which is nobody (#6240),
 * and for one of the assets' own places, which is not a person (#6251).
 */
function assetHolder(asset: Json, places: ReadonlySet<string>): string {
  const holder = holderName(text(asset.heldBy));
  return text(asset.holderKind).toLowerCase() === "thing" ||
    places.has(normName(holder))
    ? ""
    : holder;
}

/** The villain and key people: a "place" with one of these names is a person (#6259). */
const namedPeople = (situation: Json): ReadonlySet<string> =>
  new Set(
    [
      text(situation.villain),
      ...asArray(situation.keyPeople).map((p) => text(asRecord(p).name)),
    ]
      .map(normName)
      .filter(Boolean),
  );

/**
 * Where each asset is and who holds it. An asset "at" a named person is held by
 * them, with no place of its own until the cast says where they are.
 */
function assetCustody(
  situation: Json,
): Pick<AdventureAsset, "place" | "heldBy">[] {
  const people = namedPeople(situation);
  const assets = asArray(situation.assets).map(asRecord);
  const isPerson = (place: string) => people.has(normName(place));
  const places = new Set(
    assets
      .map((a) => text(a.place))
      .filter((place) => !isPerson(place))
      .map(normName),
  );
  return assets.map((a) => {
    const place = text(a.place);
    // The party counts as a holder; it just needs no npcs entry.
    const heldBy = assetHolder(a, places);
    return isPerson(place)
      ? { place: "", heldBy: heldBy || place }
      : { place, heldBy };
  });
}

export function assetsOf(situation: Json): AdventureAsset[] {
  const custody = assetCustody(situation);
  return asArray(situation.assets).map((a, i) => ({
    name: text(asRecord(a).name),
    status: text(asRecord(a).status).toLowerCase(),
    ...custody[i]!,
  }));
}

/**
 * Return a prompt-safe copy of a situation, with holders who are nobody and
 * places that are people cleared.
 */
export function normalizeAssetHolders(situation: Json): Json {
  const custody = assetCustody(situation);
  return {
    ...situation,
    assets: asArray(situation.assets).map((asset, i) => {
      const { holderKind: _kind, ...record } = asRecord(asset);
      return { ...record, ...custody[i]! };
    }),
  };
}

const lacksHolder = (asset: AdventureAsset, cast: Json): boolean => {
  const holder = npcHolderName(asset.heldBy);
  const named = [...asArray(cast.keyLocations), ...asArray(cast.npcs)]
    .map((entry) => text(asRecord(entry).name))
    .filter(Boolean);
  return Boolean(holder) && !isKnownName(holder, named);
};

/** Assets whose holder the cast left out. */
export const missingHolderProblems = (situation: Json, cast: Json): string[] =>
  assetsOf(situation)
    .filter((asset) => lacksHolder(asset, cast))
    .map(
      (asset) =>
        `"${asset.name}" is held by "${asset.heldBy}", who needs their own npcs entry with that name`,
    );

/**
 * The situation with no holder for an asset whose holder the cast left out, and
 * with an asset that has no place put where its holder is.
 */
export function withCastHolders(situation: Json, cast: Json): Json {
  const assets = assetsOf(situation);
  const placeOf = (holder: string) =>
    text(
      findNamed(asArray(cast.npcs).map(asRecord), holder, (n) => text(n.name))
        ?.operatesAt,
    );
  return {
    ...situation,
    assets: asArray(situation.assets).map((asset, i) =>
      lacksHolder(assets[i]!, cast)
        ? { ...asRecord(asset), heldBy: "" }
        : assets[i]!.place
          ? asset
          : { ...asRecord(asset), place: placeOf(assets[i]!.heldBy) },
    ),
  };
}

/** Names a situation fixes for the later stages: its people, holders and places. */
export const fixedNames = (situation: Json): string[] =>
  [
    text(situation.villain),
    ...asArray(situation.keyPeople).map((p) => text(asRecord(p).name)),
    ...assetsOf(situation).flatMap((a) => [a.place, a.heldBy]),
  ].filter(Boolean);

/** Stage 1: the situation contract (scale-aware asset limits & craft prompts). */
export function checkSituation(
  d: Json,
  options: AdventureGeneratorOptions,
  avoid: string[],
  scaleProfile: AdventureScaleProfile = resolveAdventureScaleProfile(
    options.scale,
  ),
): DraftCheck {
  const hard: string[] = [];
  const soft: string[] = [];
  const missing = SITUATION_FIELDS.filter((f) => !text(d[f]));
  if (missing.length > 0) {
    hard.push(`missing required fields: ${missing.join(", ")}`);
  }
  const softMissing = SOFT_SITUATION_FIELDS.filter((f) => !text(d[f]));
  if (softMissing.length > 0) {
    soft.push(`include ${softMissing.join(", ")} for stronger table craft`);
  }

  soft.push(
    ...turnRouteProblems(text(d.midpointTurn)),
    ...turnClockProblems(text(d.primaryObjective), text(d.midpointTurn)),
    ...endingProblems(d, userSuppliedText(options)),
    ...unnamedDeciderProblems(d),
  );

  const villain = villainProblem(d.villain);
  if (villain) soft.push(villain);

  const assets = assetsOf(d);
  assets.forEach((a, i) => {
    const place = text(asRecord(asArray(d.assets)[i]).place);
    if (!a.name || !place) {
      hard.push(
        `assets[${i}] needs a "name" and the "place" it is in right now`,
      );
    } else if (!a.place) {
      soft.push(
        `assets[${i}] has a person, "${place}", as its "place"; name the place where they are, and give the person in "heldBy"`,
      );
    }
    if (a.status && !ASSET_STATUSES.includes(a.status)) {
      soft.push(
        `assets[${i}] status "${a.status}" should be one of: ${ASSET_STATUSES.join(", ")}`,
      );
    }
  });
  if (
    distinctNames(assets.map((a) => a.place)).length >
    scaleProfile.maxAssetPlaces
  ) {
    hard.push(
      `objective assets are spread over more than ${scaleProfile.maxAssetPlaces} places; use at most ${scaleProfile.maxAssetPlaces}`,
    );
  }
  if (
    distinctNames(assets.map((a) => a.heldBy)).length >
    scaleProfile.maxAssetHolders
  ) {
    hard.push(
      `objective assets have more than ${scaleProfile.maxAssetHolders} holders; use at most ${scaleProfile.maxAssetHolders}`,
    );
  }
  const given = [userSuppliedText(options)];
  const people = [
    text(d.villain),
    ...asArray(d.keyPeople).map((p) => text(asRecord(p).name)),
  ];
  hard.push(...nameProblems([text(d.title)], avoid, given));
  // Soft: the cast stage takes these names as they are, so they never dead-end.
  soft.push(
    ...nameProblems(fixedNames(d), avoid, given).map(
      (p) => `${p}; give each a new name everywhere it appears`,
    ),
    ...ordinaryWordNameProblems(people, given),
    ...similarCastNameProblems(people, { userText: userSuppliedText(options) }),
  );
  hard.push(
    ...seedFidelityProblems(
      options.seed,
      JSON.stringify(d),
      `${text(d.summary)} ${text(d.primaryObjective)}`,
    ),
  );
  return { hard, soft };
}

function buildConnectsAdjacency(
  locations: Json[],
  locationNames: string[],
  hard: string[],
): Map<string, string[]> {
  const adj = new Map<string, string[]>(
    locationNames.map((n) => [normName(n), []]),
  );
  locations.forEach((loc, i) => {
    const fromKey = normName(text(loc.name));
    for (const target of texts(loc.connectsTo)) {
      const matched = findNamed(locationNames, target, (ln) => ln);
      if (!matched) {
        hard.push(
          `keyLocations[${i}].connectsTo names "${target}", which is not in keyLocations`,
        );
      } else if (normName(matched) !== fromKey) {
        adj.get(fromKey)?.push(normName(matched));
        adj.get(normName(matched))?.push(fromKey);
      }
    }
  });
  return adj;
}

function findDisconnectedLocations(
  locations: Json[],
  locationNames: string[],
  adj: Map<string, string[]>,
): string[] {
  const startNodes = locations.some((l) => l.isEntry === true)
    ? locations.filter((l) => l.isEntry === true && !text(l.gatedBy))
    : locations.filter((l) => !text(l.gatedBy)).slice(0, 1);
  const seeds = startNodes.map((l) => normName(text(l.name))).filter(Boolean);
  if (seeds.length === 0) return [];
  const seen = new Set<string>(seeds);
  const queue = [...seeds];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of adj.get(cur) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return locationNames.filter((n) => !seen.has(normName(n)));
}

function checkLocationConnectivity(
  locations: Json[],
  locationNames: string[],
  hard: string[],
): void {
  const usesEntryOrGate = locations.some(
    (l) => typeof l.isEntry === "boolean" || text(l.gatedBy).length > 0,
  );
  if (usesEntryOrGate && locations.length > 0) {
    const hasEntries = locations.some((l) => l.isEntry === true);
    const unlockedExists = hasEntries
      ? locations.some((l) => l.isEntry === true && !text(l.gatedBy))
      : locations.some((l) => !text(l.gatedBy));
    if (!unlockedExists) {
      hard.push(
        "at least one entry location must be unlocked (isEntry: true and empty gatedBy)",
      );
    }
  }
  const adj = buildConnectsAdjacency(locations, locationNames, hard);
  if (
    !locations.some((l) => Array.isArray(l.connectsTo)) ||
    locationNames.length < 2
  ) {
    return;
  }
  const disconnected = findDisconnectedLocations(locations, locationNames, adj);
  if (disconnected.length > 0) {
    hard.push(
      `disconnected keyLocations not reachable via connectsTo: ${disconnected.join(", ")}`,
    );
  }
}

function hasThreeActorWeb(opposesAdj: Map<string, Set<string>>): boolean {
  const visited = new Set<string>();
  for (const start of opposesAdj.keys()) {
    if (visited.has(start)) continue;
    let size = 0;
    const stack = [start];
    visited.add(start);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      size++;
      for (const nxt of opposesAdj.get(cur) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          stack.push(nxt);
        }
      }
    }
    if (size >= 3) return true;
  }
  return false;
}

function checkStage2Graph(
  locations: Json[],
  npcs: Json[],
  locationNames: string[],
  npcNames: string[],
  scaleProfile: AdventureScaleProfile,
  hard: string[],
): void {
  checkLocationConnectivity(locations, locationNames, hard);

  const opposesAdj = new Map<string, Set<string>>();
  let opposesCount = 0;
  npcs.forEach((npc, i) => {
    const base = text(npc.operatesAt);
    if (base && !isKnownName(base, locationNames)) {
      hard.push(
        `npcs[${i}].operatesAt names "${base}", which is not in keyLocations`,
      );
    }
    const opp = text(npc.opposes);
    if (!opp) return;
    const selfName = text(npc.name);
    if (sameName(opp, selfName)) {
      hard.push(`npcs[${i}].opposes cannot name itself ("${opp}")`);
    } else if (!isKnownName(opp, npcNames)) {
      hard.push(`npcs[${i}].opposes names "${opp}", which is not in npcs`);
    } else {
      opposesCount++;
      const a = normName(selfName);
      const b = normName(opp);
      if (!opposesAdj.has(a)) opposesAdj.set(a, new Set());
      if (!opposesAdj.has(b)) opposesAdj.set(b, new Set());
      opposesAdj.get(a)!.add(b);
      opposesAdj.get(b)!.add(a);
    }
  });

  const agendas = [
    ...new Set(
      npcs.map((n) => text(n.agenda || n.goal).toLowerCase()).filter(Boolean),
    ),
  ];
  if (
    npcs.length >= scaleProfile.minDistinctAgendas &&
    agendas.length < scaleProfile.minDistinctAgendas
  ) {
    hard.push(
      `establish at least ${scaleProfile.minDistinctAgendas} distinct agendas across npcs (got ${agendas.length})`,
    );
  }
  if (
    scaleProfile.id !== "one-shot" &&
    npcs.length >= 3 &&
    !hasThreeActorWeb(opposesAdj)
  ) {
    hard.push(
      `connect at least 3 npcs via "opposes" into a multi-sided faction opposition web`,
    );
  } else if (npcs.length >= 2 && opposesCount === 0) {
    hard.push(
      `connect competing npcs with at least one "opposes" relationship`,
    );
  }
}

/** Dilemmas are optional per entry, capped so the few that exist matter. */
function checkCastDilemmas(cast: Json[], hard: string[], soft: string[]) {
  const count = cast.filter((entry) => text(entry.dilemma)).length;
  if (count > MAX_CAST_DILEMMAS) {
    hard.push(
      `keep at most ${MAX_CAST_DILEMMAS} dilemmas across keyLocations and npcs (got ${count}); clear the rest to ""`,
    );
  } else if (count === 0 && cast.length > 0) {
    soft.push(
      "give at least one location or NPC a dilemma tied to the primary objective",
    );
  }
}

/** Beats labelled by act must run Act I, Act II, ... once each, in order. */
function checkBeatActOrder(beats: Json[], hard: string[]) {
  const problem = beatActOrderProblem(beats.map((b) => text(b.phase)));
  if (problem) hard.push(problem);
}

/** Stage 2: places, people and spatial/faction subgraph. */
export function checkCast(
  d: Json,
  situation: Json,
  avoid: string[],
  scaleProfile: AdventureScaleProfile = resolveAdventureScaleProfile(),
  prepMode: AdventurePrepMode = "full",
  userText = "",
): DraftCheck {
  const hard: string[] = [];
  const soft: string[] = [];
  const locations = asArray(d.keyLocations).map(asRecord);
  const npcs = asArray(d.npcs).map(asRecord);

  const checkRange = (label: string, n: number, range: AdventureCountRange) => {
    if (n < range.min || n > range.max) {
      hard.push(`write ${range.min}-${range.max} ${label} (got ${n})`);
    }
  };
  checkRange("keyLocations", locations.length, scaleProfile.keyLocations);
  checkRange("npcs", npcs.length, scaleProfile.npcs);

  const incomplete = (
    list: Json[],
    label: string,
    fields: readonly string[],
    bucket: string[],
  ) => {
    list.forEach((item, i) => {
      const gaps = fields.filter((f) => !text(item[f]));
      if (gaps.length > 0) {
        bucket.push(`${label}[${i}] is missing: ${gaps.join(", ")}`);
      }
    });
  };
  incomplete(locations, "keyLocations", ["name", "description"], hard);
  incomplete(npcs, "npcs", ["name", "role", "goal"], hard);
  checkCastDilemmas([...locations, ...npcs], hard, soft);
  npcs.forEach((npc, i) => {
    if (isPartyName(text(npc.name))) {
      hard.push(
        `npcs[${i}] "${text(npc.name)}" is the players' own group; remove it from npcs`,
      );
    }
  });

  const locationNames = locations.map((l) => text(l.name)).filter(Boolean);
  const npcNames = npcs.map((n) => text(n.name)).filter(Boolean);
  const all = [...locationNames, ...npcNames];
  const duplicates = all.filter(
    (n, i) => all.findIndex((m) => normName(m) === normName(n)) !== i,
  );
  if (duplicates.length > 0) {
    hard.push(
      `each name must be distinct: ${[...new Set(duplicates)].join(", ")}; keep the first entry and make each other one a different place or person with a name of its own`,
    );
  }

  for (const asset of assetsOf(situation)) {
    if (asset.place && !isKnownName(asset.place, locationNames)) {
      hard.push(
        `"${asset.name}" is at "${asset.place}", which needs its own keyLocations card with that name`,
      );
    }
  }
  hard.push(...missingHolderProblems(situation, d));

  soft.push(
    ...descriptivePlaceProblems(
      locationNames,
      assetsOf(situation).map((a) => a.place),
    ),
    ...(npcs.length <= scaleProfile.npcs.max
      ? similarCastNameProblems(castNameEntries(npcs), {
          keep: fixedNames(situation),
          userText,
        })
      : []),
    ...tacticSpoilerProblems(
      npcs,
      {
        hiddenTruth: text(situation.hiddenTruth),
        midpointTurn: text(situation.midpointTurn),
      },
      [
        ...locationNames,
        ...npcNames,
        ...assetsOf(situation).map((a) => a.name),
        text(situation.villain),
        ...asArray(situation.keyPeople).map((p) => text(asRecord(p).name)),
      ].filter(Boolean),
    ),
  );

  checkStage2Graph(
    locations,
    npcs,
    locationNames,
    npcNames,
    scaleProfile,
    hard,
  );
  const horizonCheck = checkHorizonCastRequirements(
    locations,
    prepMode,
    scaleProfile,
  );
  hard.push(...horizonCheck.hard);
  soft.push(...horizonCheck.soft);
  const given = [userText, ...fixedNames(situation)];
  hard.push(...nameProblems(all, avoid, given));
  soft.push(...ordinaryWordNameProblems(npcNames, given));
  return { hard, soft };
}

export type ConsequenceList =
  | "threats"
  | "discoveries"
  | "complications"
  | "rewards"
  | "outcomes"
  | "hooks";

export type ConsequenceCounts = Record<
  ConsequenceList | "escalationBeats" | "climaxSetPieces",
  number
>;

const isConsequenceProblem = (problem: string) =>
  problem.startsWith("Primary objective deadline/clock");

export interface Stage3GraphContext {
  situation: Json;
  cast: Json;
  /** Links the structure stage fixed; the midpoint is then checked by the skeleton. */
  structure?: StageStructure;
}

/**
 * Whether an earlier stage's text names someone it gave no entry (#6313), such
 * as a healer in a place's description. Only a proper name counts: "the river"
 * is in every text.
 */
function namedInEarlierText(
  name: string,
  context: Stage3GraphContext | undefined,
): boolean {
  // "The Damline" is the clock the objective calls "Damline".
  const bare = name.replace(/^the\s+/i, "");
  if (!context || !/^\p{Lu}/u.test(bare)) return false;
  const earlier = JSON.stringify([context.situation, context.cast]);
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escapeRegExp(bare)}(?![\\p{L}\\p{N}])`,
    "u",
  ).test(earlier);
}

function checkConsequenceLists(
  d: Json,
  established: string[],
  stageContext: Stage3GraphContext | undefined,
  scaleProfile: AdventureScaleProfile,
  hard: string[],
): void {
  const listRules: Record<ConsequenceList, AdventureCountRange> = {
    threats: scaleProfile.threats,
    discoveries: scaleProfile.discoveries,
    complications: scaleProfile.complications,
    rewards: scaleProfile.rewards,
    outcomes: scaleProfile.outcomes,
    hooks: scaleProfile.hooks,
  };
  for (const [list, rule] of Object.entries(listRules) as [
    ConsequenceList,
    AdventureCountRange,
  ][]) {
    const entries = asArray(d[list]).map(asRecord);
    if (entries.length < rule.min) {
      hard.push(`write at least ${rule.min} ${list} (got ${entries.length})`);
    } else if (entries.length > rule.max) {
      hard.push(`write at most ${rule.max} ${list} (got ${entries.length})`);
    }
    entries.forEach((entry, i) => {
      if (!text(entry.title) || !text(entry.text)) {
        hard.push(`${list}[${i}] needs a "title" and a "text"`);
      }
      const involves = texts(entry.involves);
      if (involves.length === 0) {
        hard.push(
          `${list}[${i}] should list in "involves" the established names it depends on`,
        );
      }
      const unknown = involves.filter(
        (n) =>
          !isKnownName(n, established) && !namedInEarlierText(n, stageContext),
      );
      if (unknown.length > 0) {
        hard.push(
          `${list}[${i}] involves ${unknown.map((n) => `"${n}"`).join(", ")}, which earlier stages never established; use only established places, people and assets`,
        );
      }
    });
  }
}

function checkDiscoveriesAndSetPieces(
  d: Json,
  established: string[],
  scaleProfile: AdventureScaleProfile,
  stageContext: Stage3GraphContext | undefined,
  hard: string[],
  soft: string[],
): void {
  asArray(d.discoveries)
    .map(asRecord)
    .forEach((entry, i) => {
      const opens = text(entry.opens);
      if (!opens) {
        hard.push(
          `discoveries[${i}] needs "opens": the established place, person or route it opens up, or the decision it changes`,
        );
      } else if (
        !opensIsDecision(opens) &&
        !established.some((n) => isKnownName(n, [opens]))
      ) {
        soft.push(
          `discoveries[${i}] "opens" should name the established place, person or asset it leads to`,
        );
      }
      for (const loc of texts(entry.foundAt)) {
        if (!isKnownName(loc, established)) {
          hard.push(
            `discoveries[${i}].foundAt names "${loc}", which earlier stages never established`,
          );
        }
      }
    });

  const beats = asArray(d.escalationBeats).map(asRecord);
  if (stageContext || beats.length > 0) {
    if (beats.length < scaleProfile.escalationBeats.min) {
      hard.push(
        `write at least ${scaleProfile.escalationBeats.min} escalationBeats (got ${beats.length})`,
      );
    } else if (beats.length > scaleProfile.escalationBeats.max) {
      hard.push(
        `write at most ${scaleProfile.escalationBeats.max} escalationBeats (got ${beats.length})`,
      );
    }
    beats.forEach((b, i) => {
      if (!text(b.phase) || !text(b.trigger) || !text(b.consequence)) {
        hard.push(
          `escalationBeats[${i}] needs "phase", "trigger", and "consequence"`,
        );
      }
    });
    checkBeatActOrder(beats, hard);
  }

  const climaxes = asArray(d.climaxSetPieces).map(asRecord);
  if (stageContext || climaxes.length > 0) {
    if (climaxes.length < scaleProfile.climaxSetPieces.min) {
      hard.push(
        `write at least ${scaleProfile.climaxSetPieces.min} climaxSetPieces (got ${climaxes.length})`,
      );
    } else if (climaxes.length > scaleProfile.climaxSetPieces.max) {
      hard.push(
        `write at most ${scaleProfile.climaxSetPieces.max} climaxSetPieces (got ${climaxes.length})`,
      );
    }
    const locNames = stageContext
      ? asArray(stageContext.cast.keyLocations)
          .map((l) => text(asRecord(l).name))
          .filter(Boolean)
      : established;
    climaxes.forEach((c, i) => {
      const site = text(c.location);
      if (!text(c.title) || !site || !text(c.situation)) {
        hard.push(
          `climaxSetPieces[${i}] needs "title", "location", and "situation"`,
        );
      } else if (!isKnownName(site, locNames)) {
        hard.push(
          `climaxSetPieces[${i}].location names "${site}", which must match an established keyLocations card`,
        );
      }
    });
  }
}

/** Lists checked on their own; beats and complications are checked together. */
const OWN_POOL_LISTS = [
  "threats",
  "discoveries",
  "rewards",
  "outcomes",
  "hooks",
] as const;

function labelledEntries(d: Json, list: string): LabelledText[] {
  return asArray(d[list])
    .map(asRecord)
    .map((entry, i) => ({
      label: `${list}[${i}]`,
      text: [entry.title, entry.text, entry.trigger, entry.consequence]
        .map(text)
        .filter(Boolean)
        .join(". "),
    }));
}

/**
 * No entry restates another in its own list, and no complication restates an
 * escalation beat (both are mid-adventure events). Soft, so a near miss is
 * retried but never sinks an otherwise valid stage.
 */
function checkRepeatedEntries(d: Json, soft: string[]): void {
  const pools = [
    ...OWN_POOL_LISTS.map((l) => labelledEntries(d, l)),
    [
      ...labelledEntries(d, "escalationBeats"),
      ...labelledEntries(d, "complications"),
    ],
  ];
  for (const pool of pools) {
    for (const { label, repeats } of nearDuplicateEntries(pool)) {
      soft.push(
        `${label} restates ${repeats}: most of their words are the same. Make each entry a different event, or cut one`,
      );
    }
  }
}

const isTrue = (value: unknown) =>
  value === true || (typeof value === "string" && /^true$/i.test(value.trim()));

/** Places where a discovery is found, normalised. */
const foundPlaces = (entry: Json) =>
  texts(entry.foundAt).map(normName).filter(Boolean);

/**
 * The midpoint turn must be set up by discoveries (#6080): two found at
 * different places when the discoveries span more than one place, so the
 * party can reach the turn by more than one road. Soft: retried, never fatal.
 */
function checkMidpointClue(
  d: Json,
  stageContext: Stage3GraphContext | undefined,
  soft: string[],
): void {
  const midpoint = text(stageContext?.situation.midpointTurn);
  if (!midpoint) return;
  const discoveries = asArray(d.discoveries).map(asRecord);
  if (discoveries.length === 0) return;
  const foreshadowing = discoveries.filter((entry) =>
    isTrue(entry.foreshadowsMidpoint),
  );
  // Name the field, not its text: the midpoint is model output and is
  // already in the established context Stage 3 receives.
  if (foreshadowing.length === 0) {
    soft.push(
      'make at least one discovery lead to or foreshadow the established "midpointTurn" and set its "foreshadowsMidpoint" to true',
    );
    return;
  }
  const places = (entries: Json[]) =>
    new Set(entries.flatMap(foundPlaces)).size;
  const hasDistinctForeshadowingPlaces = foreshadowing.some((entry, index) =>
    foreshadowing
      .slice(index + 1)
      .some((other) =>
        foundPlaces(entry).some((place) =>
          foundPlaces(other).some((otherPlace) => place !== otherPlace),
        ),
      ),
  );
  if (places(discoveries) >= 2 && !hasDistinctForeshadowingPlaces) {
    soft.push(
      'make two discoveries found at different places lead to or foreshadow the established "midpointTurn", and set "foreshadowsMidpoint" to true on both',
    );
  }
}

/** Stage 3: consequences, escalation, climax crucible & full graph invariants. */
export function checkConsequences(
  d: Json,
  established: string[],
  assembled: () => string[],
  scaleProfile: AdventureScaleProfile = resolveAdventureScaleProfile(),
  stageContext?: Stage3GraphContext,
): DraftCheck {
  const hard: string[] = [];
  const soft: string[] = [];

  checkConsequenceLists(d, established, stageContext, scaleProfile, hard);
  checkDiscoveriesAndSetPieces(
    d,
    established,
    scaleProfile,
    stageContext,
    hard,
    soft,
  );
  checkRepeatedEntries(d, soft);
  if (stageContext) {
    soft.push(
      ...secretRepeatsClueProblems(
        asArray(stageContext.cast.npcs).map(asRecord),
        asArray(d.discoveries),
        { target: "discovery" },
      ),
    );
  }
  if (!stageContext?.structure) checkMidpointClue(d, stageContext, soft);
  if (hard.length > 0) return { hard, soft };

  if (stageContext) {
    const graph = buildScenarioGraphFromStages(
      stageContext.situation,
      stageContext.cast,
      d,
      scaleProfile,
      stageContext.structure,
    );
    const analysis = analyzeScenarioGraph(graph, scaleProfile);
    hard.push(...analysis.hard.map(stage3RouteProblem));
    soft.push(...analysis.soft);
    if (hard.length > 0) return { hard, soft };
  }

  soft.push(...assembled().filter(isConsequenceProblem));
  return { hard, soft };
}
