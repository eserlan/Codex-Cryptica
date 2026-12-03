import type { AdventureSession } from "./types";
import {
  adventureSessionSchema,
  CURRENT_ADVENTURE_SCHEMA_VERSION,
} from "./session-schema";
import {
  isSessionDocument,
  migrateAdventureSession,
} from "./session-migration";
import { validateScenarioIdentitySpace } from "./scenario-identity";
import {
  MAX_DURABLE_STATE_CHARS,
  validateDurableStateBudget,
} from "./session-budget";

const legacySourceVersion = Symbol("legacy-source-version");
type SessionWithSourceVersion = AdventureSession & {
  [legacySourceVersion]?: number;
};

/** Original durable version for diagnostics; deliberately kept out of saved JSON. */
export function sourceAdventureSchemaVersion(
  session: AdventureSession,
): number {
  return (
    (session as SessionWithSourceVersion)[legacySourceVersion] ??
    session.schemaVersion
  );
}

/** Carry runtime-only source-version metadata across an in-memory session clone. */
export function preserveSourceAdventureSchemaVersion(
  source: AdventureSession,
  target: AdventureSession,
): void {
  const sourceVersion = sourceAdventureSchemaVersion(source);
  if (sourceVersion < source.schemaVersion) {
    Object.defineProperty(target, legacySourceVersion, {
      value: sourceVersion,
      enumerable: false,
    });
  }
}

export function parseAdventureSession(input: unknown): AdventureSession {
  const parsed = readValidatedSession(input);
  assertStateBudget(parsed);
  return parsed;
}

function readValidatedSession(input: unknown): AdventureSession {
  const parsed = adventureSessionSchema.parse(migrateAdventureSession(input));
  validateScenarioIdentitySpace(parsed as AdventureSession);
  const session = parsed as AdventureSession;
  const sourceVersion = isSessionDocument(input)
    ? input.schemaVersion
    : undefined;
  if (
    typeof sourceVersion === "number" &&
    sourceVersion < CURRENT_ADVENTURE_SCHEMA_VERSION
  ) {
    Object.defineProperty(session, legacySourceVersion, {
      value: sourceVersion,
      enumerable: false,
    });
  }
  return session;
}

function assertStateBudget(parsed: AdventureSession): void {
  if (!validateDurableStateBudget(parsed)) {
    throw new Error("state-budget-exceeded");
  }
}

export type AdventureSessionReadResult =
  | { mode: "writable"; session: AdventureSession }
  | {
      mode: "legacy-read-only-recovery";
      session: AdventureSession;
      exportDocument: unknown;
      reason: "migration-budget-exceeded";
    };

/** Keep valid legacy bytes inspectable if only additive v3 metadata breaks the state ceiling. */
export function parseAdventureSessionForRecovery(
  input: unknown,
): AdventureSessionReadResult {
  try {
    return { mode: "writable", session: parseAdventureSession(input) };
  } catch (cause) {
    if (!isRecoverableBudgetFailure(input, cause)) throw cause;
    const parsed = readValidatedSession(input);
    assertLegacyStateBudget(parsed, input as Record<string, unknown>, cause);
    return {
      mode: "legacy-read-only-recovery",
      session: parsed,
      exportDocument: structuredClone(input),
      reason: "migration-budget-exceeded",
    };
  }
}

function isRecoverableBudgetFailure(input: unknown, cause: unknown): boolean {
  const version = isSessionDocument(input) ? input.schemaVersion : undefined;
  if (!(cause instanceof Error) || cause.message !== "state-budget-exceeded")
    return false;
  return (
    typeof version === "number" &&
    !(version >= CURRENT_ADVENTURE_SCHEMA_VERSION)
  );
}

function assertLegacyStateBudget(
  parsed: AdventureSession,
  original: Record<string, unknown>,
  cause: unknown,
): void {
  const legacyStateLength = JSON.stringify({
    visibleState: parsed.visibleState,
    hiddenState: parsed.hiddenState,
    provisionalFacts: parsed.provisionalFacts,
    scenarioState: original.scenarioState,
    worldEntry: parsed.worldEntry,
    worldTime: parsed.worldTime,
  }).length;
  if (legacyStateLength > MAX_DURABLE_STATE_CHARS) throw cause;
}
