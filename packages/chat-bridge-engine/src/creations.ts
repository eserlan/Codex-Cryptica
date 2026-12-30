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
    const isScoped = Boolean(
      scope?.scoped || scope?.envelope?.contractVersion === 2,
    );
    const targetVaultId =
      scope?.envelope?.vaultId ?? scope?.vaultId ?? scope?.grant?.vaultId;
    const responseVaultId = isScoped ? targetVaultId : undefined;
    if (!current()) return reply("unavailable", responseVaultId);
    let command: Creation | null;
    try {
      command = parseCreation(name, JSON.parse(value));
    } catch {
      return reply("invalid", responseVaultId);
    }
    if (!command) return reply("invalid", responseVaultId);
    const input = command;
    if (
      scope &&
      (scope.envelope ||
        scope.grant ||
        isScoped ||
        input.expectedVaultId !== undefined)
    ) {
      const resolved = resolveRequestScope({
        envelope: scope.envelope,
        grant: scope.grant,
        expectedVaultId: input.expectedVaultId,
        requireWrite: true,
        requireExpectedVaultId: isScoped || scope.requireExpectedVaultId,
        now: scope.now?.(),
      });
      if (!resolved.ok) {
        const errStatus =
          resolved.errorCode === "expected_vault_required" ||
          resolved.errorCode === "vault_mismatch"
            ? "invalid"
            : "unavailable";
        return JSON.stringify({
          status: errStatus,
          errorCode: resolved.errorCode,
          ...(responseVaultId ? { vaultId: responseVaultId } : {}),
          message: resolved.message,
        });
      }
    }
    const grantId =
      scope?.envelope?.grantId ?? scope?.grantId ?? scope?.grant?.grantId;
    const receiptScope: ReceiptScope | undefined =
      isScoped && targetVaultId
        ? { vaultId: targetVaultId, grantId, scoped: true }
        : undefined;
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
