import type {
  OracleAdventureContextDiagnostic,
  OracleExecutionContext,
  OracleGenerationUsageDiagnostic,
  OracleRetrievedCandidateDiagnostic,
  OracleToolCallDiagnostic,
  OracleTurnDiagnostic,
} from "./types";
import { type Clock, systemClock } from "./runtime";

export interface TurnDiagnosticPayload {
  rawQuery: string;
  effectiveSearchQuery: string;
  focusTitle?: string;
  queryExpanded: boolean;
  primaryEntityId?: string;
  noRelevantMatch?: boolean;
  sourceIds?: string[];
  retrievalCandidates?: OracleRetrievedCandidateDiagnostic[];
  adventureContext: OracleAdventureContextDiagnostic;
  transport: "interaction" | "stateless";
  conversationId: string;
  inputChars: number;
  startedAt: number;
  usage: OracleGenerationUsageDiagnostic | null;
  toolCalls?: OracleToolCallDiagnostic[];
  error?: string;
}

function numericTokenCount(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function parseGenerationUsage(
  value: unknown,
): OracleGenerationUsageDiagnostic | null {
  if (!value || typeof value !== "object") return null;
  const usage = value as Record<string, unknown>;
  return {
    promptTokens: numericTokenCount(usage.promptTokens),
    candidatesTokens: numericTokenCount(usage.candidatesTokens),
    totalTokens: numericTokenCount(usage.totalTokens),
  };
}

export function parseGenerationMeta(
  genResult: unknown,
  defaultTransport: "interaction" | "stateless",
): {
  transport: "interaction" | "stateless";
  usage: OracleGenerationUsageDiagnostic | null;
} {
  if (!genResult || typeof genResult !== "object") {
    return { transport: defaultTransport, usage: null };
  }
  const obj = genResult as Record<string, unknown>;
  const transport =
    obj.transport === "interaction" || obj.transport === "stateless"
      ? obj.transport
      : defaultTransport;
  return { transport, usage: parseGenerationUsage(obj.usage) };
}

export function emitTurnDiagnostic(
  context: OracleExecutionContext,
  payload: TurnDiagnosticPayload,
  clock: Clock = systemClock,
): void {
  if (
    context.vault?.isGuest ||
    context.isGuestMode ||
    !context.onTurnDiagnostic
  ) {
    return;
  }
  const candidates: OracleRetrievedCandidateDiagnostic[] =
    payload.retrievalCandidates ??
    (payload.sourceIds ?? []).map((id: string) => ({
      id,
      status: "delivered" as const,
    }));
  const diagnostic: OracleTurnDiagnostic = {
    timestamp: new Date(clock.now()).toISOString(),
    vaultId: context.vaultId,
    rawQuery: payload.rawQuery,
    effectiveSearchQuery: payload.effectiveSearchQuery,
    focusTitle: payload.focusTitle,
    queryExpanded: payload.queryExpanded,
    primaryEntityId: payload.primaryEntityId,
    noRelevantMatch: Boolean(payload.noRelevantMatch),
    candidates,
    adventureContext: payload.adventureContext,
    generation: {
      model: context.modelName,
      transport: payload.transport,
      conversationId: payload.conversationId,
      inputChars: payload.inputChars,
      latencyMs: Math.max(0, clock.now() - payload.startedAt),
      usage: payload.usage,
      ...(payload.error ? { error: payload.error } : {}),
    },
    ...(payload.toolCalls?.length ? { toolCalls: payload.toolCalls } : {}),
  };
  try {
    context.onTurnDiagnostic(diagnostic);
  } catch {
    // Diagnostic capture must never break chat generation.
  }
}
