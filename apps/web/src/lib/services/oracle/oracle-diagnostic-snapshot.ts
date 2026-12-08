import type { OracleTurnDiagnostic } from "@codex/oracle-engine";

export const MAX_ORACLE_DIAGNOSTIC_TURNS = 20;

const ORACLE_DIAGNOSTIC_README = [
  "GM-only, session-scoped diagnostic snapshot of regular Oracle chat turns.",
  "Captured strictly in memory — never persisted to IndexedDB/OPFS and never sent to the LLM. Do not share with players.",
  "summary: high-level roll-up across captured turns (turnCount, evictedTurns, failedTurns, noRelevantMatchTurns, adventureContextIncludedTurns, transports, avgLatencyMs, models).",
  "turns: oldest first, capped to the most recent turns in this session. Each turn records rawQuery, effectiveSearchQuery, focusTitle (when follow-up focus carried over), queryExpanded, primaryEntityId, noRelevantMatch, retrieved candidates (IDs, match types, scores, delivered/truncated/omitted status — no raw lore bodies), adventureContext (included/excluded, mode, sessionIds, charCount, or blockedReason), and generation metadata (model, transport, conversationId, inputChars, latencyMs, usage, and error if failed).",
].join(" ");

export interface OracleDiagnosticSnapshotOptions {
  /** Hard Guest / published Vault gate: returns null when true. */
  isGuest?: boolean;
  /** Number of oldest turns evicted by the bounded ring buffer. */
  evictedTurns?: number;
}

interface OracleDiagnosticSummary {
  turnCount: number;
  evictedTurns: number;
  failedTurns: number;
  noRelevantMatchTurns: number;
  adventureContextIncludedTurns: number;
  transports: {
    interaction: number;
    stateless: number;
  };
  avgLatencyMs: number;
  models: string[];
}

/**
 * Bounded in-memory ring buffer for session-scoped Oracle chat diagnostics.
 * Evicts oldest turns deterministically once `maxTurns` is exceeded.
 */
export class OracleDiagnosticBuffer {
  private readonly maxTurns: number;
  private turns: OracleTurnDiagnostic[] = [];
  private evictedCount = 0;

  constructor(maxTurns: number = MAX_ORACLE_DIAGNOSTIC_TURNS) {
    this.maxTurns = Math.max(1, Math.floor(maxTurns));
  }

  record(turn: OracleTurnDiagnostic): void {
    this.turns.push(turn);
    if (this.turns.length > this.maxTurns) {
      const overflow = this.turns.length - this.maxTurns;
      this.turns = this.turns.slice(overflow);
      this.evictedCount += overflow;
    }
  }

  clear(): void {
    this.turns = [];
    this.evictedCount = 0;
  }

  getTurns(): OracleTurnDiagnostic[] {
    return [...this.turns];
  }

  get count(): number {
    return this.turns.length;
  }

  get evictedTurns(): number {
    return this.evictedCount;
  }
}

function buildOracleDiagnosticSummary(
  turns: readonly OracleTurnDiagnostic[],
  evictedTurns: number,
): OracleDiagnosticSummary {
  let failedTurns = 0;
  let noRelevantMatchTurns = 0;
  let adventureContextIncludedTurns = 0;
  let interactionCount = 0;
  let statelessCount = 0;
  let totalLatencyMs = 0;
  const models = new Set<string>();

  for (const turn of turns) {
    if (turn.generation.error) failedTurns += 1;
    if (turn.noRelevantMatch) noRelevantMatchTurns += 1;
    if (turn.adventureContext.included) adventureContextIncludedTurns += 1;
    if (turn.generation.transport === "interaction") {
      interactionCount += 1;
    } else {
      statelessCount += 1;
    }
    totalLatencyMs += turn.generation.latencyMs;
    if (turn.generation.model) {
      models.add(turn.generation.model);
    }
  }

  return {
    turnCount: turns.length,
    evictedTurns,
    failedTurns,
    noRelevantMatchTurns,
    adventureContextIncludedTurns,
    transports: {
      interaction: interactionCount,
      stateless: statelessCount,
    },
    avgLatencyMs:
      turns.length > 0 ? Math.round(totalLatencyMs / turns.length) : 0,
    models: Array.from(models),
  };
}

/**
 * Pure JSON snapshot formatter for regular Oracle chat diagnostics.
 * Refuses export (returns null) when called in Guest / published Vault mode.
 */
export function oracleDiagnosticJson(
  turns: readonly OracleTurnDiagnostic[],
  options: OracleDiagnosticSnapshotOptions = {},
): string | null {
  if (options.isGuest) {
    return null;
  }

  const evictedTurns = Math.max(0, options.evictedTurns ?? 0);
  const summary = buildOracleDiagnosticSummary(turns, evictedTurns);

  return JSON.stringify(
    {
      _readme: ORACLE_DIAGNOSTIC_README,
      summary,
      turns,
    },
    null,
    2,
  );
}
