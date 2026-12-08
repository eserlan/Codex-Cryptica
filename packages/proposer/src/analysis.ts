import type { Proposal } from "./types";

export const PROPOSER_MIN_CONFIDENCE = 0.6;
export const PROPOSER_MAX_CONTENT_CHARS = 4000;

export interface ConnectionTargetCandidate {
  id: string;
  name: string;
}

export interface ExistingConnectionSummary {
  id: string;
  title: string;
  label?: string;
}

export const CONNECTION_PROPOSER_SYSTEM_INSTRUCTION = `You are a lore expert assisting a writer.
Analyze the given "Source Entity" content and the list of "Available Target Entities".
Identify any POTENTIAL HIDDEN CONNECTIONS between the Source Entity and any Target Entity based on the semantic context.

You also have read-only local vault tools:
- \`get_connections\`: Inspect visible connections of the Source Entity or its existing neighbours to uncover 2-hop implied links.
- \`get_entity\`: Read the full visible lore for an existing neighbour or a candidate Target Entity before proposing a link.
- \`search_vault\`: Search visible vault records when names, factions, or locations need verification.

Criteria for a connection:
1. The Source Entity mentions the Target Entity by name or description, or shares an implied 2-hop relationship via an existing neighbour (verified with tools).
2. The Source Entity implies a relationship (e.g., location, faction member, rival, family) with the Target.
3. Only suggest connections that are NOT already listed under Existing Connected Entities or explicitly stated as WikiLinks.
4. Assign a confidence score (0.0 to 1.0). High confidence means explicit or tool-verified multi-hop evidence; Low means weak thematic link.
5. IMPORTANT: Output a MAXIMUM of ONE connection per Target Entity. Only provide the single most relevant or strongest connection if multiple exist.
6. CRITICAL: You MUST ONLY use "targetId" values that exactly match one of the IDs given in that request's "Available Target Entities" list. Never invent a target or propose an already-connected entity.

Output a JSON object with this schema:
{
  "connections": [
    {
      "targetId": "string (ID from Available Target Entities)",
      "type": "string (e.g. 'related_to', 'friendly', 'enemy', 'neutral', 'located_in', 'part_of')",
      "label": "string (short natural relationship name under 40 chars, e.g. 'Former Mentor', 'Sworn Enemy')",
      "reason": "string (short explanation)",
      "context": "string (snippet from source text or verified neighbour lore)",
      "confidence": number
    }
  ]
}

Only return the JSON. If no connections are found, return { "connections": [] }.`;

// The response is a JSON object with a "connections" array, not a bare
// top-level array — some providers' structured-output modes (OpenAI's
// json_schema mode included) require the schema root to be an object.
export const CONNECTIONS_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: ["connections"],
  properties: {
    connections: {
      type: "array",
      items: {
        type: "object",
        required: ["targetId", "type", "reason", "context", "confidence"],
        properties: {
          targetId: { type: "string" },
          type: { type: "string" },
          label: { type: "string" },
          reason: { type: "string" },
          context: { type: "string" },
          confidence: { type: "number" },
        },
      },
    },
  },
};

export function normalizeTargetId(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function readableConnectionType(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "Related";

  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function sanitizeConnectionLabel(
  value: unknown,
  fallbackType: unknown,
): string {
  const raw = typeof value === "string" ? value : "";
  const cleaned = raw
    .replace(/["'\n\r]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const fallback = readableConnectionType(fallbackType);

  if (!cleaned) return fallback;
  return cleaned.slice(0, 40).trim() || fallback;
}

export function truncateSourceContent(
  content: string,
  maxChars = PROPOSER_MAX_CONTENT_CHARS,
): string {
  if (content.length <= maxChars) return content;
  const sliced = content.slice(0, maxChars);
  const lastPeriod = sliced.lastIndexOf(".");
  if (lastPeriod > Math.floor(maxChars * 0.65)) {
    return sliced.slice(0, lastPeriod + 1);
  }
  return `${sliced}...`;
}

export function buildConnectionProposerPrompt(params: {
  entityId: string;
  entityTitle?: string;
  content: string;
  availableTargets: ConnectionTargetCandidate[];
  existingConnections?: ExistingConnectionSummary[];
  maxContentChars?: number;
}): string {
  const truncatedContent = truncateSourceContent(
    params.content,
    params.maxContentChars ?? PROPOSER_MAX_CONTENT_CHARS,
  );
  const sourceHeader = params.entityTitle?.trim()
    ? `Source Entity: ${params.entityTitle.trim()} (ID: ${params.entityId})`
    : `Source Entity ID: ${params.entityId}`;

  const existingSection =
    params.existingConnections && params.existingConnections.length > 0
      ? `\nExisting Connected Entities (already linked — DO NOT propose these; inspect via tools if useful for 2-hop links):\n${params.existingConnections
          .map((c) =>
            c.label
              ? `- ${c.title} (ID: ${c.id}, relation: ${c.label})`
              : `- ${c.title} (ID: ${c.id})`,
          )
          .join("\n")}\n`
      : "";

  const targetsList = params.availableTargets
    .map((t) => `- ${t.name} (ID: ${t.id})`)
    .join("\n");

  return `${sourceHeader}

Source Entity Content:
"""
${truncatedContent.replace(/"""/g, "''\"")}
"""
${existingSection}
Available Target Entities:
${targetsList}`;
}

function unwrapParsedPayload(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (
    parsed &&
    typeof parsed === "object" &&
    "connections" in parsed &&
    Array.isArray((parsed as { connections?: unknown }).connections)
  ) {
    return (parsed as { connections: unknown[] }).connections;
  }
  return [];
}

function extractRawProposals(rawText: string): unknown[] {
  const cleanedText = rawText.replace(/```(?:json)?|```/gi, "").trim();
  if (!cleanedText) return [];

  try {
    return unwrapParsedPayload(JSON.parse(cleanedText));
  } catch {
    // Fall back to extracting an embedded JSON object or array from prose.
  }

  const objectMatch = cleanedText.match(/\{[\s\S]*\}/);
  if (objectMatch) {
    try {
      const items = unwrapParsedPayload(JSON.parse(objectMatch[0]));
      if (items.length > 0) return items;
    } catch {
      // Try top-level array match below.
    }
  }

  const arrayMatch = cleanedText.match(/\[[\s\S]*\]/);
  if (arrayMatch) {
    try {
      return unwrapParsedPayload(JSON.parse(arrayMatch[0]));
    } catch {
      return [];
    }
  }

  return [];
}

export interface ParseProposalsOptions {
  vaultId: string;
  sourceId: string;
  availableTargets: ConnectionTargetCandidate[];
  excludedTargetIds?: ReadonlySet<string>;
  minConfidence?: number;
  now?: () => number;
}

interface RawProposalCandidate {
  targetId: string;
  type: string;
  label: string;
  context: string;
  reason: string;
  confidence: number;
}

function createTargetIdResolver(
  availableTargets: ConnectionTargetCandidate[],
): (rawId: string) => string | null {
  const validTargetIds = new Set(availableTargets.map((t) => t.id));
  const idToIdMap = new Map(
    availableTargets.map((t) => [t.id.toLowerCase(), t.id]),
  );
  const nameToIdMap = new Map(
    availableTargets.map((t) => [t.name.toLowerCase(), t.id]),
  );
  const slugToIdMap = new Map(
    availableTargets.map((t) => [normalizeTargetId(t.name), t.id]),
  );

  return (rawId: string) => {
    if (validTargetIds.has(rawId)) return rawId;
    const normalized = rawId.trim().toLowerCase();
    const slugified = normalizeTargetId(normalized);
    return (
      idToIdMap.get(normalized) ??
      nameToIdMap.get(normalized) ??
      slugToIdMap.get(normalized) ??
      slugToIdMap.get(slugified) ??
      null
    );
  };
}

function isValidRawProposal(
  raw: Record<string, unknown>,
  minConfidence: number,
): raw is Record<string, unknown> & { targetId: string; confidence: number } {
  return (
    typeof raw.targetId === "string" &&
    raw.targetId.trim().length > 0 &&
    typeof raw.confidence === "number" &&
    Number.isFinite(raw.confidence) &&
    raw.confidence >= minConfidence &&
    raw.confidence <= 1
  );
}

function nonEmptyText(
  value: unknown,
  fallback: string,
  trimResult = false,
): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (trimmed.length === 0) return fallback;
  return trimResult ? trimmed : value;
}

function toProposalCandidate(
  item: unknown,
  resolveTargetId: (rawId: string) => string | null,
  options: ParseProposalsOptions,
  minConfidence: number,
): RawProposalCandidate | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const raw = item as Record<string, unknown>;
  if (!isValidRawProposal(raw, minConfidence)) return null;

  const resolvedId = resolveTargetId(raw.targetId);
  if (
    !resolvedId ||
    resolvedId === options.sourceId ||
    options.excludedTargetIds?.has(resolvedId)
  ) {
    return null;
  }

  const type = nonEmptyText(raw.type, "related_to", true);
  return {
    targetId: resolvedId,
    type,
    label: sanitizeConnectionLabel(raw.label, type),
    context: typeof raw.context === "string" ? raw.context : "",
    reason: nonEmptyText(raw.reason, "AI detected semantic link"),
    confidence: raw.confidence,
  };
}

/**
 * Parses model JSON output, validates fields, resolves target IDs against
 * `availableTargets`, and strictly rejects self-links, duplicates, and
 * excluded connections.
 */
export function parseAndResolveProposals(
  rawText: string,
  options: ParseProposalsOptions,
): Proposal[] {
  const rawProposals = extractRawProposals(rawText);
  if (rawProposals.length === 0) return [];

  const minConfidence = options.minConfidence ?? PROPOSER_MIN_CONFIDENCE;
  const now = options.now ?? (() => Date.now());
  const resolveTargetId = createTargetIdResolver(options.availableTargets);
  const bestByTarget = new Map<string, RawProposalCandidate>();

  for (const item of rawProposals) {
    const candidate = toProposalCandidate(
      item,
      resolveTargetId,
      options,
      minConfidence,
    );
    if (!candidate) continue;

    const existing = bestByTarget.get(candidate.targetId);
    if (!existing || candidate.confidence > existing.confidence) {
      bestByTarget.set(candidate.targetId, candidate);
    }
  }

  return Array.from(bestByTarget.values()).map((candidate) => ({
    id: `${options.vaultId}:${options.sourceId}:${candidate.targetId}`,
    vaultId: options.vaultId,
    sourceId: options.sourceId,
    targetId: candidate.targetId,
    type: candidate.type,
    label: candidate.label,
    context: candidate.context,
    reason: candidate.reason,
    confidence: candidate.confidence,
    status: "pending",
    timestamp: now(),
  }));
}
