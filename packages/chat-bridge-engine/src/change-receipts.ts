export const MAX_CHANGE_RECEIPTS = 200;
export const CHANGE_RECEIPT_TTL_MS = 30 * 86_400_000;

export type ChangeReceiptOutcome =
  | "applied"
  | "discarded"
  | "failed"
  | "conflicted";

export type ChangeReceiptKind =
  | "edit"
  | "labels"
  | "aliases"
  | "move"
  | "entry"
  | "link"
  | "relationship"
  | "image-transfer";

export interface ChangeReceipt {
  requestId: string;
  payloadHash: string;
  kind: ChangeReceiptKind;
  outcome: ChangeReceiptOutcome;
  at: number;
  grantId?: string;
}

export type RequestReplayClassification =
  | { state: "new" }
  | { state: "pending" }
  | { state: "held"; problem: string }
  | { state: "applied" }
  | { state: "conflicted" }
  | { state: "failed" }
  | { state: "discarded" }
  | { state: "id_reused" };

const VALID_KINDS = new Set<string>([
  "edit",
  "labels",
  "aliases",
  "move",
  "entry",
  "link",
  "relationship",
  "image-transfer",
]);

const VALID_OUTCOMES = new Set<string>([
  "applied",
  "discarded",
  "failed",
  "conflicted",
]);

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

/** Computes lowercase SHA-256 hex digest of a canonical payload string. */
export async function hashChangePayload(
  canonicalPayload: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalPayload);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function sanitizeReceipt(raw: unknown): ChangeReceipt | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  if (
    typeof item.requestId !== "string" ||
    item.requestId.trim().length === 0
  ) {
    return null;
  }
  if (
    typeof item.payloadHash !== "string" ||
    !SHA256_HEX_RE.test(item.payloadHash)
  ) {
    return null;
  }
  if (typeof item.kind !== "string" || !VALID_KINDS.has(item.kind)) return null;
  if (typeof item.outcome !== "string" || !VALID_OUTCOMES.has(item.outcome)) {
    return null;
  }
  if (typeof item.at !== "number" || !Number.isFinite(item.at)) return null;
  const receipt: ChangeReceipt = {
    requestId: item.requestId,
    payloadHash: item.payloadHash,
    kind: item.kind as ChangeReceiptKind,
    outcome: item.outcome as ChangeReceiptOutcome,
    at: item.at,
  };
  if (typeof item.grantId === "string" && item.grantId.trim().length > 0) {
    receipt.grantId = item.grantId;
  }
  return receipt;
}

/** Collision-free identity key for a queued change or receipt within a vault. */
export function changeIdentityKey(requestId: string, grantId?: string): string {
  return grantId === undefined
    ? `\0legacy\0${requestId}`
    : `g:${grantId}\0${requestId}`;
}

/** Matches a queued change or receipt by `(requestId, grantId?)` without collapsing legacy `undefined` into a scoped grant. */
export function matchesChangeIdentity(
  item: { requestId: string; grantId?: string },
  requestId: string,
  grantId?: string,
): boolean {
  return (
    item.requestId === requestId &&
    (item.grantId ?? undefined) === (grantId ?? undefined)
  );
}

const receiptScopeKey = (
  receipt: Pick<ChangeReceipt, "requestId" | "grantId">,
) => changeIdentityKey(receipt.requestId, receipt.grantId);

/**
 * Validates, deduplicates, prunes expired entries (> 30 days), and enforces the
 * 200-entry retention cap. Corrupt inputs degrade safely to `[]`.
 */
export function pruneReceipts(raw: unknown, now = Date.now()): ChangeReceipt[] {
  if (!Array.isArray(raw)) return [];
  const cutoff = now - CHANGE_RECEIPT_TTL_MS;
  const byKey = new Map<string, { receipt: ChangeReceipt; order: number }>();
  for (let i = 0; i < raw.length; i++) {
    const clean = sanitizeReceipt(raw[i]);
    if (!clean || clean.at < cutoff) continue;
    const key = receiptScopeKey(clean);
    const prev = byKey.get(key);
    if (!prev || clean.at >= prev.receipt.at) {
      byKey.set(key, { receipt: clean, order: i });
    }
  }
  const ordered = [...byKey.values()].sort(
    (a, b) => a.receipt.at - b.receipt.at || a.order - b.order,
  );
  return ordered.slice(-MAX_CHANGE_RECEIPTS).map((entry) => entry.receipt);
}

/** Inserts or updates a receipt and enforces retention/TTL limits. */
export function upsertReceipt(
  raw: unknown,
  receipt: ChangeReceipt,
  now = Date.now(),
): ChangeReceipt[] {
  const clean = sanitizeReceipt(receipt);
  const existing = pruneReceipts(raw, now);
  if (!clean) return existing;
  const key = receiptScopeKey(clean);
  const next = existing.filter((item) => receiptScopeKey(item) !== key);
  next.push(clean);
  return pruneReceipts(next, now);
}

/** Finds a matching non-expired receipt for `(requestId, grantId?)`. */
export function findMatchingReceipt(
  raw: unknown,
  requestId: string,
  grantId?: string,
  now = Date.now(),
): ChangeReceipt | undefined {
  if (!requestId) return undefined;
  const receipts = pruneReceipts(raw, now);
  return receipts.find((item) =>
    matchesChangeIdentity(item, requestId, grantId),
  );
}

/** Classifies a replayed `requestId` against queued items and durable receipts. */
export function classifyRequestReplay(params: {
  payloadHash: string | null;
  queuedMatch?: { payloadHash: string; problem?: string };
  receiptMatch?: ChangeReceipt;
}): RequestReplayClassification {
  const { payloadHash, queuedMatch, receiptMatch } = params;
  if (queuedMatch) {
    if (payloadHash === null || payloadHash !== queuedMatch.payloadHash) {
      return { state: "id_reused" };
    }
    return queuedMatch.problem
      ? { state: "held", problem: queuedMatch.problem }
      : { state: "pending" };
  }
  if (receiptMatch) {
    if (payloadHash === null || payloadHash !== receiptMatch.payloadHash) {
      return { state: "id_reused" };
    }
    return { state: receiptMatch.outcome };
  }
  return { state: "new" };
}

const HELD_REPLIES: Record<
  string,
  { status: string; errorCode?: string; msg: string }
> = {
  ended: {
    status: "unavailable",
    errorCode: "change_held",
    msg: "This change is waiting on the user's device for approval in Codex Cryptica.",
  },
  "other-vault": {
    status: "unavailable",
    errorCode: "vault_mismatch",
    msg: "This change belongs to another vault on the user's device.",
  },
  conflict: {
    status: "conflict",
    msg: "This change conflicts with newer edits in Codex Cryptica. Open Settings, then AI, to decide.",
  },
};

const OUTCOME_REPLIES: Record<
  "conflicted" | "failed" | "discarded",
  { status: string; msg: string }
> = {
  conflicted: {
    status: "conflict",
    msg: "This change previously conflicted with newer edits in Codex Cryptica.",
  },
  failed: {
    status: "failed",
    msg: "This change could not be saved to disk in Codex Cryptica.",
  },
  discarded: {
    status: "discarded",
    msg: "The user discarded this change in Codex Cryptica.",
  },
};

/** Formats a JSON reply string for held or receipt-resolved replays. */
export function formatReplayReply(
  classification: Exclude<
    RequestReplayClassification,
    { state: "new" | "pending" }
  >,
  nothingPrefix: string,
): string {
  if (classification.state === "held") {
    const { problem } = classification;
    const spec = HELD_REPLIES[problem] ?? {
      status: "invalid",
      msg: "This change could not be applied on the user's device. Open Settings, then AI, to decide.",
    };
    return JSON.stringify({
      status: spec.status,
      ...(spec.errorCode ? { errorCode: spec.errorCode } : {}),
      problem,
      message: nothingPrefix + spec.msg,
    });
  }
  if (classification.state === "applied") {
    return JSON.stringify({ status: "saved" });
  }
  if (classification.state === "id_reused") {
    return JSON.stringify({
      status: "conflict",
      message:
        nothingPrefix + "That requestId was used before. Read the entry again.",
    });
  }
  const spec = OUTCOME_REPLIES[classification.state];
  return JSON.stringify({
    status: spec.status,
    outcome: classification.state,
    message: nothingPrefix + spec.msg,
  });
}
