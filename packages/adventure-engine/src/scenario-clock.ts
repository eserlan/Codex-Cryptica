import type {
  CompilableClockSpec,
  CompilableClockStepMark,
  CompilableCompiledRouteEntry,
  CompilableCompiledRouteSummary,
  CompilableRouteStatus,
} from "./adventure-json/compiler/types";
import type { AdventureJsonV1 } from "./adventure-json/schema";
import type {
  AdventureSession,
  ClockAdvanceProposal,
  EventClockState,
  GmTimeLimit,
  PlayerClockProjection,
  ScenarioExtensionData,
} from "./types";
import { formatWorldElapsedMinutes } from "./world-time";

export const SCENARIO_EXTENSION_KEY = "com.codexcryptica.scenario" as const;

const ROUTE_STATUSES = new Set<CompilableRouteStatus>([
  "open",
  "locked",
  "closed-shortcut",
  "alternate-open",
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function finiteNumber(value: unknown, allowZero: boolean): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return (allowZero ? value >= 0 : value > 0) ? value : undefined;
}

function positiveInt(value: unknown, max = 100): number | undefined {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= max
    ? value
    : undefined;
}

function assignStrings<T extends object>(
  target: T,
  raw: Record<string, unknown>,
  keys: ReadonlyArray<keyof T & string>,
): void {
  for (const key of keys) {
    const val = cleanString(raw[key]);
    if (val !== undefined) {
      (target as Record<string, unknown>)[key] = val;
    }
  }
}

function assignNumbers<T extends object>(
  target: T,
  raw: Record<string, unknown>,
  specs: ReadonlyArray<readonly [keyof T & string, boolean]>,
): void {
  for (const [key, allowZero] of specs) {
    const val = finiteNumber(raw[key], allowZero);
    if (val !== undefined) {
      (target as Record<string, unknown>)[key] = val;
    }
  }
}

function parseStepMarks(value: unknown): CompilableClockStepMark[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const marks: CompilableClockStepMark[] = [];
  for (const item of value) {
    if (!isPlainRecord(item)) continue;
    const step = positiveInt(item.step, 100);
    const at = finiteNumber(item.at, true);
    if (step !== undefined && at !== undefined) {
      marks.push({ step, at });
    }
  }
  return marks.length > 0 ? marks : undefined;
}

function parseClockSpec(raw: unknown): CompilableClockSpec | undefined {
  if (!isPlainRecord(raw)) return undefined;
  if (raw.mode !== "time" && raw.mode !== "events") return undefined;
  if (typeof raw.hasTravelTimes !== "boolean") return undefined;

  const spec: CompilableClockSpec = {
    mode: raw.mode,
    hasTravelTimes: raw.hasTravelTimes,
  };
  assignStrings(spec, raw, [
    "unit",
    "unitLasts",
    "movedBy",
    "startsAt",
    "climaxAt",
  ]);
  assignNumbers(spec, raw, [
    ["length", false],
    ["fastestRouteCost", true],
    ["spareBudget", true],
    ["delayCost", false],
    ["midpointCost", true],
  ]);
  const steps = positiveInt(raw.steps);
  if (steps !== undefined) spec.steps = steps;
  const stepMarks = parseStepMarks(raw.stepMarks);
  if (stepMarks) spec.stepMarks = stepMarks;
  if (typeof raw.local === "boolean") spec.local = raw.local;
  return spec;
}

function parseRouteEntry(raw: unknown): CompilableCompiledRouteEntry | null {
  if (!isPlainRecord(raw)) return null;
  const from = cleanString(raw.from);
  const to = cleanString(raw.to);
  if (!from || !to || typeof raw.twoWay !== "boolean") return null;
  if (
    typeof raw.status !== "string" ||
    !ROUTE_STATUSES.has(raw.status as CompilableRouteStatus)
  ) {
    return null;
  }
  const entry: CompilableCompiledRouteEntry = {
    from,
    to,
    twoWay: raw.twoWay,
    status: raw.status as CompilableRouteStatus,
  };
  assignStrings(entry, raw, [
    "fromLocationId",
    "toLocationId",
    "unit",
    "opensAt",
    "gatedBy",
  ]);
  assignNumbers(entry, raw, [
    ["cost", false],
    ["pastLockCost", false],
  ]);
  return entry;
}

function parseRouteSummary(
  raw: unknown,
): CompilableCompiledRouteSummary | undefined {
  if (!isPlainRecord(raw)) return undefined;
  if (typeof raw.hasTravelTimes !== "boolean" || !Array.isArray(raw.entries)) {
    return undefined;
  }
  const summary: CompilableCompiledRouteSummary = {
    hasTravelTimes: raw.hasTravelTimes,
    entries: raw.entries
      .map(parseRouteEntry)
      .filter((entry): entry is CompilableCompiledRouteEntry => entry !== null),
  };
  assignStrings(summary, raw, [
    "unit",
    "entryPlace",
    "climaxPlace",
    "quickestApproachFrom",
  ]);
  assignNumbers(summary, raw, [["fastestRouteCost", true]]);
  if (typeof raw.assumesLocksOpen === "boolean") {
    summary.assumesLocksOpen = raw.assumesLocksOpen;
  }
  return summary;
}

/**
 * Safely read and structurally validate `extensions["com.codexcryptica.scenario"]`.
 * Returns `null` when absent or malformed.
 */
export function readScenarioExtension(
  pkg: AdventureJsonV1 | null | undefined,
): ScenarioExtensionData | null {
  const raw = pkg?.extensions?.[SCENARIO_EXTENSION_KEY];
  if (!isPlainRecord(raw)) return null;

  const data: ScenarioExtensionData = {};
  if (raw.prepMode === "full" || raw.prepMode === "horizon") {
    data.prepMode = raw.prepMode;
  }
  if (Array.isArray(raw.horizonRecordIds)) {
    data.horizonRecordIds = raw.horizonRecordIds.filter(
      (id): id is string => typeof id === "string" && id.trim().length > 0,
    );
  }
  const clockSpec = parseClockSpec(raw.clockSpec);
  if (clockSpec) data.clockSpec = clockSpec;
  const routeSummary = parseRouteSummary(raw.routeSummary);
  if (routeSummary) data.routeSummary = routeSummary;
  return data;
}

/** True iff the package represents an unexpanded Horizon scenario. */
export function isPackageUnexpandedHorizon(
  pkg: AdventureJsonV1 | null | undefined,
): boolean {
  if (!pkg) return false;
  const ext = readScenarioExtension(pkg);
  if (ext?.prepMode === "horizon") {
    return (ext.horizonRecordIds?.length ?? 0) > 0;
  }
  if (ext?.prepMode === "full") {
    return false;
  }
  return Boolean(
    pkg.unresolved?.some((entry) => entry.code === "HORIZON_NODE_UNEXPANDED"),
  );
}

/** Build initial runtime `EventClockState` for an `events` clock package. */
export function createEventClockFromSpec(
  clockSpec: CompilableClockSpec | undefined,
): EventClockState | undefined {
  if (!clockSpec || clockSpec.mode !== "events") return undefined;
  const steps = positiveInt(clockSpec.steps, 100);
  if (!steps) return undefined;
  const movedBy = cleanString(clockSpec.movedBy)?.slice(0, 240);
  return {
    version: 1,
    steps,
    currentStep: 0,
    ...(movedBy ? { movedBy } : {}),
    events: [],
  };
}

const UNIT_MINUTES: Record<string, number> = {
  minute: 1,
  hour: 60,
  day: 1440,
  week: 10080,
};

/**
 * Deterministically convert `elapsedMinutes` into clock units when `unitLasts`
 * names a standard duration (`"N minute(s)"`, `"N hour(s)"`, `"N day(s)"`,
 * `"N week(s)"`, `"an hour"`, `"a day"`, `"half a day"`). Returns `null` for
 * narrative or variable durations like `"a tide"` or `"varies"`.
 */
export function convertMinutesToClockUnits(
  elapsedMinutes: number,
  unitLasts: string | undefined,
): number | null {
  if (
    !Number.isFinite(elapsedMinutes) ||
    elapsedMinutes < 0 ||
    typeof unitLasts !== "string"
  ) {
    return null;
  }
  const trimmed = unitLasts.trim().toLowerCase();
  if (!trimmed) return null;

  const match =
    /^(?:(an?|half(?:\s+an?)?)|(\d+(?:\.\d+)?))\s+(minute|hour|day|week)s?$/i.exec(
      trimmed,
    );
  if (!match) return null;

  let quantity: number;
  if (match[1]) {
    quantity = match[1].startsWith("half") ? 0.5 : 1;
  } else {
    quantity = Number(match[2]);
    if (!Number.isFinite(quantity) || quantity <= 0) return null;
  }

  const multiplier = UNIT_MINUTES[match[3]!.toLowerCase()];
  if (!multiplier) return null;

  return Number((elapsedMinutes / (quantity * multiplier)).toFixed(4));
}

/** Pure event-clock reducer mirroring `applyTimeAdvance`. */
export function applyClockAdvance(
  session: AdventureSession,
  advance: ClockAdvanceProposal | undefined,
  turnId: string,
  maxStepsOverride?: number,
):
  | { ok: true; value: EventClockState | undefined }
  | { ok: false; reason: string } {
  if (!advance) return { ok: true, value: session.eventClock };
  const cause = typeof advance.cause === "string" ? advance.cause.trim() : "";
  if (
    session.status !== "active" ||
    !Number.isSafeInteger(advance.steps) ||
    advance.steps < 1 ||
    advance.steps > 4 ||
    !cause ||
    cause.length > 240
  ) {
    return { ok: false, reason: "invalid-event-clock-advance" };
  }
  const steps = session.eventClock?.steps ?? maxStepsOverride;
  if (!positiveInt(steps, 100)) {
    return { ok: false, reason: "no-event-clock" };
  }

  const previous = session.eventClock ?? {
    version: 1 as const,
    steps: steps!,
    currentStep: 0,
    events: [],
  };
  const fromStep = Math.max(0, Math.min(steps!, previous.currentStep));
  const toStep = Math.min(steps!, fromStep + advance.steps);

  return {
    ok: true,
    value: {
      version: 1,
      steps: steps!,
      currentStep: toStep,
      ...(previous.movedBy ? { movedBy: previous.movedBy } : {}),
      events: [
        ...previous.events,
        {
          id: `${turnId.slice(0, 140)}:clock`,
          turnId,
          fromStep,
          toStep,
          cause,
        },
      ].slice(-80),
    },
  };
}

function resolveEventMovedBy(
  ev: AdventureSession["eventClock"],
  clockSpec: CompilableClockSpec | undefined,
): string | undefined {
  return cleanString(ev?.movedBy) ?? cleanString(clockSpec?.movedBy);
}

function projectEventClock(
  ev: AdventureSession["eventClock"],
  clockSpec: CompilableClockSpec | undefined,
): PlayerClockProjection | null {
  const steps = ev ? ev.steps : clockSpec?.steps;
  if (!positiveInt(steps, 100)) return null;
  const currentStep = Math.max(0, Math.min(steps!, ev ? ev.currentStep : 0));
  const movedBy = resolveEventMovedBy(ev, clockSpec);
  return movedBy
    ? { mode: "events", steps: steps!, currentStep, movedBy }
    : { mode: "events", steps: steps!, currentStep };
}

function computeReachedMarks(
  stepMarks: readonly CompilableClockStepMark[] | undefined,
  elapsedUnits: number | null,
) {
  if (elapsedUnits === null || !stepMarks) return undefined;
  const reached = stepMarks
    .filter((mark) => mark.at <= elapsedUnits)
    .map(({ step, at }) => ({ step, at }));
  return reached.length > 0 ? reached : undefined;
}

function computeTimeUnits(
  elapsedMinutes: number,
  clockSpec: CompilableClockSpec,
) {
  const unitSource =
    clockSpec.unitLasts ?? (clockSpec.unit ? `1 ${clockSpec.unit}` : undefined);
  const elapsedUnits = convertMinutesToClockUnits(elapsedMinutes, unitSource);
  const remainingUnits =
    elapsedUnits !== null && clockSpec.length !== undefined
      ? Math.max(0, Number((clockSpec.length - elapsedUnits).toFixed(4)))
      : undefined;
  return {
    elapsedUnits: elapsedUnits ?? undefined,
    remainingUnits,
    reachedStepMarks: computeReachedMarks(clockSpec.stepMarks, elapsedUnits),
  };
}

function projectTimeClock(
  session: AdventureSession,
  clockSpec: CompilableClockSpec,
): PlayerClockProjection {
  const elapsedMinutes = Math.max(0, session.worldTime?.elapsedMinutes ?? 0);
  const out: PlayerClockProjection = {
    mode: "time",
    elapsedMinutes,
    elapsedLabel: formatWorldElapsedMinutes(elapsedMinutes),
    hasTravelTimes: Boolean(clockSpec.hasTravelTimes),
  };
  const optional = {
    unit: clockSpec.unit,
    length: clockSpec.length,
    unitLasts: clockSpec.unitLasts,
    local: clockSpec.local ? true : undefined,
    delayCost: clockSpec.delayCost,
    steps: clockSpec.steps,
    ...computeTimeUnits(elapsedMinutes, clockSpec),
  };
  for (const [k, v] of Object.entries(optional)) {
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/**
 * GM-only view of a `time` clock: the limit, what is left of it and what a delay
 * costs. Returns `null` for event clocks and for clocks without a length.
 */
export function projectGmTimeLimit(
  session: AdventureSession,
  clockSpec: CompilableClockSpec | undefined,
): GmTimeLimit | null {
  if (clockSpec?.mode !== "time" || clockSpec.length === undefined) return null;
  const { elapsedUnits, remainingUnits } = computeTimeUnits(
    Math.max(0, session.worldTime?.elapsedMinutes ?? 0),
    clockSpec,
  );
  return {
    limit: clockSpec.length,
    unit: clockSpec.unit ?? "units",
    ...(clockSpec.unitLasts ? { unitLasts: clockSpec.unitLasts } : {}),
    ...(elapsedUnits !== undefined ? { used: elapsedUnits } : {}),
    ...(remainingUnits !== undefined ? { left: remainingUnits } : {}),
    ...(clockSpec.delayCost !== undefined
      ? { longDelayCosts: clockSpec.delayCost }
      : {}),
  };
}

/**
 * Strict player-safe clock projection. Returns `null` when no clock exists.
 * Never returns `midpointCost`, `climaxAt`, `startsAt`, unreached future
 * `stepMarks`, or `eventClock.events[].cause`.
 */
export function projectPlayerClock(
  session: AdventureSession | null | undefined,
  pkg: AdventureJsonV1 | null | undefined,
): PlayerClockProjection | null {
  if (!session) return null;
  const clockSpec = readScenarioExtension(pkg)?.clockSpec;
  if (session.eventClock || clockSpec?.mode === "events") {
    return projectEventClock(session.eventClock, clockSpec);
  }
  if (clockSpec?.mode === "time") {
    return projectTimeClock(session, clockSpec);
  }
  return null;
}
