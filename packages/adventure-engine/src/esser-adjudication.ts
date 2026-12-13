import { z } from "zod";
import { id, text, timestamp } from "./schema-primitives";
import { error, updatedSession } from "./reducer-result";
import type {
  AdventureSession,
  AdventureValidationError,
  EsserLedgerEntry,
  EsserStrikeDeclaration,
  Result,
} from "./types";

/**
 * Native ESSER adjudication state (#5841). The model names a check and
 * declares consequences; it never supplies dice, bonuses or totals. Strike
 * changes are recorded in an idempotent ledger so replaying a save, resuming
 * a session or retrying a turn can never apply one twice.
 */

export const MAX_ESSER_LEDGER_ENTRIES = 200;
export const MAX_ESSER_STRIKES_PER_TURN = 4;

export const esserCheckRequestSchema = z
  .object({
    mode: z.enum(["standard", "opposed"]),
    attribute: z.string().trim().min(1).max(40),
    skill: z.string().trim().min(1).max(80).optional(),
    label: text,
    opponent: z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        bonus: z.number().int().min(0).max(8),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((check) => (check.mode === "opposed") === Boolean(check.opponent), {
    message:
      "Opposed checks need an opponent; standard checks must not have one.",
  });

export const esserStrikeDeclarationSchema = z
  .object({
    target: z.enum(["player", "npc"]),
    npcName: z.string().trim().min(1).max(120).optional(),
    action: z.enum(["strike", "recover"]),
    reason: text,
  })
  .strict();

export const esserRollRecordSchema = z
  .object({
    mode: z.enum(["standard", "opposed"]),
    label: text,
    attribute: text,
    skill: text,
    roll: z.number().int().min(1).max(20),
    bonus: z.number().int(),
    total: z.number().int(),
    /** Standard checks: failure | cost | full | epic. */
    band: z.enum(["failure", "cost", "full", "epic"]).optional(),
    /** Opposed checks: decisive | partial | stalemate | turned. */
    outcome: z.enum(["decisive", "partial", "stalemate", "turned"]).optional(),
    outcomeLabel: text,
    opponentName: z.string().max(120).optional(),
    opponentTotal: z.number().int().optional(),
    margin: z.number().int().optional(),
    /** A loss risks a Strike; it never applies one. */
    strikeRisk: z.boolean(),
    /** A Decisive win may inflict one. */
    mayInflictStrike: z.boolean(),
  })
  .strict();

export const esserLedgerEntrySchema = z
  .object({
    id,
    turnId: id,
    target: z.enum(["player", "npc"]),
    npcName: z.string().max(120).optional(),
    action: z.enum(["strike", "recover"]),
    reason: text,
    source: z.enum(["gm", "player"]),
    status: z.enum([
      "pending",
      "needs-confirmation",
      "applied",
      "dismissed",
      "skipped",
    ]),
    note: z.string().max(300).optional(),
    createdAt: timestamp,
    resolvedAt: timestamp.optional(),
  })
  .strict();

function npcIdentity(name: string | undefined): string {
  return (name ?? "").trim().toLowerCase();
}

/** All player declarations share one identity, whatever npcName they carry. */
function declarationKey(d: EsserStrikeDeclaration): string {
  return d.target === "player" ? "player" : `npc:${npcIdentity(d.npcName)}`;
}

/**
 * One declaration per target in a turn (the first wins, so a Strike and a
 * recovery for the same target cannot cancel each other out); an NPC needs a name.
 * Anything else the model sends is dropped rather than guessed at.
 */
export function boundEsserDeclarations(
  declarations: readonly EsserStrikeDeclaration[] | undefined,
): EsserStrikeDeclaration[] {
  const seen = new Set<string>();
  const kept: EsserStrikeDeclaration[] = [];
  for (const declaration of declarations ?? []) {
    if (declaration.target === "npc" && !declaration.npcName?.trim()) continue;
    const key = declarationKey(declaration);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(declaration);
    if (kept.length >= MAX_ESSER_STRIKES_PER_TURN) break;
  }
  return kept;
}

export interface EsserLedgerContext {
  turnId: string;
  now: string;
  /** True only when this turn's resolved check was a loss (a Strike risk). */
  strikeRisk: boolean;
}

/**
 * Appends the turn's declarations to the ledger. Entry ids are derived from
 * the turn id, so recording the same turn twice adds nothing.
 *
 * - NPC changes are story bookkeeping and are recorded as applied.
 * Returns false when the ledger is full of unresolved entries.
 *
 * - A player Strike is applied only when this turn's check was a loss;
 *   otherwise, and for any recovery, a person confirms it first.
 */
export function recordEsserDeclarations(
  candidate: AdventureSession,
  declarations: readonly EsserStrikeDeclaration[] | undefined,
  context: EsserLedgerContext,
): boolean {
  const bounded = boundEsserDeclarations(declarations);
  if (bounded.length === 0) return true;
  const ledger = [...(candidate.esserLedger ?? [])];
  bounded.forEach((declaration, index) => {
    const entryId = `${context.turnId}:esser:${index}`;
    if (ledger.some((entry) => entry.id === entryId)) return;
    const isNpc = declaration.target === "npc";
    const autoApply =
      declaration.target === "player" &&
      declaration.action === "strike" &&
      context.strikeRisk;
    ledger.push({
      id: entryId,
      turnId: context.turnId,
      target: declaration.target,
      ...(isNpc ? { npcName: declaration.npcName!.trim() } : {}),
      action: declaration.action,
      reason: declaration.reason,
      source: "gm",
      status: isNpc ? "applied" : autoApply ? "pending" : "needs-confirmation",
      createdAt: context.now,
      ...(isNpc ? { resolvedAt: context.now } : {}),
    });
  });
  const next = boundEsserLedger(ledger);
  // With the cap full of unresolved entries nothing can be evicted. Report it
  // so the turn is refused rather than losing a declaration or writing a
  // ledger the session schema would reject.
  if (next.length > MAX_ESSER_LEDGER_ENTRIES) return false;
  candidate.esserLedger = next;
  return true;
}

/**
 * Keeps history bounded by dropping the oldest settled entries only. An
 * unresolved entry is never evicted, so the player can always confirm it.
 */
function boundEsserLedger(ledger: EsserLedgerEntry[]): EsserLedgerEntry[] {
  let excess = ledger.length - MAX_ESSER_LEDGER_ENTRIES;
  if (excess <= 0) return ledger;
  return ledger.filter((entry) => {
    const unresolved =
      entry.status === "pending" || entry.status === "needs-confirmation";
    if (unresolved || excess <= 0) return true;
    excess -= 1;
    return false;
  });
}

export function pendingEsserEntries(
  session: Pick<AdventureSession, "esserLedger">,
): EsserLedgerEntry[] {
  return (session.esserLedger ?? []).filter(
    (entry) => entry.status === "pending",
  );
}

export function esserEntriesNeedingConfirmation(
  session: Pick<AdventureSession, "esserLedger">,
): EsserLedgerEntry[] {
  return (session.esserLedger ?? []).filter(
    (entry) => entry.status === "needs-confirmation",
  );
}

/** Net Strikes the GM has put on each named NPC, for prompt continuity. */
export function esserNpcStrikeTally(
  session: Pick<AdventureSession, "esserLedger">,
): Record<string, number> {
  // Keyed by normalised identity so case variants share one count, and in a
  // Map so names such as "constructor" are ordinary keys.
  const tally = new Map<string, { name: string; count: number }>();
  for (const entry of session.esserLedger ?? []) {
    if (entry.target !== "npc" || entry.status !== "applied") continue;
    const key = npcIdentity(entry.npcName);
    if (!key) continue;
    const current = tally.get(key) ?? { name: entry.npcName!.trim(), count: 0 };
    current.count = Math.max(
      0,
      current.count + (entry.action === "strike" ? 1 : -1),
    );
    tally.set(key, current);
  }
  return Object.fromEntries(
    [...tally.values()].map(({ name, count }) => [name, count]),
  );
}

type LedgerResolution = "applied" | "dismissed" | "skipped" | "confirmed";

/**
 * Moves one ledger entry forward exactly once. `confirmed` turns a
 * needs-confirmation entry into a pending one; the rest are terminal.
 * Resolving an entry that already finished is refused, never repeated.
 */
export function resolveEsserLedgerEntry(
  session: AdventureSession,
  entryId: string,
  resolution: LedgerResolution,
  now: string,
  note?: string,
): Result<AdventureSession, AdventureValidationError[]> {
  const entry = session.esserLedger?.find((e) => e.id === entryId);
  if (!entry)
    return error("invalid-transition", "That Strike record no longer exists.");
  const open =
    resolution === "confirmed"
      ? entry.status === "needs-confirmation"
      : entry.status === "pending" || entry.status === "needs-confirmation";
  if (!open) {
    return error(
      "invalid-transition",
      "That Strike change has already been settled.",
    );
  }
  if (resolution === "applied" && entry.status !== "pending") {
    return error(
      "invalid-transition",
      "Confirm the change before applying it.",
    );
  }
  const candidate = structuredClone(session);
  const target = candidate.esserLedger!.find((e) => e.id === entryId)!;
  target.status = resolution === "confirmed" ? "pending" : resolution;
  if (note) target.note = note.slice(0, 300);
  if (resolution !== "confirmed") target.resolvedAt = now;
  return updatedSession(candidate, now);
}

/**
 * A rest the player asked for: removes one Strike. The click is the
 * confirmation, so it goes straight to pending.
 */
export function recordEsserRest(
  session: AdventureSession,
  entryId: string,
  now: string,
): Result<AdventureSession, AdventureValidationError[]> {
  if (session.status !== "active") {
    return error("invalid-transition", "The adventure is not active.");
  }
  if (session.esserLedger?.some((e) => e.id === entryId)) {
    return error("invalid-transition", "That rest was already recorded.");
  }
  const candidate = structuredClone(session);
  candidate.esserLedger = [
    ...(candidate.esserLedger ?? []),
    {
      id: entryId,
      turnId: entryId,
      target: "player" as const,
      action: "recover" as const,
      reason: "The player rests.",
      source: "player" as const,
      status: "pending" as const,
      createdAt: now,
    },
  ];
  candidate.esserLedger = boundEsserLedger(candidate.esserLedger);
  if (candidate.esserLedger.length > MAX_ESSER_LEDGER_ENTRIES) {
    return error(
      "invalid-transition",
      "Confirm or dismiss some Strike changes before resting.",
    );
  }
  return updatedSession(candidate, now);
}
