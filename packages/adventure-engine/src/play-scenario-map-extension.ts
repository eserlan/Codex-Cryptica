import type {
  PlayScenarioRouteStatus,
  ParsedClockSpec,
  ParsedRouteEntry,
  ParsedRouteSummary,
  ParsedScenarioExtension,
} from "./play-scenario-map-types";
import { type AdventureJsonV1 } from "./adventure-json";

const SCENARIO_EXTENSION_KEY = "com.codexcryptica.scenario";

const VALID_ROUTE_STATUSES = new Set<PlayScenarioRouteStatus>([
  "open",
  "locked",
  "closed-shortcut",
  "alternate-open",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function positiveFinite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function parseClockSpec(raw: unknown): ParsedClockSpec | undefined {
  if (!isPlainObject(raw)) return undefined;
  const mode =
    raw.mode === "events" || raw.mode === "time" ? raw.mode : undefined;
  const local = typeof raw.local === "boolean" ? raw.local : undefined;
  const hasTravelTimes =
    typeof raw.hasTravelTimes === "boolean" ? raw.hasTravelTimes : undefined;
  return { mode, local, hasTravelTimes, unit: cleanText(raw.unit) };
}

function parseRouteEntry(raw: unknown): ParsedRouteEntry | null {
  if (!isPlainObject(raw)) return null;
  const status = VALID_ROUTE_STATUSES.has(raw.status as PlayScenarioRouteStatus)
    ? (raw.status as PlayScenarioRouteStatus)
    : "open";
  return {
    fromLocationId: cleanText(raw.fromLocationId),
    toLocationId: cleanText(raw.toLocationId),
    from: cleanText(raw.from),
    to: cleanText(raw.to),
    twoWay: raw.twoWay === true,
    status,
    cost: positiveFinite(raw.cost),
    unit: cleanText(raw.unit),
    opensAt: cleanText(raw.opensAt),
    gatedBy: cleanText(raw.gatedBy),
    pastLockCost: positiveFinite(raw.pastLockCost),
  };
}

function parseRouteSummary(raw: unknown): ParsedRouteSummary | undefined {
  if (!isPlainObject(raw)) return undefined;
  const entries = Array.isArray(raw.entries)
    ? raw.entries
        .map(parseRouteEntry)
        .filter((e): e is ParsedRouteEntry => e !== null)
    : [];
  return {
    hasTravelTimes:
      typeof raw.hasTravelTimes === "boolean" ? raw.hasTravelTimes : undefined,
    unit: cleanText(raw.unit),
    entryPlace: cleanText(raw.entryPlace),
    climaxPlace: cleanText(raw.climaxPlace),
    shapeLabel: cleanText(raw.shapeLabel),
    entries,
  };
}

export function readScenarioExtension(
  pkg: AdventureJsonV1,
): ParsedScenarioExtension {
  const extensions = pkg.extensions;
  if (!isPlainObject(extensions)) return {};
  const rawExt = extensions[SCENARIO_EXTENSION_KEY];
  if (!isPlainObject(rawExt)) return {};
  const clockSpec = parseClockSpec(rawExt.clockSpec);
  const routeSummary = parseRouteSummary(rawExt.routeSummary);
  const shapeLabel = cleanText(rawExt.shapeLabel) ?? routeSummary?.shapeLabel;
  return { clockSpec, routeSummary, shapeLabel };
}
