import {
  GRAPH_ANALYSIS_SECTIONS,
  type ComponentSortOrder,
  type ConnectionCountMode,
  type DraftPolicy,
  type GraphAnalysisSection,
} from "schema";
import {
  parseBooleanValue,
  parseBoundedIntValue,
  parseCleanTrimmedString,
  parseCommonDiagnosticArgs,
  parseDiagnosticsJsonObject,
  parseEnumValue,
  parseUniqueEnumArray,
} from "./diagnostics-shared";

const MAX_GRAPH_LIMIT = 50;
const MAX_UNDERCONNECTED_DEGREE = 100_000;
const MAX_REACHABILITY_ID_CHARS = 300;
const COMPONENT_SORT_VALUES = ["largest", "smallest"] as const;

export const PAGINATABLE_GRAPH_SECTIONS = new Set<GraphAnalysisSection>([
  "orphans",
  "disconnectedComponents",
  "hubs",
  "underconnected",
  "bridges",
  "articulationPoints",
  "relationshipDistribution",
]);

const ALLOWED_GRAPH_KEYS = new Set([
  "draftPolicy",
  "includeContainment",
  "countMode",
  "sections",
  "limit",
  "cursor",
  "underconnectedMaxDegree",
  "componentSort",
  "includeIsolatedComponents",
  "reachabilityFrom",
]);

export interface AnalyzeGraphRequest {
  draftPolicy: DraftPolicy;
  includeContainment: boolean;
  countMode: ConnectionCountMode;
  sections?: GraphAnalysisSection[];
  limit: number;
  offset: number;
  rawCursor?: string;
  underconnectedMaxDegree: number;
  componentSort: ComponentSortOrder;
  includeIsolatedComponents: boolean;
  reachabilityFrom?: string;
}

function isCursorValidForSections(
  rawCursor: string | undefined,
  sections: readonly GraphAnalysisSection[] | undefined,
): boolean {
  if (rawCursor === undefined) return true;
  return Boolean(
    sections &&
    sections.length === 1 &&
    PAGINATABLE_GRAPH_SECTIONS.has(sections[0]),
  );
}

function validateSectionPairings(
  sections: readonly GraphAnalysisSection[] | undefined,
  fields: {
    underconnectedMaxDegree?: number;
    componentSort?: ComponentSortOrder;
    includeIsolatedComponents?: boolean;
    reachabilityFrom?: string;
    rawCursor?: string;
  },
): boolean {
  if (!isCursorValidForSections(fields.rawCursor, sections)) return false;
  if (!sections) return true;
  const set = new Set(sections);
  const hasComponents = set.has("disconnectedComponents");
  const invalidUnder =
    fields.underconnectedMaxDegree !== undefined && !set.has("underconnected");
  const invalidSort = fields.componentSort !== undefined && !hasComponents;
  const invalidIsolated =
    fields.includeIsolatedComponents !== undefined && !hasComponents;
  const invalidReach =
    fields.reachabilityFrom !== undefined && !set.has("directedStats");
  return !(invalidUnder || invalidSort || invalidIsolated || invalidReach);
}

function parseGraphSectionOptions(obj: Record<string, unknown>) {
  const sections = parseUniqueEnumArray(
    obj,
    "sections",
    GRAPH_ANALYSIS_SECTIONS,
    GRAPH_ANALYSIS_SECTIONS.length,
  );
  const limit = parseBoundedIntValue(obj, "limit", 1, MAX_GRAPH_LIMIT);
  const underconnectedMaxDegree = parseBoundedIntValue(
    obj,
    "underconnectedMaxDegree",
    1,
    MAX_UNDERCONNECTED_DEGREE,
  );
  const componentSort = parseEnumValue(
    obj,
    "componentSort",
    COMPONENT_SORT_VALUES,
  );
  const includeIsolatedComponents = parseBooleanValue(
    obj,
    "includeIsolatedComponents",
  );
  const reachabilityFrom = parseCleanTrimmedString(
    obj,
    "reachabilityFrom",
    MAX_REACHABILITY_ID_CHARS,
  );
  if (
    sections === null ||
    limit === null ||
    underconnectedMaxDegree === null ||
    componentSort === null ||
    includeIsolatedComponents === null ||
    reachabilityFrom === null
  ) {
    return null;
  }
  return {
    sections,
    limit,
    underconnectedMaxDegree,
    componentSort,
    includeIsolatedComponents,
    reachabilityFrom,
  };
}

/** Strictly parses `analyze_graph` JSON arguments; returns `null` on any violation. */
export function parseAnalyzeGraphArgs(
  value: string,
): AnalyzeGraphRequest | null {
  const obj = parseDiagnosticsJsonObject(value);
  if (!obj || Object.keys(obj).some((k) => !ALLOWED_GRAPH_KEYS.has(k))) {
    return null;
  }
  const common = parseCommonDiagnosticArgs(obj);
  const opts = parseGraphSectionOptions(obj);
  if (!common || !opts) return null;
  if (
    !validateSectionPairings(opts.sections, {
      ...opts,
      rawCursor: common.rawCursor,
    })
  ) {
    return null;
  }
  return {
    ...common,
    ...(opts.sections !== undefined ? { sections: opts.sections } : {}),
    limit: opts.limit ?? 10,
    underconnectedMaxDegree: opts.underconnectedMaxDegree ?? 1,
    componentSort: opts.componentSort ?? "largest",
    includeIsolatedComponents: opts.includeIsolatedComponents ?? false,
    ...(opts.reachabilityFrom !== undefined
      ? { reachabilityFrom: opts.reachabilityFrom }
      : {}),
  };
}

export function buildGraphFingerprintPayload(req: AnalyzeGraphRequest) {
  return {
    tool: "analyze_graph",
    draftPolicy: req.draftPolicy,
    includeContainment: req.includeContainment,
    countMode: req.countMode,
    section: req.sections?.length === 1 ? req.sections[0] : null,
    underconnectedMaxDegree: req.underconnectedMaxDegree,
    componentSort: req.componentSort,
    includeIsolatedComponents: req.includeIsolatedComponents,
    reachabilityFrom: req.reachabilityFrom ?? null,
  };
}
