import { GRAPH_ANALYSIS_SECTIONS } from "schema";
import {
  MAX_ENTITY_LABEL_CHARS,
  normalizeEntityLabel,
} from "schema/src/labels";

const CURSOR_PATTERN = "^(?:0|[1-9]\\d{0,5}|v2:[A-Za-z0-9_-]+)$";
const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const AUDIT_CATEGORIES = [
  "missingImages",
  "missingDescriptions",
  "zeroConnections",
  "unlabelled",
  "incomplete",
];

const PAGINATABLE_GRAPH_SECTIONS = new Set([
  "orphans",
  "disconnectedComponents",
  "hubs",
  "underconnected",
  "bridges",
  "articulationPoints",
  "relationshipDistribution",
]);

const COMMON_PROPERTIES = {
  draftPolicy: {
    type: "string",
    enum: ["exclude", "include", "only"],
    description:
      "Draft handling before indexing: 'exclude' (default, matches Vault Audit), 'include', or 'only'.",
  },
  includeContainment: {
    type: "boolean",
    description:
      "When true, counts entity.parent links as child -> parent containment edges (type 'parent'). Default false.",
  },
  countMode: {
    type: "string",
    enum: ["edges", "neighbors"],
    description:
      "Connection degree counting mode: 'edges' (default) or 'neighbors' (distinct neighbour IDs).",
  },
};

const auditVaultTool = {
  name: "audit_vault",
  title: "Audit vault",
  description:
    "Return native Vault Audit counts (totalEntities, missingImages, missingDescriptions, zeroConnections, unlabelled, incomplete) and optional bounded/paginated compact entity lists per finding category in a single read-only call. Optional type and labels scopes are applied after full-vault connection indexing so cross-type and cross-label connections remain intact. Compact items never include body text, lore, summaries, or image paths. entries with hiddenFromPlayers: true are GM secrets players must not learn.",
  annotations: READ_ONLY_ANNOTATIONS,
  inputSchema: {
    type: "object",
    properties: {
      ...COMMON_PROPERTIES,
      type: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        description:
          "Optional case-insensitive entity type scope applied after full-vault connection indexing.",
      },
      labels: {
        type: "array",
        minItems: 1,
        maxItems: 20,
        items: {
          type: "string",
          minLength: 1,
          maxLength: MAX_ENTITY_LABEL_CHARS,
        },
        description:
          "Optional label scope (1-20 normalised labels) applied after full-vault connection indexing.",
      },
      labelMatch: {
        type: "string",
        enum: ["all", "any"],
        description:
          "How labels must match: 'all' (default) or 'any'. Only valid when labels is provided.",
      },
      categories: {
        type: "array",
        minItems: 1,
        maxItems: AUDIT_CATEGORIES.length,
        uniqueItems: true,
        items: {
          type: "string",
          enum: AUDIT_CATEGORIES,
        },
        description:
          "Optional unique finding categories to return in findings. Defaults limit to 10 when supplied.",
      },
      limit: {
        type: "integer",
        minimum: 0,
        maximum: 50,
        description:
          "Maximum compact entity refs per category (0-50; default 0 for counts-only, or 10 when categories is set).",
      },
      cursor: {
        type: "string",
        minLength: 1,
        maxLength: 512,
        pattern: CURSOR_PATTERN,
        description:
          "Pagination cursor from a previous audit_vault response. Only valid when categories has length 1 and limit >= 1.",
      },
    },
    additionalProperties: false,
  },
};

const analyzeGraphTool = {
  name: "analyze_graph",
  title: "Analyse connections",
  description:
    "Analyze structural vault graph topology and return bounded summaries across orphans, disconnectedComponents, hubs, degreeDistribution, relationshipDistribution, underconnected, bridges, articulationPoints, and directedStats (with optional reachabilityFrom). Distinguishes weak connectivity from directed reachability, isolated nodes from clusters of size >= 2, and multigraph parallel/reciprocal edges from true bridges. Compact items never include body text, lore, summaries, or image paths. entries with hiddenFromPlayers: true are GM secrets players must not learn.",
  annotations: READ_ONLY_ANNOTATIONS,
  inputSchema: {
    type: "object",
    properties: {
      ...COMMON_PROPERTIES,
      sections: {
        type: "array",
        minItems: 1,
        maxItems: GRAPH_ANALYSIS_SECTIONS.length,
        uniqueItems: true,
        items: {
          type: "string",
          enum: [...GRAPH_ANALYSIS_SECTIONS],
        },
        description:
          "Optional unique diagnostic sections to compute and return. Defaults to all 9 sections.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 50,
        description:
          "Maximum items returned per bounded section list and directedStats sources/sinks samples (1-50, default 10).",
      },
      cursor: {
        type: "string",
        minLength: 1,
        maxLength: 512,
        pattern: CURSOR_PATTERN,
        description:
          "Pagination cursor from a previous analyze_graph response. Only valid when sections names a single paginatable section.",
      },
      underconnectedMaxDegree: {
        type: "integer",
        minimum: 1,
        maximum: 100_000,
        description:
          "Upper inclusive degree threshold for non-orphan underconnected entities (1-100000, default 1). Rejected if sections excludes 'underconnected'.",
      },
      componentSort: {
        type: "string",
        enum: ["largest", "smallest"],
        description:
          "Sort order for cluster entries in disconnectedComponents: 'largest' (default) or 'smallest'. Rejected if sections excludes 'disconnectedComponents'.",
      },
      includeIsolatedComponents: {
        type: "boolean",
        description:
          "When true, includes size-1 components in disconnectedComponents.items. Default false. Rejected if sections excludes 'disconnectedComponents'.",
      },
      reachabilityFrom: {
        type: "string",
        minLength: 1,
        maxLength: 300,
        description:
          "Optional origin entity ID for directed vs undirected BFS reachability in directedStats. Rejected if sections excludes 'directedStats'.",
      },
    },
    additionalProperties: false,
  },
};

export const diagnosticsReadTools = [auditVaultTool, analyzeGraphTool];

const auditValidationSchema = {
  ...auditVaultTool.inputSchema,
  properties: {
    ...auditVaultTool.inputSchema.properties,
    type: {
      ...auditVaultTool.inputSchema.properties.type,
      noControlChars: true,
    },
    labels: {
      ...auditVaultTool.inputSchema.properties.labels,
      itemValidator: (item) => normalizeEntityLabel(item) !== null,
    },
  },
};

const analyzeGraphValidationSchema = {
  ...analyzeGraphTool.inputSchema,
  properties: {
    ...analyzeGraphTool.inputSchema.properties,
    reachabilityFrom: {
      ...analyzeGraphTool.inputSchema.properties.reachabilityFrom,
      noControlChars: true,
    },
  },
};

function hasUniqueItems(values) {
  return Array.isArray(values) && new Set(values).size === values.length;
}

function hasValidAuditCursor(input) {
  if (!Object.hasOwn(input, "cursor")) return true;
  const categories = input.categories;
  const fallbackLimit = categories ? 10 : 0;
  const limit = Object.hasOwn(input, "limit") ? input.limit : fallbackLimit;
  return Array.isArray(categories) && categories.length === 1 && limit >= 1;
}

function hasValidAuditPairing(input) {
  if (Object.hasOwn(input, "labelMatch") && !Object.hasOwn(input, "labels")) {
    return false;
  }
  if (Object.hasOwn(input, "categories") && !hasUniqueItems(input.categories)) {
    return false;
  }
  return hasValidAuditCursor(input);
}

function hasValidGraphCursor(input) {
  if (!Object.hasOwn(input, "cursor")) return true;
  const sections = input.sections;
  return (
    Array.isArray(sections) &&
    sections.length === 1 &&
    PAGINATABLE_GRAPH_SECTIONS.has(sections[0])
  );
}

function hasValidComponentOptions(input, set) {
  const hasComponents = set.has("disconnectedComponents");
  const badSort = Object.hasOwn(input, "componentSort") && !hasComponents;
  const badIsolated =
    Object.hasOwn(input, "includeIsolatedComponents") && !hasComponents;
  return !badSort && !badIsolated;
}

function hasValidGraphSectionOptions(input) {
  if (!Object.hasOwn(input, "sections")) return true;
  if (!hasUniqueItems(input.sections)) return false;
  const set = new Set(input.sections);
  const badUnder =
    Object.hasOwn(input, "underconnectedMaxDegree") &&
    !set.has("underconnected");
  const badReach =
    Object.hasOwn(input, "reachabilityFrom") && !set.has("directedStats");
  return !badUnder && !badReach && hasValidComponentOptions(input, set);
}

function hasValidGraphPairing(input) {
  return hasValidGraphCursor(input) && hasValidGraphSectionOptions(input);
}

export function encodeDiagnosticArgument(name, args, objectArgument) {
  const input = args === undefined ? {} : args;
  const isAudit = name === "audit_vault";
  const schema = isAudit ? auditValidationSchema : analyzeGraphValidationSchema;
  const encoded = objectArgument(schema, args);
  if (encoded === null) return null;
  const valid = isAudit
    ? hasValidAuditPairing(input)
    : hasValidGraphPairing(input);
  return valid ? encoded : null;
}
