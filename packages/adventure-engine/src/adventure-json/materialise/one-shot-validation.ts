import { MAX_CLUE_EXPANSION_CHARS } from "./bounds";
import type {
  MaterialisableOneShotInput,
  MaterialisableOneShotScene,
  MaterialisationError,
} from "./types";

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

function sceneTargets(
  sc: MaterialisableOneShotScene,
  sceneMap: Map<string, MaterialisableOneShotScene>,
): string[] {
  const out = new Set<string>();
  for (const id of sc.next) {
    if (sceneMap.has(id) && id !== sc.id) out.add(id);
  }
  for (const r of sc.routes ?? []) {
    if (sceneMap.has(r.to) && r.to !== sc.id) out.add(r.to);
  }
  return [...out];
}

function validateOneShotReachability(
  scenes: readonly MaterialisableOneShotScene[],
  adj: Map<string, string[]>,
  errors: MaterialisationError[],
): void {
  if (scenes.length <= 1) return;
  const entryId = scenes[0]!.id;
  const reachable = new Set<string>([entryId]);
  const queue = [entryId];
  for (let qi = 0; qi < queue.length; qi += 1) {
    const cur = queue[qi]!;
    for (const nextId of adj.get(cur) ?? []) {
      if (!reachable.has(nextId)) {
        reachable.add(nextId);
        queue.push(nextId);
      }
    }
  }
  scenes.forEach((sc, i) => {
    if (i > 0 && !reachable.has(sc.id)) {
      errors.push({
        code: "UNREACHABLE_SCENE",
        message: `Scene "${sc.id}" is unreachable from entry scene "${entryId}".`,
        path: `scenes[${i}]`,
        entityId: sc.id,
      });
    }
  });
}

function propagateExitReachability(
  canExit: Set<string>,
  reverseAdj: Map<string, string[]>,
): void {
  const queue = [...canExit];
  for (let qi = 0; qi < queue.length; qi += 1) {
    const target = queue[qi]!;
    for (const source of reverseAdj.get(target) ?? []) {
      if (!canExit.has(source)) {
        canExit.add(source);
        queue.push(source);
      }
    }
  }
}

function traverseDeadEndCycles(
  startId: string,
  adj: Map<string, string[]>,
  canExit: Set<string>,
  visited: Set<string>,
  sceneIndex: Map<string, number>,
  errors: MaterialisationError[],
): void {
  const activePath: string[] = [];
  const activeSet = new Set<string>();

  const dfs = (sceneId: string) => {
    visited.add(sceneId);
    activeSet.add(sceneId);
    activePath.push(sceneId);
    for (const nextId of adj.get(sceneId) ?? []) {
      if (canExit.has(nextId)) continue;
      if (!visited.has(nextId)) {
        dfs(nextId);
      } else if (activeSet.has(nextId)) {
        const cycle = activePath.slice(activePath.indexOf(nextId));
        const headId = cycle[0]!;
        errors.push({
          code: "DEAD_END_CYCLE",
          message: `Mandatory scene transition cycle with no exit path detected: ${[...cycle, nextId].join(" -> ")}.`,
          path: `scenes[${sceneIndex.get(headId) ?? 0}].next`,
          entityId: headId,
        });
      }
    }
    activePath.pop();
    activeSet.delete(sceneId);
  };

  dfs(startId);
}

function validateOneShotGraph(
  oneShot: MaterialisableOneShotInput,
  errors: MaterialisationError[],
): void {
  const scenes = oneShot.scenes;
  if (scenes.length === 0) return;

  const sceneMap = new Map<string, MaterialisableOneShotScene>();
  const sceneIndex = new Map<string, number>();
  scenes.forEach((sc, i) => {
    if (!sceneMap.has(sc.id)) {
      sceneMap.set(sc.id, sc);
      sceneIndex.set(sc.id, i);
    }
  });

  const adj = new Map<string, string[]>();
  const reverseAdj = new Map<string, string[]>();
  const canExit = new Set<string>();
  for (const sc of sceneMap.values()) {
    const out = sceneTargets(sc, sceneMap);
    adj.set(sc.id, out);
    if (out.length === 0) canExit.add(sc.id);
    for (const target of out) {
      const rev = reverseAdj.get(target) ?? [];
      rev.push(sc.id);
      reverseAdj.set(target, rev);
    }
  }

  validateOneShotReachability(scenes, adj, errors);
  propagateExitReachability(canExit, reverseAdj);

  const visited = new Set<string>();
  for (const sc of sceneMap.values()) {
    if (!canExit.has(sc.id) && !visited.has(sc.id)) {
      traverseDeadEndCycles(sc.id, adj, canExit, visited, sceneIndex, errors);
    }
  }
}

function validateOneShotStructure(
  oneShot: MaterialisableOneShotInput,
  errors: MaterialisationError[],
): void {
  if (oneShot.scenes.length === 0) {
    errors.push({
      code: "SCHEMA_VALIDATION_ERROR",
      message: "One-shot must include at least one scene.",
      path: "scenes",
    });
  } else {
    if (oneShot.scenes[0]?.kind !== "opening") {
      errors.push({
        code: "SCHEMA_VALIDATION_ERROR",
        message: 'First scene must have kind "opening".',
        path: "scenes[0].kind",
        entityId: oneShot.scenes[0]?.id,
      });
    }
    const lastIdx = oneShot.scenes.length - 1;
    if (oneShot.scenes[lastIdx]?.kind !== "climax") {
      errors.push({
        code: "SCHEMA_VALIDATION_ERROR",
        message: 'Last scene must have kind "climax".',
        path: `scenes[${lastIdx}].kind`,
        entityId: oneShot.scenes[lastIdx]?.id,
      });
    }
  }
  if (oneShot.endings.length === 0) {
    errors.push({
      code: "SCHEMA_VALIDATION_ERROR",
      message: "One-shot must include at least one ending.",
      path: "endings",
    });
  }
}

export function validateOneShot(
  oneShot: MaterialisableOneShotInput,
): MaterialisationError[] {
  const errors: MaterialisationError[] = [];
  validateOneShotStructure(oneShot, errors);
  validateOneShotRefs(oneShot, errors);
  validateOneShotGraph(oneShot, errors);
  return errors;
}

type OneShotClue = MaterialisableOneShotInput["clues"][number];

type ClueIndexAcc = {
  clueById: Map<string, OneShotClue>;
  cluesBySceneId: Map<string, OneShotClue[]>;
  seenPerScene: Map<string, Set<string>>;
  expansionChars: number;
};

function addClueToScene(
  acc: ClueIndexAcc,
  sceneId: string,
  clue: OneShotClue,
): void {
  let seen = acc.seenPerScene.get(sceneId);
  if (!seen) {
    seen = new Set<string>();
    acc.seenPerScene.set(sceneId, seen);
  }
  if (seen.has(clue.id)) return;
  seen.add(clue.id);
  const list = acc.cluesBySceneId.get(sceneId) ?? [];
  list.push(clue);
  acc.cluesBySceneId.set(sceneId, list);
}

const clueBudgetError = (expansionChars: number): MaterialisationError => ({
  code: "PAYLOAD_TOO_LARGE",
  message: `Routed clue expansion (${expansionChars} chars) exceeds MAX_CLUE_EXPANSION_CHARS (${MAX_CLUE_EXPANSION_CHARS}).`,
  path: "clues",
});

function addClueRoutes(
  acc: ClueIndexAcc,
  clue: OneShotClue,
): MaterialisationError | null {
  acc.clueById.set(clue.id, clue);
  const baseLen = clue.text.length + (clue.label?.length ?? 0);
  for (const route of clue.routes) {
    acc.expansionChars += baseLen + route.method.length;
    if (acc.expansionChars > MAX_CLUE_EXPANSION_CHARS)
      return clueBudgetError(acc.expansionChars);
    addClueToScene(acc, route.sceneId, clue);
  }
  return null;
}

function addDirectSceneClues(
  acc: ClueIndexAcc,
  sc: MaterialisableOneShotScene,
): MaterialisationError | null {
  const seen = acc.seenPerScene.get(sc.id);
  for (const clueId of sc.clueIds) {
    const clue = seen?.has(clueId) ? undefined : acc.clueById.get(clueId);
    if (!clue) continue;
    acc.expansionChars += clue.text.length + (clue.label?.length ?? 0);
    if (acc.expansionChars > MAX_CLUE_EXPANSION_CHARS)
      return clueBudgetError(acc.expansionChars);
    addClueToScene(acc, sc.id, clue);
  }
  return null;
}

export function buildClueSceneIndex(
  os: MaterialisableOneShotInput,
):
  | { ok: true; cluesBySceneId: Map<string, OneShotClue[]> }
  | { ok: false; error: MaterialisationError } {
  const acc: ClueIndexAcc = {
    clueById: new Map(),
    cluesBySceneId: new Map(),
    seenPerScene: new Map(),
    expansionChars: 0,
  };
  for (const clue of os.clues) {
    const err = addClueRoutes(acc, clue);
    if (err) return { ok: false, error: err };
  }
  for (const sc of os.scenes) {
    const err = addDirectSceneClues(acc, sc);
    if (err) return { ok: false, error: err };
  }
  return { ok: true, cluesBySceneId: acc.cluesBySceneId };
}
