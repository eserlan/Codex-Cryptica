import {
  isPackageUnexpandedHorizon,
  readScenarioExtension,
  type AdventureJsonV1,
  type CompilableClockSpec,
  type PlayerClockProjection,
} from "@codex/adventure-engine";

export interface PinnedPackageMeta {
  clockSpec: CompilableClockSpec | null;
  isUnexpandedHorizon: boolean;
}

export interface EventClockDisplay {
  total: number;
  current: number;
  percent: number;
  valueText: string;
  title: string;
  segmented: boolean;
  movedBy?: string;
}

export interface TimeClockDisplay {
  valueText: string;
  title: string;
  unit?: string;
  unitLasts?: string;
  showUnitLasts: boolean;
  local: boolean;
  delayText: string | null;
  marksText: string | null;
}

const MAX_SEGMENT_BARS = 16;

function formatClockNumber(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : String(Number(value.toFixed(2)));
}

function formatTimeBudgetText(
  clock: Extract<PlayerClockProjection, { mode: "time" }>,
): string | null {
  if (clock.length === undefined) return null;
  const unitLabel = clock.unit ?? "units";
  if (clock.elapsedUnits === undefined) {
    return `${formatClockNumber(clock.length)} ${unitLabel} budget`;
  }
  const remaining =
    clock.remainingUnits ?? Math.max(0, clock.length - clock.elapsedUnits);
  return `${formatClockNumber(remaining)} of ${formatClockNumber(clock.length)} ${unitLabel} left`;
}

/**
 * Derive player-safe clock specification and Horizon status from a pinned
 * `.v1.json` package without exposing GM-only scenario data.
 */
export function derivePinnedPackageMeta(
  pkg: AdventureJsonV1 | null | undefined,
): PinnedPackageMeta {
  if (!pkg) {
    return { clockSpec: null, isUnexpandedHorizon: false };
  }
  const ext = readScenarioExtension(pkg);
  return {
    clockSpec: ext?.clockSpec ?? null,
    isUnexpandedHorizon: isPackageUnexpandedHorizon(pkg),
  };
}

/** Derive player-safe display metadata for an `events` clock projection. */
export function deriveEventClockDisplay(
  clock: Extract<PlayerClockProjection, { mode: "events" }>,
): EventClockDisplay {
  const total = Math.max(1, clock.steps);
  const current = Math.max(0, Math.min(total, clock.currentStep));
  const valueText = `${current} of ${total} steps`;
  return {
    total,
    current,
    percent: Math.round((current / total) * 100),
    valueText,
    title: clock.movedBy
      ? `Event clock: ${valueText} (advances when ${clock.movedBy})`
      : `Event clock: ${valueText}`,
    segmented: total <= MAX_SEGMENT_BARS,
    ...(clock.movedBy ? { movedBy: clock.movedBy } : {}),
  };
}

/** Derive player-safe display metadata for a `time` clock projection. */
export function deriveTimeClockDisplay(
  clock: Extract<PlayerClockProjection, { mode: "time" }>,
): TimeClockDisplay {
  const budgetText = formatTimeBudgetText(clock);
  const unitSuffix = clock.unit ? ` ${clock.unit}` : "";
  const delayText =
    clock.delayCost !== undefined
      ? `Delay +${formatClockNumber(clock.delayCost)}${unitSuffix}`
      : null;
  const reachedCount = clock.reachedStepMarks?.length ?? 0;
  const marksText =
    reachedCount > 0
      ? `${reachedCount} ${reachedCount === 1 ? "mark" : "marks"} reached`
      : null;

  const titleParts = [`${clock.elapsedLabel} elapsed`];
  if (budgetText) titleParts.push(budgetText);
  if (clock.local) titleParts.push("Local clock");
  if (delayText) titleParts.push(delayText);

  return {
    valueText:
      budgetText && clock.elapsedUnits !== undefined
        ? budgetText
        : titleParts.slice(0, budgetText ? 2 : 1).join(" · "),
    title: titleParts.join(" · "),
    unit: clock.unit,
    unitLasts: clock.unitLasts,
    showUnitLasts: Boolean(clock.unitLasts && clock.elapsedUnits === undefined),
    local: Boolean(clock.local),
    delayText,
    marksText,
  };
}

/** One short line for the phone scene strip, where a full readout won't fit. */
export function clockStripText(clock: PlayerClockProjection): string {
  return clock.mode === "events"
    ? `Clock ${deriveEventClockDisplay(clock).valueText}`
    : deriveTimeClockDisplay(clock).valueText;
}
