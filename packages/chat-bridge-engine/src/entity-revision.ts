import {
  normalizeEntityAliases,
  normalizeEntityLabels,
  sanitizeId,
} from "schema";
import {
  EDGE_TOKENS_PLACEHOLDER,
  edgeTokensOf,
  type EdgeTokens,
} from "./edges";
import {
  MAX_REPLY_CHARS,
  type SharedConnection,
  type SharedNote,
} from "./types";

const MAX_ENTITY_ALIASES = 16;
const MAX_ENTITY_LABELS = 64;
const MAX_LABEL_CHARS = 160;
const MAX_CONNECTIONS_CHARS = 20_000;
const EXCERPT_CHARS = 240;

/** Maximum character length returned per body field before truncation. */
const MAX_CONTENT_CHARS = 32_000;

function normalizeParentId(parent?: string | null): string | null {
  return typeof parent === "string" ? sanitizeId(parent) || null : null;
}

/** Fixed overhead left between the budgeted answer and `MAX_REPLY_CHARS`. */
const REPLY_OVERHEAD_CHARS = 200;

/** Effective double-escaped budget reserved before attaching `revision`. */
export const ENTITY_REPLY_BUDGET_CHARS = MAX_REPLY_CHARS - REPLY_OVERHEAD_CHARS;

function secrecyOf(item: { hidden?: boolean }) {
  return item.hidden ? { hiddenFromPlayers: true } : {};
}

function boundList(
  values: string[] | undefined,
  max: number,
  key: "aliases" | "labels",
  omittedKey: "aliasesOmitted" | "labelsOmitted",
) {
  const normalized =
    key === "aliases"
      ? normalizeEntityAliases(values)
      : normalizeEntityLabels(values);
  const kept = normalized.slice(0, max);
  const omitted = normalized.length - kept.length;
  return {
    [key]: kept,
    ...(omitted > 0 ? { [omittedKey]: omitted } : {}),
  };
}

const describeConnection = (link: SharedConnection, tokens?: EdgeTokens) => ({
  id: link.id,
  title: link.title.slice(0, EXCERPT_CHARS),
  type: link.type,
  direction: link.direction,
  relation: link.relation.slice(0, MAX_LABEL_CHARS),
  ...(link.label ? { label: link.label.slice(0, MAX_LABEL_CHARS) } : {}),
  ...secrecyOf(link),
  ...tokens,
});

/**
 * As many links as fit within `MAX_CONNECTIONS_CHARS`, and how many were left
 * out. Placeholders stand in for the edge tokens, which are as long.
 */
function describeBoundedConnections(connections: SharedConnection[]) {
  const kept: object[] = [];
  let size = 0;
  for (const link of connections) {
    const entry = describeConnection(
      link,
      link.edge && EDGE_TOKENS_PLACEHOLDER,
    );
    size += JSON.stringify(JSON.stringify(entry)).length;
    if (size > MAX_CONNECTIONS_CHARS) break;
    kept.push(entry);
  }
  const omitted = connections.length - kept.length;
  return {
    connections: kept,
    ...(omitted > 0 ? { connectionsOmitted: omitted } : {}),
  };
}

/** The same links, with the tokens that an edit of each has to name. */
export async function describeConnections(connections: SharedConnection[]) {
  const bounded = describeBoundedConnections(connections);
  const kept = connections.slice(0, bounded.connections.length);
  return {
    ...bounded,
    connections: await Promise.all(
      kept.map(async (link) =>
        describeConnection(link, link.edge && (await edgeTokensOf(link.edge))),
      ),
    ),
  };
}

/**
 * Computes the per-field character limit that `describe()` uses when building
 * a `get_entity` reply so `buildAnswer(limit)` fits within
 * `MAX_REPLY_CHARS - REPLY_OVERHEAD_CHARS` (leaving explicit room for the
 * worst-case `RESERVED_REVISION_FIELD_CHARS` revision field).
 *
 * Returns `null` when fixed metadata alone exceeds the budget (overflow).
 */
export function computeEntityTruncationLimit(
  note: SharedNote,
  connections: SharedConnection[],
  vaultId?: string,
): number | null {
  const links = describeBoundedConnections(connections);
  const aliases = boundList(
    note.aliases,
    MAX_ENTITY_ALIASES,
    "aliases",
    "aliasesOmitted",
  );
  const labels = boundList(
    note.labels,
    MAX_ENTITY_LABELS,
    "labels",
    "labelsOmitted",
  );
  const parentId = normalizeParentId(note.parentId);
  const imageCount = note.imageCount ?? 0;
  const hasImage = note.hasImage ?? imageCount > 0;
  const hiddenImageCount = note.hiddenImageCount ?? 0;
  const fixed = {
    ...(vaultId ? { vaultId } : {}),
    id: note.id,
    title: note.title.slice(0, EXCERPT_CHARS),
    type: note.type,
    ...secrecyOf(note),
    ...aliases,
    ...labels,
    parentId,
    hasImage,
    imageCount,
    ...(hiddenImageCount > 0 ? { hiddenImageCount } : {}),
  };
  const buildAnswer = (limit: number) =>
    JSON.stringify({
      ...fixed,
      text: note.content.slice(0, limit),
      ...(note.lore ? { gmOnlyLore: note.lore.slice(0, limit) } : {}),
      ...(Math.max(note.content.length, note.lore.length) > limit
        ? { truncated: true }
        : {}),
      ...links,
    });
  if (JSON.stringify(buildAnswer(0)).length > ENTITY_REPLY_BUDGET_CHARS) {
    return null;
  }
  let limit = MAX_CONTENT_CHARS;
  for (;;) {
    const answer = buildAnswer(limit);
    if (JSON.stringify(answer).length <= ENTITY_REPLY_BUDGET_CHARS) {
      return limit;
    }
    if (limit === 0) return null;
    limit = Math.floor(limit / 2);
  }
}

export type TruncatedFieldMask = "c" | "l" | "cl";
export type FieldReadCode = "c" | "l";

const TRUNCATED_SUFFIX_RE = /:t=(cl|c|l)$/;
const FIELD_READ_SUFFIX_RE = /:f=(c|l)$/;
const V1_FIELD_PROOF_RE = /^cc-field:(c|l):([a-fA-F0-9]{64})$/;

/** Maps an editable body field to its compact proof code (`c` or `l`). */
export function fieldReadCodeFor(
  field: "content" | "gmOnlyLore",
): FieldReadCode {
  return field === "content" ? "c" : "l";
}

/**
 * Derives a domain-separated SHA-256 digest binding the full-note content hash
 * to a completed contiguous read of `content` (`c`) or `gmOnlyLore` (`l`).
 */
export async function deriveFieldReadRevisionSha(
  contentSha256: string,
  fieldCode: FieldReadCode,
): Promise<string> {
  const bytes = new TextEncoder().encode(
    `cc-field:${fieldCode}:${contentSha256.toLowerCase()}`,
  );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/**
 * Formats a full-field-read revision proof:
 * - Unscoped v1: `cc-field:<c|l>:<derivedSha256>`
 * - Scoped v2:   `v2:<vaultTag16>:<derivedSha256>:f=<c|l>`
 */
export function formatFieldReadRevision(
  baseToken: string,
  fieldCode: FieldReadCode,
  isScoped: boolean,
): string {
  return isScoped
    ? `${baseToken}:f=${fieldCode}`
    : `cc-field:${fieldCode}:${baseToken}`;
}

export interface RevisionProofSplit {
  base: string;
  mask: TruncatedFieldMask | null;
  fieldRead: FieldReadCode | null;
  isV1FieldProof: boolean;
  invalidCombination: boolean;
}

/**
 * Splits truncation (`:t=<mask>`) and full-field-read (`:f=<c|l>` or
 * `cc-field:<c|l>:<sha256>`) proofs from a revision token. Rejects any token
 * that attempts to combine `:t=` with `:f=` or `cc-field:`.
 */
export function splitRevisionProofSuffix(
  presented: string,
): RevisionProofSplit {
  if (presented.startsWith("cc-field:")) {
    const match = V1_FIELD_PROOF_RE.exec(presented);
    if (!match) {
      return {
        base: presented,
        mask: null,
        fieldRead: null,
        isV1FieldProof: false,
        invalidCombination: true,
      };
    }
    return {
      base: match[2],
      mask: null,
      fieldRead: match[1] as FieldReadCode,
      isV1FieldProof: true,
      invalidCombination: false,
    };
  }
  const hasTrunc = TRUNCATED_SUFFIX_RE.test(presented);
  const fieldMatch = FIELD_READ_SUFFIX_RE.exec(presented);
  if (fieldMatch) {
    const base = presented.slice(0, fieldMatch.index);
    if (hasTrunc || TRUNCATED_SUFFIX_RE.test(base)) {
      return {
        base: presented,
        mask: null,
        fieldRead: null,
        isV1FieldProof: false,
        invalidCombination: true,
      };
    }
    return {
      base,
      mask: null,
      fieldRead: fieldMatch[1] as FieldReadCode,
      isV1FieldProof: false,
      invalidCombination: false,
    };
  }
  const { base, mask } = splitRevisionTruncationMask(presented);
  if (mask && FIELD_READ_SUFFIX_RE.test(base)) {
    return {
      base: presented,
      mask: null,
      fieldRead: null,
      isV1FieldProof: false,
      invalidCombination: true,
    };
  }
  return {
    base,
    mask,
    fieldRead: null,
    isV1FieldProof: false,
    invalidCombination: false,
  };
}

/** True iff `fieldRead` proves a complete contiguous read of `field`. */
export function isFieldProofAuthorizedFor(
  fieldRead: FieldReadCode | null,
  field: "content" | "gmOnlyLore",
): boolean {
  return fieldRead !== null && fieldRead === fieldReadCodeFor(field);
}

/** Computes the read-time truncation mask for a given per-field slice limit. */
export function truncatedFieldMaskForLimit(
  note: Pick<SharedNote, "content" | "lore">,
  limit: number,
): TruncatedFieldMask | null {
  return buildTruncatedMask(
    note.content.length > limit,
    note.lore.length > limit,
  );
}

/** Computes the read-time truncation mask by comparing a reply against its full note. */
export function truncatedFieldMaskForReply(
  note: Pick<SharedNote, "content" | "lore">,
  reply: { text?: unknown; gmOnlyLore?: unknown },
): TruncatedFieldMask | null {
  const sentContentLen = typeof reply.text === "string" ? reply.text.length : 0;
  const sentLoreLen =
    typeof reply.gmOnlyLore === "string" ? reply.gmOnlyLore.length : 0;
  return buildTruncatedMask(
    note.content.length > sentContentLen,
    note.lore.length > sentLoreLen,
  );
}

function buildTruncatedMask(
  contentTruncated: boolean,
  loreTruncated: boolean,
): TruncatedFieldMask | null {
  if (contentTruncated && loreTruncated) return "cl";
  if (contentTruncated) return "c";
  if (loreTruncated) return "l";
  return null;
}

/**
 * Derives a domain-separated SHA-256 digest binding the full-note content hash
 * to the read-time truncation mask so a client cannot strip or alter `:t=...`.
 */
export async function deriveTruncatedRevisionSha(
  contentSha256: string,
  mask: TruncatedFieldMask,
): Promise<string> {
  const bytes = new TextEncoder().encode(
    `cc-trunc:${mask}:${contentSha256.toLowerCase()}`,
  );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/** Splits an optional `:t=(c|l|cl)` read-truncation suffix from a revision token. */
function splitRevisionTruncationMask(presented: string): {
  base: string;
  mask: TruncatedFieldMask | null;
} {
  const match = TRUNCATED_SUFFIX_RE.exec(presented);
  if (!match) return { base: presented, mask: null };
  return {
    base: presented.slice(0, match.index),
    mask: match[1] as TruncatedFieldMask,
  };
}

/** True when the given body field was truncated in the read that issued `mask`. */
export function isFieldTruncatedInMask(
  mask: TruncatedFieldMask | null,
  field: "content" | "gmOnlyLore",
): boolean {
  if (!mask) return false;
  return field === "content"
    ? mask === "c" || mask === "cl"
    : mask === "l" || mask === "cl";
}

/**
 * True when `get_entity` would truncate the given body field (`content` or
 * `gmOnlyLore`) — either because it exceeds `MAX_CONTENT_CHARS` or because
 * JSON escaping / connections force a smaller slice limit.
 */
export function isNoteFieldTruncated(
  note: SharedNote,
  field: "content" | "gmOnlyLore",
  connections: SharedConnection[] = [],
  vaultId?: string,
): boolean {
  const value = field === "content" ? note.content : note.lore;
  if (value.length > MAX_CONTENT_CHARS) return true;
  const limit = computeEntityTruncationLimit(note, connections, vaultId);
  if (limit === null) return value.length > 0;
  return value.length > limit;
}
