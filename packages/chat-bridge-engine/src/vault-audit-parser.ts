import {
  normalizeEntityLabel,
  normalizeEntityLabels,
  type ConnectionCountMode,
  type DraftPolicy,
} from "schema";
import {
  parseBoundedIntValue,
  parseCleanTrimmedString,
  parseCommonDiagnosticArgs,
  parseDiagnosticsJsonObject,
  parseEnumValue,
  parseUniqueEnumArray,
} from "./diagnostics-shared";

const MAX_AUDIT_LIMIT = 50;
const MAX_AUDIT_LABELS = 20;
const MAX_ENTITY_TYPE_CHARS = 64;

export const AUDIT_CATEGORIES = [
  "missingImages",
  "missingDescriptions",
  "zeroConnections",
  "unlabelled",
  "incomplete",
] as const;

export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

const ALLOWED_AUDIT_KEYS = new Set([
  "draftPolicy",
  "includeContainment",
  "countMode",
  "type",
  "labels",
  "labelMatch",
  "categories",
  "limit",
  "cursor",
]);

const LABEL_MATCH_VALUES = ["all", "any"] as const;

export interface AuditVaultRequest {
  draftPolicy: DraftPolicy;
  includeContainment: boolean;
  countMode: ConnectionCountMode;
  type?: string;
  labels?: string[];
  labelMatch: "all" | "any";
  categories?: AuditCategory[];
  limit: number;
  offset: number;
  rawCursor?: string;
}

function parseAuditLabelsField(
  obj: Record<string, unknown>,
): string[] | undefined | null {
  if (!Object.hasOwn(obj, "labels")) return undefined;
  const raw = obj.labels;
  if (
    !Array.isArray(raw) ||
    raw.length === 0 ||
    raw.length > MAX_AUDIT_LABELS
  ) {
    return null;
  }
  for (const item of raw) {
    if (normalizeEntityLabel(item) === null) return null;
  }
  return normalizeEntityLabels(raw);
}

function parseAuditScopeFields(obj: Record<string, unknown>) {
  const rawType = parseCleanTrimmedString(obj, "type", MAX_ENTITY_TYPE_CHARS);
  const labels = parseAuditLabelsField(obj);
  const labelMatch = parseEnumValue(obj, "labelMatch", LABEL_MATCH_VALUES);
  if (rawType === null || labels === null || labelMatch === null) return null;
  if (labelMatch !== undefined && labels === undefined) return null;
  return {
    ...(rawType !== undefined ? { type: rawType.toLowerCase() } : {}),
    ...(labels !== undefined ? { labels } : {}),
    labelMatch: labelMatch ?? "all",
  };
}

function parseAuditOutputFields(
  obj: Record<string, unknown>,
  rawCursor: string | undefined,
) {
  const categories = parseUniqueEnumArray(
    obj,
    "categories",
    AUDIT_CATEGORIES,
    AUDIT_CATEGORIES.length,
  );
  const rawLimit = parseBoundedIntValue(obj, "limit", 0, MAX_AUDIT_LIMIT);
  if (categories === null || rawLimit === null) return null;
  const limit = rawLimit ?? (categories !== undefined ? 10 : 0);
  if (
    rawCursor !== undefined &&
    (categories === undefined || categories.length !== 1 || limit < 1)
  ) {
    return null;
  }
  return {
    ...(categories !== undefined ? { categories } : {}),
    limit,
  };
}

/** Strictly parses `audit_vault` JSON arguments; returns `null` on any violation. */
export function parseAuditVaultArgs(value: string): AuditVaultRequest | null {
  const obj = parseDiagnosticsJsonObject(value);
  if (!obj || Object.keys(obj).some((k) => !ALLOWED_AUDIT_KEYS.has(k))) {
    return null;
  }
  const common = parseCommonDiagnosticArgs(obj);
  const scope = parseAuditScopeFields(obj);
  if (!common || !scope) return null;
  const output = parseAuditOutputFields(obj, common.rawCursor);
  if (!output) return null;
  return { ...common, ...scope, ...output };
}

export function buildAuditFingerprintPayload(req: AuditVaultRequest) {
  return {
    tool: "audit_vault",
    draftPolicy: req.draftPolicy,
    includeContainment: req.includeContainment,
    countMode: req.countMode,
    type: req.type ?? null,
    labels: req.labels ?? null,
    labelMatch: req.labelMatch,
    category: req.categories?.length === 1 ? req.categories[0] : null,
  };
}
