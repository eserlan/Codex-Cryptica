/**
 * Staged AI generation for the Alien Race generator (#6068).
 *
 * The one-pass route holds every rule in one prompt, and the model
 * over-obeys: claims get hedged, limits are restated in every section and
 * sentences echo the rules back. This route writes the species in dependency
 * order, each stage seeing only the validated sections before it:
 *
 * 1. alien-biology: name, summary, visual cues, and the five sections about
 *    their body, mind and world.
 * 2. alien-society: culture, technology and beliefs.
 * 3. alien-play: outsiders, factions, weaknesses, naming, archetypes, hooks.
 * 4. coherence: assemble through parseAlienRaceResponse, run
 *    checkAlienRaceProse and one model review, then one repair of the named
 *    sections. A repair that does not parse or adds findings is dropped.
 *
 * A stage that stays unusable after its single retry returns null, and the
 * caller runs the one-pass route, which keeps its local fallback.
 * Cancellation throws and nothing partial is returned.
 */

import {
  ALIEN_RACE_CONTENT_SECTIONS,
  ALIEN_RACE_LORE_SECTIONS,
  checkAlienRaceProse,
  escapeRegExp,
  type AlienRaceProseFinding,
} from "./alien-race-prose-checks";
import {
  BIOLOGY_SECTIONS,
  PLAY_SECTIONS,
  SOCIETY_SECTIONS,
  biologyMessage,
  playMessage,
  repairMessage,
  reviewMessage,
  societyMessage,
  type AlienEstablished,
  type AlienSectionName,
  type AlienSections,
} from "./alien-race-staged-prompts";
import {
  buildAlienRaceBrief,
  parseAlienRaceResponse,
  type AlienRaceBrief,
  type AlienRaceGeneratorOptions,
} from "./public-alien-race";
import { ALIEN_RACE_SYSTEM_INSTRUCTION } from "./public-alien-race-rules";
import type { PublicGeneratorOutput } from "./public-generator-types";
import { BANNED_NAMES } from "./public-npc-constants";
import {
  FIXING_DETAIL,
  ONE_PASS_DETAIL,
  StagedProgress,
  type StagedProgressStep,
} from "./staged-progress";
import {
  askModel,
  isAbort,
  readJsonObject,
  runCheckedStage,
  throwIfAborted,
  type DraftCheck,
  type JsonObject,
} from "./staged-runtime";

type AlienStageId = "alien-biology" | "alien-society" | "alien-play";

export interface AlienRaceStagedDeps {
  complete: (systemInstruction: string, userMessage: string) => Promise<string>;
  signal?: AbortSignal;
  onProgress?: (steps: StagedProgressStep[]) => void;
  /** Add why a stage gave up to its step (dev and staging only). */
  showReasons?: boolean;
  onStats?: (stats: AlienRaceStagedStats) => void;
}

export interface AlienRaceStagedStats {
  outcome: "staged" | "fell-back";
  aiCalls: number;
  repairedStages: AlienStageId[];
  stoppedAt?: AlienStageId | "assembly";
  reviewSkipped: boolean;
  coherenceRepaired: boolean;
  /** Finding kinds left after the coherence stage, never the text. */
  remainingFindings: string[];
}

const STEPS: ReadonlyArray<{
  id: AlienStageId | "coherence";
  label: string;
}> = [
  { id: "alien-biology", label: "A body, a mind and a world" },
  { id: "alien-society", label: "A society with a history" },
  { id: "alien-play", label: "Factions, names and hooks" },
  { id: "coherence", label: "Checking it all fits together" },
];

const ALL_SECTIONS: readonly AlienSectionName[] = [
  ...ALIEN_RACE_CONTENT_SECTIONS,
  ...ALIEN_RACE_LORE_SECTIONS,
];
/** A section body shorter than this many words is not a section. */
const MIN_SECTION_WORDS = 25;
const MAX_REVIEW_ISSUES = 6;
/**
 * A repaired section longer than this is a runaway reply, not a section.
 * There is no cap on how many sections a repair rewrites: hedging and
 * repetition can touch any of them.
 */
const MAX_SECTION_LENGTH = 5000;

interface RunState {
  progress: StagedProgress<AlienStageId | "coherence">;
  stats: AlienRaceStagedStats & { repairedStages: AlienStageId[] };
}

interface Drafts {
  established: AlienEstablished;
  labels: string[];
  connections: string[];
  visualCues: unknown;
}

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function readSections(
  data: JsonObject,
  names: readonly AlienSectionName[],
): AlienSections {
  const raw = data.sections;
  const sections: AlienSections = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return sections;
  for (const name of names) {
    // Models sometimes repeat the heading inside the body.
    const body = str((raw as JsonObject)[name])
      .replace(new RegExp(`^#{1,6}\\s*${escapeRegExp(name)}\\s*\\n`), "")
      .trim();
    if (body) sections[name] = body;
  }
  return sections;
}

function sectionProblems(
  data: JsonObject,
  names: readonly AlienSectionName[],
): string[] {
  const sections = readSections(data, names);
  return names
    .filter(
      (name) => (sections[name]?.split(/\s+/).length ?? 0) < MIN_SECTION_WORDS,
    )
    .map((name) => `"${name}" is missing or too short`);
}

type MarkdownFence = { marker: "`" | "~"; length: number };

function updateMarkdownFence(
  line: string,
  fence: MarkdownFence | undefined,
): { matched: boolean; fence: MarkdownFence | undefined } {
  const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if (!match) return { matched: false, fence };

  const marker = match[1]![0] as MarkdownFence["marker"];
  const rest = match[2]!;
  if (fence) {
    const closesFence =
      marker === fence.marker &&
      match[1]!.length >= fence.length &&
      !rest.trim();
    return { matched: true, fence: closesFence ? undefined : fence };
  }

  // CommonMark forbids backticks in a backtick fence's info string.
  const opensFence = marker !== "`" || !rest.includes("`");
  return {
    matched: true,
    fence: opensFence ? { marker, length: match[1]!.length } : undefined,
  };
}

function adventureHookCount(body: string): number {
  let fence: MarkdownFence | undefined;
  let count = 0;
  for (const line of body.split(/\r?\n/)) {
    const state = updateMarkdownFence(line, fence);
    fence = state.fence;
    if (state.matched || fence) continue;
    if (/^ {0,3}(?:[-*+]\s+|\d+[.)]\s+)/.test(line)) count++;
  }
  return count;
}

function playSectionProblems(data: JsonObject): string[] {
  const problems = sectionProblems(data, PLAY_SECTIONS);
  const hooks = readSections(data, ["Adventure Hooks"])["Adventure Hooks"];
  if (hooks && adventureHookCount(hooks) < 3) {
    problems.push('"Adventure Hooks" must contain at least three list items');
  }
  return problems;
}

function checkBiology(avoidNames: readonly string[]) {
  const forbidden = new Set(
    [...BANNED_NAMES, ...avoidNames].map((n) => n.trim().toLowerCase()),
  );
  return (data: JsonObject): DraftCheck => {
    const hard = sectionProblems(data, BIOLOGY_SECTIONS);
    const title = str(data.title);
    if (!title) hard.push('"title" is missing');
    else if (forbidden.has(title.toLowerCase())) {
      hard.push(`"${title}" is a banned name; choose another`);
    }
    if (!str(data.summary)) hard.push('"summary" is missing');
    return { hard, soft: [] };
  };
}

const checkSections =
  (names: readonly AlienSectionName[]) =>
  (data: JsonObject): DraftCheck => ({
    hard: sectionProblems(data, names),
    soft: [],
  });

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string" && !!v.trim())
    : [];
}

function markdown(sections: AlienSections, names: readonly string[]): string {
  return names
    .map((name) => `## ${name}\n${sections[name as AlienSectionName] ?? ""}`)
    .join("\n\n");
}

function render(
  drafts: Drafts,
  avoidNames: readonly string[],
): PublicGeneratorOutput | null {
  const { established } = drafts;
  try {
    return parseAlienRaceResponse(
      JSON.stringify({
        title: established.title,
        summary: established.summary,
        labels: drafts.labels,
        connections: drafts.connections,
        content: markdown(established.sections, ALIEN_RACE_CONTENT_SECTIONS),
        lore: markdown(established.sections, ALIEN_RACE_LORE_SECTIONS),
        visualCues: drafts.visualCues,
      }),
      avoidNames,
    );
  } catch {
    return null;
  }
}

function findingsOf(drafts: Drafts): AlienRaceProseFinding[] {
  const { sections } = drafts.established;
  return checkAlienRaceProse({
    content: markdown(sections, ALIEN_RACE_CONTENT_SECTIONS),
    lore: markdown(sections, ALIEN_RACE_LORE_SECTIONS),
  });
}

function createStageRunner(deps: AlienRaceStagedDeps, run: RunState) {
  return async (
    id: AlienStageId,
    message: string,
    check: (data: JsonObject) => DraftCheck,
  ): Promise<JsonObject | null> => {
    let lastHard: string[] = [];
    const result = await runCheckedStage(
      deps.complete,
      run,
      {
        id,
        system: ALIEN_RACE_SYSTEM_INSTRUCTION,
        message,
        check: (data) => {
          const found = check(data);
          lastHard = found.hard;
          return found;
        },
      },
      deps.signal,
    );
    if (!result) {
      run.stats.stoppedAt = id;
      if (deps.showReasons) {
        const reason = lastHard.length
          ? lastHard.join("; ")
          : "the reply was not a usable JSON object";
        run.progress.set(id, "fallback", `${ONE_PASS_DETAIL} (${reason})`);
      }
      return null;
    }
    throwIfAborted(deps.signal);
    return result.data;
  };
}

interface ReviewIssue {
  section?: string;
  problem: string;
}

/** Issues from a review reply: known sections only, at most six. */
// fallow-ignore-next-line code-duplication
function readReview(reply: string): ReviewIssue[] | null {
  const data = readJsonObject(reply);
  if (!data || !Array.isArray(data.issues)) return null;
  return data.issues
    .map((raw) => {
      const issue = (raw ?? {}) as JsonObject;
      return { section: str(issue.section), problem: str(issue.problem) };
    })
    .filter(
      (i) => ALL_SECTIONS.includes(i.section as AlienSectionName) && i.problem,
    )
    .slice(0, MAX_REVIEW_ISSUES);
}

/** The drafts with the replacement sections applied, or null if none is usable. */
function applyRepair(drafts: Drafts, reply: string): Drafts | null {
  const raw = readJsonObject(reply)?.sections;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as JsonObject).filter(([name, body]) => {
    if (
      !ALL_SECTIONS.includes(name as AlienSectionName) ||
      !str(body) ||
      str(body).length > MAX_SECTION_LENGTH
    ) {
      return false;
    }
    const replacement = { sections: { [name]: str(body) } };
    return (
      sectionProblems(replacement, [name as AlienSectionName]).length === 0 &&
      (name !== "Adventure Hooks" || adventureHookCount(str(body)) >= 3)
    );
  });
  if (!entries.length) return null;
  const sections = { ...drafts.established.sections };
  for (const [name, body] of entries) {
    sections[name as AlienSectionName] = str(body);
  }
  return { ...drafts, established: { ...drafts.established, sections } };
}

async function ask<T>(
  deps: AlienRaceStagedDeps,
  run: RunState,
  message: string,
  read: (reply: string) => T | null,
): Promise<T | null> {
  try {
    return await askModel(
      () => {
        run.stats.aiCalls++;
        return deps.complete(ALIEN_RACE_SYSTEM_INSTRUCTION, message);
      },
      read,
      { signal: deps.signal, attempts: 2 },
    );
  } catch (err) {
    if (isAbort(err, deps.signal)) throw err;
    return null;
  }
}

async function finishCoherence(
  deps: AlienRaceStagedDeps,
  run: RunState,
  brief: AlienRaceBrief,
  drafts: Drafts,
  avoidNames: readonly string[],
): Promise<PublicGeneratorOutput | null> {
  run.progress.set("coherence", "active");
  const output = render(drafts, avoidNames);
  if (!output) {
    run.progress.abandon("coherence", ONE_PASS_DETAIL);
    run.stats.stoppedAt = "assembly";
    return null;
  }
  const before = findingsOf(drafts);
  const reviewed = await ask(
    deps,
    run,
    reviewMessage(brief, drafts.established, before),
    readReview,
  );
  throwIfAborted(deps.signal);
  if (reviewed === null) run.stats.reviewSkipped = true;
  const issues: ReviewIssue[] = [
    ...before.map((f) => ({ section: f.section, problem: f.detail })),
    ...(reviewed ?? []),
  ];
  let result = output;
  let remaining = before;
  if (issues.length) {
    run.progress.set("coherence", "active", FIXING_DETAIL);
    const fixed = await ask(
      deps,
      run,
      repairMessage(brief, drafts.established, issues),
      (reply) => applyRepair(drafts, reply),
    );
    throwIfAborted(deps.signal);
    const repaired = fixed ? render(fixed, avoidNames) : null;
    const after = fixed ? findingsOf(fixed) : before;
    if (repaired && after.length <= before.length) {
      result = repaired;
      remaining = after;
      run.stats.coherenceRepaired = true;
    }
  }
  run.stats.remainingFindings = [...new Set(remaining.map((f) => f.kind))];
  run.progress.set("coherence", "done");
  return result;
}

async function runStaged(
  options: AlienRaceGeneratorOptions,
  deps: AlienRaceStagedDeps,
  run: RunState,
): Promise<PublicGeneratorOutput | null> {
  const brief = buildAlienRaceBrief(options);
  const avoidNames = options.avoidNames ?? [];
  const stage = createStageRunner(deps, run);

  const biology = await stage(
    "alien-biology",
    biologyMessage(brief),
    checkBiology(avoidNames),
  );
  if (!biology) return null;
  const established: AlienEstablished = {
    title: str(biology.title),
    summary: str(biology.summary),
    sections: readSections(biology, BIOLOGY_SECTIONS),
  };

  const society = await stage(
    "alien-society",
    societyMessage(brief, established),
    checkSections(SOCIETY_SECTIONS),
  );
  if (!society) return null;
  Object.assign(established.sections, readSections(society, SOCIETY_SECTIONS));

  const play = await stage(
    "alien-play",
    playMessage(brief, established),
    (data) => ({ hard: playSectionProblems(data), soft: [] }),
  );
  if (!play) return null;
  Object.assign(established.sections, readSections(play, PLAY_SECTIONS));

  return finishCoherence(
    deps,
    run,
    brief,
    {
      established,
      labels: strings(play.labels),
      connections: strings(play.connections),
      visualCues: biology.visualCues,
    },
    avoidNames,
  );
}

/**
 * Generate an alien species in stages, or null so the caller can run the
 * one-pass route. Throws on cancellation.
 */
export async function generateAlienRaceStaged(
  options: AlienRaceGeneratorOptions,
  deps: AlienRaceStagedDeps,
): Promise<PublicGeneratorOutput | null> {
  const run: RunState = {
    progress: new StagedProgress(STEPS, deps.onProgress),
    stats: {
      outcome: "fell-back",
      aiCalls: 0,
      repairedStages: [],
      reviewSkipped: false,
      coherenceRepaired: false,
      remainingFindings: [],
    },
  };
  const output = await runStaged(options, deps, run);
  if (output) run.stats.outcome = "staged";
  deps.onStats?.(run.stats);
  return output;
}
