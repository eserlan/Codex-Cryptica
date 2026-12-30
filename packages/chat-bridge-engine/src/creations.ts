import { parseCreation, type Creation } from "schema";
import { attachVaultIdToReply, Receipts, type ReceiptScope } from "./edits";
import { resolveRequestScope, type ScopeContext } from "./scope";

export type CreateRecord = (
  command: Creation,
  current: () => boolean,
) => Promise<
  | { status: "saved"; id: string }
  | { status: "invalid" | "editing" | "conflict" | "unavailable" | "unknown" }
>;

const reply = (status: string, vaultId?: string) =>
  JSON.stringify({ status, ...(vaultId ? { vaultId } : {}) });

function parseCreationInput(name: string, value: string): Creation | null {
  try {
    return parseCreation(name, JSON.parse(value));
  } catch {
    return null;
  }
}

function resolveTargetVaultId(scope: ScopeContext): string | undefined {
  if (scope.envelope?.vaultId) return scope.envelope.vaultId;
  if (scope.vaultId) return scope.vaultId;
  return scope.grant?.vaultId;
}

function resolveTargetGrantId(scope: ScopeContext): string | undefined {
  if (scope.envelope?.grantId) return scope.envelope.grantId;
  if (scope.grantId) return scope.grantId;
  return scope.grant?.grantId;
}

function extractCreationScope(scope?: ScopeContext): {
  isScoped: boolean;
  responseVaultId?: string;
  receiptScope?: ReceiptScope;
} {
  if (!scope) return { isScoped: false };
  const isScoped = Boolean(
    scope.scoped || scope.envelope?.contractVersion === 2,
  );
  const targetVaultId = resolveTargetVaultId(scope);
  const grantId = resolveTargetGrantId(scope);
  return {
    isScoped,
    responseVaultId: isScoped ? targetVaultId : undefined,
    receiptScope:
      isScoped && targetVaultId
        ? { vaultId: targetVaultId, grantId, scoped: true }
        : undefined,
  };
}

function formatCreationScopeError(
  resolved: { errorCode: string; message: string },
  responseVaultId: string | undefined,
): string {
  const isInvalid =
    resolved.errorCode === "expected_vault_required" ||
    resolved.errorCode === "vault_mismatch";
  return JSON.stringify({
    status: isInvalid ? "invalid" : "unavailable",
    errorCode: resolved.errorCode,
    ...(responseVaultId ? { vaultId: responseVaultId } : {}),
    message: resolved.message,
  });
}

function validateCreationScope(
  scope: ScopeContext | undefined,
  isScoped: boolean,
  expectedVaultId: string | undefined,
  responseVaultId: string | undefined,
): string | null {
  if (!scope) return null;
  const needsCheck = Boolean(
    scope.envelope || scope.grant || isScoped || expectedVaultId !== undefined,
  );
  if (!needsCheck) return null;
  const resolved = resolveRequestScope({
    envelope: scope.envelope,
    grant: scope.grant,
    expectedVaultId,
    requireWrite: true,
    requireExpectedVaultId: isScoped || scope.requireExpectedVaultId,
    now: scope.now?.(),
  });
  return resolved.ok
    ? null
    : formatCreationScopeError(resolved, responseVaultId);
}

/** One queue per share. Validate again when a queued save starts. */
export class Creations {
  private receipts = new Receipts();
  private tail: Promise<unknown> = Promise.resolve();
  constructor(private create: CreateRecord) {}
  async apply(
    name: string,
    value: string,
    current: () => boolean,
    scope?: ScopeContext,
  ) {
    const { isScoped, responseVaultId, receiptScope } =
      extractCreationScope(scope);
    if (!current()) return reply("unavailable", responseVaultId);
    const input = parseCreationInput(name, value);
    if (!input) return reply("invalid", responseVaultId);
    const scopeError = validateCreationScope(
      scope,
      isScoped,
      input.expectedVaultId,
      responseVaultId,
    );
    if (scopeError) return scopeError;
    const key = JSON.stringify(input, Object.keys(input).sort());
    const known = this.receipts.find(input.requestId, key, receiptScope);
    if (known) return known;
    const result = this.tail
      .then(async () =>
        current()
          ? attachVaultIdToReply(
              JSON.stringify(await this.create(input, current)),
              responseVaultId,
            )
          : reply("unavailable", responseVaultId),
      )
      .catch(() => reply("unknown", responseVaultId));
    this.tail = result;
    return this.receipts.add(input.requestId, key, result, receiptScope);
  }
}
