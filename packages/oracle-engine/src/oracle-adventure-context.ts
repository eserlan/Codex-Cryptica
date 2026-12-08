import { entityContentHash } from "./lore-delta";
import type {
  AdventurePlayContextResult,
  OracleAdventureContextDiagnostic,
  OracleExecutionContext,
} from "./types";

export interface ResolvedAdventurePlayContext {
  text?: string;
  contextKey?: string;
  diagnostic: OracleAdventureContextDiagnostic;
}

function omittedAdventureContext(
  blockedReason: string,
  details: Partial<
    Pick<OracleAdventureContextDiagnostic, "mode" | "sessionIds">
  > = {},
): ResolvedAdventurePlayContext {
  return {
    diagnostic: {
      included: false,
      ...details,
      sessionIds: details.sessionIds ?? [],
      charCount: 0,
      blockedReason,
    },
  };
}

function adventureContextBlockedReason(context: OracleExecutionContext) {
  if (context.vault?.isGuest || context.isGuestMode) return "guest-mode";
  if (context.isDemoMode) return "demo-mode";
  return undefined;
}

function resolveStringAdventureContext(
  text: string,
): ResolvedAdventurePlayContext {
  const trimmed = text.trim();
  if (!trimmed) return omittedAdventureContext("empty");
  return {
    text: trimmed,
    contextKey: entityContentHash(trimmed),
    diagnostic: {
      included: true,
      sessionIds: [],
      charCount: trimmed.length,
    },
  };
}

function resolveSelectedAdventureContext(
  raw: AdventurePlayContextResult,
): ResolvedAdventurePlayContext {
  const trimmed = raw.text?.trim();
  const sessionIds = Array.isArray(raw.sessionIds) ? raw.sessionIds : [];
  if (!trimmed) {
    return omittedAdventureContext(
      raw.blockedReason ?? (raw.mode === "off" ? "disabled" : "empty"),
      { mode: raw.mode, sessionIds },
    );
  }
  return {
    text: trimmed,
    contextKey: raw.contextKey || entityContentHash(trimmed),
    diagnostic: {
      included: true,
      mode: raw.mode,
      sessionIds,
      charCount: trimmed.length,
    },
  };
}

/**
 * Resolves read-only Adventure Play context outside Guest and Demo modes.
 * The stable contextKey rekeys Interactions when the selected context changes.
 */
export async function resolveAdventurePlayContext(
  context: OracleExecutionContext,
): Promise<ResolvedAdventurePlayContext> {
  const blockedReason = adventureContextBlockedReason(context);
  if (blockedReason) return omittedAdventureContext(blockedReason);
  if (!context.getAdventurePlayContext)
    return omittedAdventureContext("disabled");

  const raw = await context.getAdventurePlayContext();
  if (!raw) return omittedAdventureContext("empty");
  return typeof raw === "string"
    ? resolveStringAdventureContext(raw)
    : resolveSelectedAdventureContext(raw);
}
