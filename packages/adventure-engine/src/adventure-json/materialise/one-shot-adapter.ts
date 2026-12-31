import { z } from "zod";
import { normalizePackageId } from "../compiler/id-allocator";
import { normalizeMatchName } from "./entity-matcher";
import { slugifyAdventurePart } from "./labels-and-ids";
import type {
  MaterialisableOneShotInput,
  MaterialisationDocument,
  MaterialisationError,
  MaterialisationWarning,
  MaterialisedActor,
  MaterialisedClue,
  MaterialisedEncounter,
  MaterialisedEnding,
  MaterialisedLocation,
  MaterialisedScene,
} from "./types";
import {
  extractUnknownFieldsForShape,
  shapeFromZodObject,
  type ExtractedUnknownFields,
} from "./unknown-fields";

const s = z.string();
const os = s.optional();
const ne = s.min(1);
const sa = z.array(s);
const nea = z.array(ne);
const num = z.number();
const bool = z.boolean();
const br = z.record(s, bool);

const mapKeys = (keys: string, val: z.ZodTypeAny) =>
  Object.fromEntries(
    keys
      .split(" ")
      .filter(Boolean)
      .map((k) => [k, val]),
  );
const sf = (req: string, opt = "") => ({
  ...mapKeys(req, s),
  ...mapKeys(opt, os),
});
const sr = <T extends z.ZodRawShape>(obj: T) => z.object(obj).strict();
const so = (req: string, opt = "") => sr(sf(req, opt));

const wb = sr({
  who: ne,
  kind: z.enum(["npc", "object"]),
  state: ne,
  ...sf("", "where how"),
});
const ch = sr({
  type: z.enum(["combat", "social", "exploration", "puzzle", "hazard"]),
  otherApproaches: sa.optional(),
  ...sf("description failForward", "success opposition"),
});
const sceneSchema = sr({
  ...mapKeys("id title", ne),
  kind: z.enum(["opening", "middle", "climax"]),
  essential: bool,
  minutes: num,
  ...sf("purpose situation location shorten", "skip"),
  ...mapKeys("npcIds clueIds next", nea),
  ...mapKeys("approaches outcomes", sa),
  challenge: ch,
  whereabouts: z.array(wb).optional(),
  exit: z.array(wb).optional(),
  routes: z.array(sr({ to: ne, ...sf("risk find") })).optional(),
});
const optArr = <T extends z.ZodRawShape>(obj: T) => z.array(sr(obj)).optional();
const OneShotSchema = sr({
  version: z.literal(1),
  title: ne,
  durationMinutes: num,
  partySize: num,
  ...sf("genre system emphasis structure", "tone partyLevel epilogueHook"),
  antagonistId: ne.optional(),
  briefing: sr({
    ...sf("premise hook objective secret stakes prep", "trigger environment"),
    questions: optArr(sf("question answer")),
  }),
  opening: sr({
    ...sf("situation firstDecision", "readAloud"),
    involvement: sa,
  }),
  scenes: z.array(sceneSchema),
  npcs: z.array(
    sr({
      ...mapKeys("id name", ne),
      ...sf(
        "role motivation knows reaction cues",
        "backstory tactics stopIf limits",
      ),
    }),
  ),
  clues: z.array(
    sr({
      ...mapKeys("id text", ne),
      label: os,
      essential: bool,
      routes: z.array(sr({ sceneId: ne, method: s })),
      ...mapKeys("supports contradicts", sa.optional()),
    }),
  ),
  endings: z.array(
    sr({
      ...mapKeys("id title", ne),
      ...sf("condition consequence"),
      requires: br.optional(),
    }),
  ),
  turn: sr({ sceneId: ne, ...sf("trigger change after") }).optional(),
  threads: optArr({ ...sf("setup payoff", "about kind"), sceneIds: sa }),
  decisions: optArr({
    id: ne,
    question: s,
    when: br.optional(),
    introducedIn: os,
    fromTurn: bool.optional(),
  }),
  resources: optArr({
    id: ne,
    ...sf("name whenEmpty", "unit"),
    start: num,
    spends: z.array(sr({ ...sf("sceneId what"), amount: num })),
  }),
  theories: optArr({
    id: ne,
    ...sf("name summary"),
    isTrue: bool,
    obvious: bool.optional(),
  }),
  solution: sr({
    summary: s,
    requirements: z.array(sr({ ...sf("what detail", "kind"), sceneIds: sa })),
    ...mapKeys("steps alternatives mistakes", sa),
  }).optional(),
  clock: sr({
    ...sf("name advances slow", "pushes deadline counts"),
    schedule: sa.optional(),
    startsAt: num.optional(),
    ticks: z.array(so("trigger effect")),
  }).optional(),
  timeBudget: sr({ bufferMinutes: num, runningLate: sa }),
});

const ONE_SHOT_SHAPE = shapeFromZodObject(
  OneShotSchema,
  new Set(["requires", "when"]),
);

function checkUniqueIds(
  oneShot: MaterialisableOneShotInput,
  errors: MaterialisationError[],
) {
  const seen = new Map<string, string>();
  const reg = (id: string, path: string, target: Set<string>) => {
    const prev = seen.get(id);
    if (prev !== undefined)
      errors.push({
        code: "DUPLICATE_ID",
        message: `Duplicate ID "${id}" (already at ${prev}).`,
        path,
        entityId: id,
      });
    else seen.set(id, path);
    target.add(id);
  };
  const sceneIds = new Set<string>();
  const npcIds = new Set<string>();
  const clueIds = new Set<string>();
  oneShot.scenes.forEach((sc, i) => reg(sc.id, `scenes[${i}].id`, sceneIds));
  oneShot.npcs.forEach((n, i) => reg(n.id, `npcs[${i}].id`, npcIds));
  oneShot.clues.forEach((c, i) => reg(c.id, `clues[${i}].id`, clueIds));
  oneShot.endings.forEach((e, i) => reg(e.id, `endings[${i}].id`, new Set()));
  return { sceneIds, npcIds, clueIds };
}

function validateOneShotRefs(
  oneShot: MaterialisableOneShotInput,
  errors: MaterialisationError[],
): void {
  const { sceneIds, npcIds, clueIds } = checkUniqueIds(oneShot, errors);
  const chk = (
    owner: string,
    target: string,
    allowed: Set<string>,
    kind: string,
    path: string,
  ) => {
    if (target === owner)
      errors.push({
        code: "SELF_REFERENCE",
        message: `"${owner}" cannot reference itself.`,
        path,
        entityId: owner,
      });
    else if (!allowed.has(target))
      errors.push({
        code: "UNRESOLVED_REFERENCE",
        message: `"${owner}" references missing ${kind} "${target}".`,
        path,
        entityId: owner,
      });
  };
  const chkList = (
    owner: string,
    ids: readonly string[],
    set: Set<string>,
    kind: string,
    pfx: string,
  ) => ids.forEach((id, j) => chk(owner, id, set, kind, `${pfx}[${j}]`));
  oneShot.scenes.forEach((sc, i) => {
    chkList(sc.id, sc.next, sceneIds, "scene", `scenes[${i}].next`);
    chkList(
      sc.id,
      (sc.routes ?? []).map((r) => r.to),
      sceneIds,
      "scene",
      `scenes[${i}].routes`,
    );
    chkList(sc.id, sc.npcIds, npcIds, "NPC", `scenes[${i}].npcIds`);
    chkList(sc.id, sc.clueIds, clueIds, "clue", `scenes[${i}].clueIds`);
  });
  if (oneShot.antagonistId)
    chk("root", oneShot.antagonistId, npcIds, "NPC", "antagonistId");
  if (oneShot.turn)
    chk("turn", oneShot.turn.sceneId, sceneIds, "scene", "turn.sceneId");
  oneShot.clues.forEach((c, i) =>
    c.routes.forEach((r, j) =>
      chk(
        c.id,
        r.sceneId,
        sceneIds,
        "scene",
        `clues[${i}].routes[${j}].sceneId`,
      ),
    ),
  );
}

type OS = MaterialisableOneShotInput;
type OSScene = OS["scenes"][number];
const visPub = {
  visibility: "player-visible",
  epistemicStatus: "explicit",
} as const;
const visGm = { visibility: "gm-only", epistemicStatus: "explicit" } as const;
const cp = <T>(a?: readonly T[]) => (a ? [...a] : undefined);

function buildLocations(os: OS) {
  const locationIdByNormName = new Map<string, string>();
  const usedIds = new Set<string>();
  const locations: MaterialisedLocation[] = [];
  for (const scene of os.scenes) {
    const name = scene.location.trim();
    const norm = normalizeMatchName(name);
    if (!norm || locationIdByNormName.has(norm)) continue;
    const baseId = `loc:${slugifyAdventurePart(name, 44)}`;
    let sourceId = baseId;
    for (let n = 2; usedIds.has(sourceId); n++) sourceId = `${baseId}-${n}`;
    usedIds.add(sourceId);
    locationIdByNormName.set(norm, sourceId);
    locations.push({
      sourceId,
      name,
      summary: `Scene location featured in ${os.title}.`,
      aliases: [],
      labels: [],
      connections: [],
      ...visPub,
    });
  }
  return { locations, locationIdByNormName };
}

const toClue = (
  c: OS["clues"][number],
  placedSceneId?: string,
): MaterialisedClue => ({
  id: c.id,
  label: c.label,
  text: c.text,
  essential: c.essential,
  placedSceneId,
  routes: c.routes.map((r) => ({ ...r })),
  supports: cp(c.supports),
  contradicts: cp(c.contradicts),
  ...visGm,
});

function collectSceneClues(os: OS, scene: OSScene, placed: Set<string>) {
  const byId = new Map(os.clues.map((c) => [c.id, c]));
  const ids = new Set(scene.clueIds);
  for (const c of os.clues)
    if (c.routes.some((r) => r.sceneId === scene.id)) ids.add(c.id);
  const clues = [...ids]
    .map((id) => byId.get(id))
    .filter((c): c is OS["clues"][number] => Boolean(c))
    .map((c) => toClue(c, scene.id));
  for (const c of clues) placed.add(c.id);
  return clues;
}

const buildSceneEncounter = (
  sc: OSScene,
  locationId?: string,
): MaterialisedEncounter => {
  const c = sc.challenge;
  return {
    id: `enc:${sc.id}`,
    title: `${c.type} challenge`,
    sceneId: sc.id,
    locationId,
    description: c.description,
    actorIds: [...sc.npcIds],
    opposition: c.opposition,
    success: c.success,
    otherApproaches: cp(c.otherApproaches),
    failForward: c.failForward,
    alternativeSolutions: (c.otherApproaches ?? []).map((d, i) => ({
      method: `Approach ${i + 1}`,
      description: d,
    })),
    ...visGm,
  };
};

const buildSceneOneShotMeta = (os: OS, sc: OSScene, index: number) => ({
  scene: sc,
  openingFirstDecision: index === 0 ? os.opening.firstDecision : undefined,
  turn: os.turn?.sceneId === sc.id ? os.turn : undefined,
  resourceSpends: (os.resources ?? []).flatMap((r) =>
    r.spends
      .filter((sp) => sp.sceneId === sc.id)
      .map((sp) => ({
        resourceName: r.name,
        what: sp.what,
        amount: sp.amount,
      })),
  ),
  decisionsIntroduced: (os.decisions ?? [])
    .filter((d) => d.introducedIn === sc.id)
    .map((d) => ({ id: d.id, question: d.question })),
});

function mapSingleScene(
  os: OS,
  sc: OSScene,
  idx: number,
  locMap: Map<string, string>,
  unkMap: Map<string, Record<string, unknown>> | undefined,
  placed: Set<string>,
): MaterialisedScene {
  const locationId = locMap.get(normalizeMatchName(sc.location));
  const routeByTo = new Map((sc.routes ?? []).map((r) => [r.to, r]));
  return {
    sourceId: sc.id,
    order: idx,
    title: sc.title,
    summary: "",
    locationId,
    locationName: sc.location.trim() || undefined,
    readAloud: idx === 0 ? os.opening.readAloud : undefined,
    kind: sc.kind,
    oneShot: buildSceneOneShotMeta(os, sc, idx),
    branches: sc.next.map((to) => {
      const r = routeByTo.get(to);
      return {
        targetSceneId: to,
        description: r ? `${r.risk} / ${r.find}` : "Proceed to next scene",
      };
    }),
    optional: !sc.essential,
    actorIds: [...sc.npcIds],
    encounters: [buildSceneEncounter(sc, locationId)],
    clues: collectSceneClues(os, sc, placed),
    ...visPub,
    unknownFields: unkMap?.get(sc.id),
  };
}

function buildActors(os: OS, ext: ExtractedUnknownFields): MaterialisedActor[] {
  const unkMap = ext.recordUnknownByBucket.get("npcs");
  return os.npcs.map(({ id, ...rest }) => ({
    ...rest,
    sourceId: id,
    kind: "character",
    isAntagonist: os.antagonistId === id,
    summary: rest.role,
    aliases: [],
    labels: [],
    ...visPub,
    unknownFields: unkMap?.get(id),
  }));
}

type AdaptOut =
  | {
      ok: true;
      doc: MaterialisationDocument;
      warnings: MaterialisationWarning[];
    }
  | {
      ok: false;
      errors: MaterialisationError[];
      warnings: MaterialisationWarning[];
    };

export function adaptOneShotInput(
  rawData: unknown,
  options: { packageId?: string; allowUnknownFields: boolean },
): AdaptOut {
  const extRes = extractUnknownFieldsForShape(
    rawData,
    ONE_SHOT_SHAPE,
    options.allowUnknownFields,
  );
  if (!extRes.ok) return { ok: false, errors: [extRes.error], warnings: [] };
  const { extracted } = extRes;
  const parsed = OneShotSchema.safeParse(extracted.sanitized);
  if (!parsed.success) {
    const errors: MaterialisationError[] = parsed.error.issues.map((i) => {
      const path = i.path.map(String).join(".");
      return {
        code:
          path === "version"
            ? "INVALID_FORMAT_VERSION"
            : "SCHEMA_VALIDATION_ERROR",
        message: i.message,
        ...(path ? { path } : {}),
      };
    });
    return { ok: false, errors, warnings: extracted.warnings };
  }
  const os = parsed.data as unknown as OS;
  const refErrors: MaterialisationError[] = [];
  validateOneShotRefs(os, refErrors);
  if (refErrors.length)
    return { ok: false, errors: refErrors, warnings: extracted.warnings };

  const { locations, locationIdByNormName } = buildLocations(os);
  const placed = new Set<string>();
  const sceneUnk = extracted.recordUnknownByBucket.get("scenes");
  const endUnk = extracted.recordUnknownByBucket.get("endings");
  const scenes = os.scenes.map((sc, i) =>
    mapSingleScene(os, sc, i, locationIdByNormName, sceneUnk, placed),
  );
  const endings: MaterialisedEnding[] = os.endings.map((e) => ({
    sourceId: e.id,
    title: e.title,
    description: e.condition,
    consequence: e.consequence,
    requires: e.requires ? { ...e.requires } : undefined,
    epistemicStatus: "explicit",
    unknownFields: endUnk?.get(e.id),
  }));
  const rootUnk = Object.keys(extracted.rootUnknown).length
    ? extracted.rootUnknown
    : undefined;
  return {
    ok: true,
    warnings: extracted.warnings,
    doc: {
      packageId: normalizePackageId(options.packageId, os.title),
      packageVersion: "1.0.0",
      sourceFormat: "one-shot/v1",
      title: os.title,
      isOneShot: true,
      premise: {
        background: os.briefing.premise,
        hook: os.briefing.hook,
        theme: [os.genre, os.emphasis, os.structure].filter(Boolean),
        tone: os.tone,
      },
      source: { title: os.title },
      system: { name: os.system || "System-neutral" },
      rootUnknownFields: rootUnk,
      snapshotPayload: rawData,
      gmBriefing: {
        oneShot: os,
        secrets: [],
        rumours: [],
        unattachedClues: os.clues
          .filter((c) => !placed.has(c.id))
          .map((c) => toClue(c)),
        unattachedEncounters: [],
        unresolved: [],
      },
      locations,
      actors: buildActors(os, extracted),
      factions: [],
      items: [],
      scenes,
      endings,
    },
  };
}
