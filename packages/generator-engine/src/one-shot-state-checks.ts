/**
 * Exact checks on the structured parts of a one-shot: who is where, which
 * decisions decide the ending, which theory a clue backs, what each route
 * out of a scene risks, and what each promise is about. These compare data,
 * so unlike the prose checks they do not guess.
 */

import { textOverlap } from "./one-shot-dedupe";
import { isConfined, sceneOrder, whereaboutsTimeline } from "./one-shot-state";
import type {
  OneShotAdventure,
  OneShotDecision,
  OneShotEnding,
  OneShotGap,
  OneShotWhereabout,
} from "./one-shot-types";

type GapCheck = (adventure: OneShotAdventure) => OneShotGap[];

const norm = (text?: string) => (text ?? "").toLowerCase().trim();

// ── Who is where ─────────────────────────────────────────────────────────

/** A change that needs a reason: freed or taken, or an object that moved. */
function needsReason(prev: OneShotWhereabout, next: OneShotWhereabout) {
  if (isConfined(prev.state) !== isConfined(next.state)) return true;
  return (
    next.kind === "object" &&
    !!prev.where &&
    !!next.where &&
    norm(prev.where) !== norm(next.where)
  );
}

function change(prev: OneShotWhereabout, next: OneShotWhereabout): string {
  return next.kind === "object" && prev.where !== next.where
    ? `moves from ${prev.where} to ${next.where}`
    : `goes from ${prev.state} to ${next.state}`;
}

/** Words that say something or someone was moved or came along. */
const MOVES =
  /\b(?:mov(?:e|es|ed|ing)|carr(?:y|ies|ied|ying)|br(?:ing|ings|inging|ought)|tak(?:e|es|en|ing)|took|remov\w+|haul\w*|drag\w*|lower(?:s|ed)|rais(?:es|ed)|lift\w*|f[ae]ll(?:s|en)?|s[aiu]nk(?:s|en)?|drift\w*|roll(?:s|ed)|sen(?:d|ds|t)|deliver\w*|st(?:eal|eals|ole|olen)|seiz\w+|fetch\w*|return\w*|arriv\w+|com(?:e|es|ing)|came|hand(?:s|ed)|g[ai]ve[sn]?|le(?:ave|aves|aving|ft)|transfer\w*|follow\w*|travel\w*|sail\w*|shift\w*|drop\w*|summon\w*|reloca\w+|transport\w*|plac(?:es|ed)|put(?:s)?|hides?|hid|slip\w*|walk\w*|r[au]ns?|rush\w*|hurr\w+|join\w*|accompan\w+|escort\w*|lead(?:s|ing)?|led|guid(?:es|ed)|visit\w*|meets?|met|enter\w*|appear\w*|emerg\w+|climb\w*|r[io]de(?:s)?|flee(?:s|ing)?|fled|escap\w+|reach\w*|go(?:es|ing|ne)?|went|driv\w+|drove|gather\w*|call(?:s|ed) (?:in|here|over)|lur\w+|invit\w+)\b/i;
/** Taking part from somewhere else. */
const FROM_AFAR =
  /\b(?:watch\w*|sp(?:eak|eaks|oke)|shout\w*|call\w*|messag\w+|letters?|word|radio\w*|broadcast\w*|listen\w*|hear[sd]?|signal\w*|direct\w*|testif\w+|visible|seen|sees|voice|remotely|screen|link|comms?|phones?)\b/i;
/** The place itself depends on what the party did. */
const DEPENDS = /\b(?:if|unless|otherwise|or)\b/i;
/** Carried by someone, so it goes where they go. */
const CARRIED =
  /\b(?:party|crew|characters|heroes|riders|belt|hands|pocket|possession)\b|^(?:with|carried)\b/i;

/** An object at another place whose "how" describes it but never moves it. */
function unexplainedMove(prev: OneShotWhereabout, next: OneShotWhereabout) {
  if (next.kind !== "object" || !prev.where || !next.where) return false;
  return (
    norm(prev.where) !== norm(next.where) &&
    textOverlap(prev.where, next.where) < SAME_PLACE &&
    ![prev.where, next.where].some((w) => DEPENDS.test(w) || CARRIED.test(w)) &&
    !MOVES.test(next.how ?? "")
  );
}

/** Two wordings of one place share at least this much. */
const SAME_PLACE = 0.25;

type Gap = (who: string, message: string) => OneShotGap;

type RouteState = Map<string, OneShotWhereabout>;

function checkSceneRoute(
  scene: OneShotAdventure["scenes"][number],
  state: RouteState,
  gap: Gap,
): { gaps: OneShotGap[]; state: RouteState } {
  const current = new Map(state);
  const gaps = [
    ...unexplainedChanges(scene, current, gap),
    ...stillHeld(scene, current, gap),
  ];
  for (const whereabouts of scene.exit ?? []) {
    current.set(whereabouts.who, whereabouts);
  }
  return { gaps, state: current };
}

function routeRoots(
  scenes: OneShotAdventure["scenes"],
  sceneIndex: Map<string, number>,
): number[] {
  const hasPredecessor = new Set(
    scenes.flatMap((scene) =>
      scene.next
        .map((id) => sceneIndex.get(id))
        .filter((index): index is number => index !== undefined),
    ),
  );
  return scenes.flatMap((_, index) =>
    hasPredecessor.has(index) ? [] : [index],
  );
}

function addRouteState(
  incoming: Map<string, RouteState>[],
  index: number,
  state: RouteState,
): void {
  const key = JSON.stringify(
    [...state.entries()].sort(([a], [b]) => a.localeCompare(b)),
  );
  incoming[index].set(key, state);
}

function propagateRouteStates(
  scene: OneShotAdventure["scenes"][number],
  sceneIndex: Map<string, number>,
  incoming: Map<string, RouteState>[],
  states: RouteState[],
): void {
  for (const nextId of scene.next) {
    const nextIndex = sceneIndex.get(nextId);
    if (nextIndex === undefined) continue;
    for (const state of states) addRouteState(incoming, nextIndex, state);
  }
}

/** Changes against the last known state that the scene never explains. */
function unexplainedChanges(
  scene: OneShotAdventure["scenes"][number],
  current: Map<string, OneShotWhereabout>,
  gap: Gap,
): OneShotGap[] {
  const gaps: OneShotGap[] = [];
  for (const w of scene.whereabouts ?? []) {
    const prev = current.get(w.who);
    if (prev && needsReason(prev, w) && (!w.how || unexplainedMove(prev, w))) {
      gaps.push(
        gap(
          w.who,
          `${change(prev, w)} in "${scene.title}" with no explanation. Say how it happened.`,
        ),
      );
    }
    current.set(w.who, w);
  }
  return gaps;
}

/** NPCs present in a scene while still held from an earlier one. */
function stillHeld(
  scene: OneShotAdventure["scenes"][number],
  current: Map<string, OneShotWhereabout>,
  gap: Gap,
): OneShotGap[] {
  const stated = new Set((scene.whereabouts ?? []).map((w) => w.who));
  return scene.npcIds.flatMap((id) => {
    const held = current.get(id);
    return held && isConfined(held.state) && !stated.has(id)
      ? [
          gap(
            id,
            `is in "${scene.title}" but is still ${held.state} from an earlier scene. Say how they got free, or leave them out.`,
          ),
        ]
      : [];
  });
}

/** "With the party" is wherever the scene is. */
const WITH_PARTY = /\b(?:party|crew|characters|heroes)\b/i;

/** The entry says what brings them in, or how they take part from where they are. */
const takesPart = ({ how, where }: OneShotWhereabout) =>
  !!how &&
  // "Returned there" is a move to the listed place, not to this scene.
  (MOVES.test(how.replace(/\b\w+ (?:back )?there\b/gi, "")) ||
    FROM_AFAR.test(how) ||
    DEPENDS.test(where ?? "") ||
    /\b(?:if|unless|otherwise)\b/i.test(how));

/** Someone who takes part in a scene but is listed at another place, with nothing to say how. */
export const checkPresence: GapCheck = (adventure) => {
  const names = new Map(adventure.npcs.map((n) => [n.id, n.name]));
  return adventure.scenes.flatMap((scene) =>
    (scene.whereabouts ?? [])
      .filter(
        (w) =>
          scene.npcIds.includes(w.who) &&
          names.has(w.who) &&
          !isConfined(w.state) &&
          !takesPart(w) &&
          !!w.where &&
          !!scene.location &&
          !WITH_PARTY.test(w.where) &&
          norm(w.where) !== norm(scene.location) &&
          textOverlap(w.where, `${scene.location} ${scene.title}`) === 0,
      )
      .map((w) => ({
        area: "npc" as const,
        id: w.who,
        message: `${names.get(w.who)} takes part in "${scene.title}" but is listed at ${w.where}. Correct where they are, or say in "how" what brings them in or how they take part from there.`,
      })),
  );
};

export const checkWhereabouts: GapCheck = (adventure) => {
  const gaps: OneShotGap[] = [];
  const names = new Map(adventure.npcs.map((n) => [n.id, n.name]));
  const gap: Gap = (who, message) => ({
    area: "npc",
    id: names.has(who) ? who : undefined,
    message: `${names.get(who) ?? who} ${message}`,
  });

  // Keep separate state snapshots for each reachable route. A shared scene
  // must agree with every way the party can arrive there.
  const sceneIndex = new Map(adventure.scenes.map((scene, i) => [scene.id, i]));
  const incoming = adventure.scenes.map(() => new Map<string, RouteState>());
  for (const root of routeRoots(adventure.scenes, sceneIndex)) {
    addRouteState(incoming, root, new Map());
  }

  const order = sceneOrder(
    adventure.scenes,
    (scene) => scene.id,
    (scene) => scene.next,
  );
  for (const i of order) {
    const scene = adventure.scenes[i];
    const states = incoming[i].size ? [...incoming[i].values()] : [new Map()];
    const checked = states.map((state) => checkSceneRoute(scene, state, gap));
    gaps.push(...checked.flatMap((route) => route.gaps));
    propagateRouteStates(
      scene,
      sceneIndex,
      incoming,
      checked.map((route) => route.state),
    );
  }

  const seen = new Set<string>();
  return gaps.filter((item) => {
    const key = `${item.area}:${item.id ?? ""}:${item.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

// ── Endings ──────────────────────────────────────────────────────────────

/** Every way the party can answer, skipping decisions that are never asked. */
function combinations(decisions: OneShotDecision[]): Record<string, boolean>[] {
  return decisions.reduce<Record<string, boolean>[]>(
    (all, d) =>
      all.flatMap((c) =>
        Object.entries(d.when ?? {}).every(([id, v]) => c[id] === v)
          ? [
              { ...c, [d.id]: true },
              { ...c, [d.id]: false },
            ]
          : [c],
      ),
    [{}],
  );
}

const matches = (e: OneShotEnding, combo: Record<string, boolean>) =>
  Object.entries(e.requires ?? {}).every(([id, value]) => combo[id] === value);

const describe = (combo: Record<string, boolean>) =>
  Object.entries(combo)
    .map(([id, value]) => `${id} ${value ? "yes" : "no"}`)
    .join(", ");

export const checkEndingCoverage: GapCheck = (adventure) => {
  const { endings, decisions } = adventure;
  if (endings.length < 2) return [];
  const gap = (message: string): OneShotGap => ({ area: "solution", message });
  if (!decisions?.length) {
    return [
      gap(
        "Name the 2–4 yes-or-no decisions that decide the ending, and which answers lead to each ending.",
      ),
    ];
  }
  const specific = endings.filter((e) => Object.keys(e.requires ?? {}).length);
  const fallbacks = endings.filter((e) => !specific.includes(e));
  const problems: string[] = [];
  if (fallbacks.length > 1) {
    problems.push(
      `${fallbacks.map((e) => `"${e.title}"`).join(" and ")} depend on no decision, so either could be the result.`,
    );
  }
  for (const combo of combinations(decisions)) {
    const hits = specific.filter((e) => matches(e, combo));
    if (hits.length > 1) {
      problems.push(
        `${hits.map((e) => `"${e.title}"`).join(" and ")} both happen when ${describe(combo)}.`,
      );
    } else if (!hits.length && !fallbacks.length) {
      problems.push(`No ending happens when ${describe(combo)}.`);
    }
  }
  return problems.slice(0, 3).map(gap);
};

// ── Mystery ──────────────────────────────────────────────────────────────

export const checkMystery: GapCheck = (adventure) => {
  const { theories, clues } = adventure;
  const gap = (message: string): OneShotGap => ({ area: "clue", message });
  if (!theories?.length) {
    return adventure.emphasis === "Investigation / mystery"
      ? [
          gap(
            "List at least two competing theories, the obvious one and the true one, and mark which clues support or rule out each.",
          ),
        ]
      : [];
  }
  const truths = theories.filter((t) => t.isTrue);
  const obvious =
    theories.find((t) => t.obvious) ?? theories.find((t) => !t.isTrue);
  const backing = (id: string) =>
    clues.filter((c) => c.supports?.includes(id)).length;
  return [
    ...(theories.length < 2
      ? [gap("Give the players at least two theories to choose between.")]
      : []),
    ...(truths.length === 1
      ? []
      : [gap("Exactly one theory must be the true one.")]),
    ...theories
      .filter(
        (t) =>
          !clues.some(
            (c) => c.supports?.includes(t.id) || c.contradicts?.includes(t.id),
          ),
      )
      .map((t) => gap(`No clue supports or rules out "${t.name}".`)),
    ...(obvious && !clues.some((c) => c.contradicts?.includes(obvious.id))
      ? [
          gap(
            `Nothing in the clues overturns the obvious theory, "${obvious.name}". Make at least one clue rule it out or change it.`,
          ),
        ]
      : []),
    ...(obvious &&
    !obvious.isTrue &&
    !backing(obvious.id) &&
    clues.some((c) => c.contradicts?.includes(obvious.id))
      ? [
          gap(
            `No clue points to the obvious theory, "${obvious.name}", so players have no reason to believe it. Make at least one clue support it.`,
          ),
        ]
      : []),
    ...(truths.length === 1 && backing(truths[0].id) < 2
      ? [gap(`Give "${truths[0].name}" at least two clues that support it.`)]
      : []),
  ];
};

// ── Routes ───────────────────────────────────────────────────────────────

export const checkRouteTradeoffs: GapCheck = (adventure) => {
  if (adventure.emphasis !== "Exploration") return [];
  const title = (id: string) =>
    adventure.scenes.find((s) => s.id === id)?.title ?? id;
  return adventure.scenes.flatMap((scene) => {
    const next = [...new Set(scene.next)];
    if (next.length < 2 || scene.kind === "climax") return [];
    const routes = scene.routes ?? [];
    const missing = next.filter((id) => !routes.some((r) => r.to === id));
    const gap = (message: string): OneShotGap => ({
      area: "scene",
      id: scene.id,
      message: `"${scene.title}": ${message}`,
    });
    if (missing.length) {
      return [
        gap(
          `say what each way onward risks and finds (missing ${missing.map(title).join(", ")}).`,
        ),
      ];
    }
    const same = routes.some((a, i) =>
      routes
        .slice(i + 1)
        .some(
          (b) =>
            textOverlap(a.risk, b.risk) >= 0.6 ||
            textOverlap(a.find, b.find) >= 0.6,
        ),
    );
    return same
      ? [
          gap(
            "its routes risk or find almost the same thing. Make them differ.",
          ),
        ]
      : [];
  });
};

// ── Promises ─────────────────────────────────────────────────────────────

export const checkThreadSubjects: GapCheck = (adventure) => {
  const timeline = whereaboutsTimeline(adventure);
  const confinedNpcs = new Set(
    timeline.flatMap((t) =>
      t.entries
        .filter((e) => e.kind === "npc" && isConfined(e.state))
        .map((e) => e.who),
    ),
  );
  const tracked = adventure.scenes.some((s) => s.whereabouts?.length);
  return (adventure.threads ?? [])
    .filter((t) => t.kind === "rescue")
    .flatMap((t): OneShotGap[] => {
      const person = adventure.npcs.find((n) => n.id === t.about);
      if (!person) {
        return [
          {
            area: "briefing",
            message: `"${t.setup}" is a rescue, but does not say who is to be rescued. Name them by NPC id.`,
          },
        ];
      }
      return tracked && !confinedNpcs.has(person.id)
        ? [
            {
              area: "briefing",
              message: `${person.name} is to be rescued, but no scene shows them trapped, captive or missing.`,
            },
          ]
        : [];
    });
};
