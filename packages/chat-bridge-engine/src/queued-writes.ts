import { attachVaultIdToReply, Receipts, resolveScopeContext } from "./edits";
import type { ScopeContext } from "./scope";

const reply = (status: string, vaultId?: string) =>
  JSON.stringify({ status, ...(vaultId ? { vaultId } : {}) });

type QueuedCommand = { requestId: string; expectedVaultId?: string };

/** Runs one write at a time, and answers a repeat with the first outcome. */
export class QueuedWrites<Command extends QueuedCommand> {
  private tail: Promise<unknown> = Promise.resolve();
  /** Without a scope only the request ID tells requests apart. */
  private ownReceipts = new Receipts();
  constructor(
    private parse: (name: string, args: unknown) => Command | null,
    private commit: (
      command: Command,
      current: () => boolean,
    ) => Promise<{ status: string }>,
    /** May be shared, so that a repeat is known whichever vault is open. */
    private scopedReceipts = new Receipts(),
  ) {}

  private read(name: string, value: string): Command | null {
    try {
      return this.parse(name, JSON.parse(value));
    } catch {
      return null;
    }
  }

  /** Validate again when a queued save starts. */
  async apply(
    name: string,
    value: string,
    current: () => boolean,
    scope?: ScopeContext,
  ): Promise<string> {
    const vaultId =
      scope?.scoped || scope?.envelope?.contractVersion === 2
        ? (scope.envelope?.vaultId ?? scope.vaultId ?? scope.grant?.vaultId)
        : undefined;
    if (!current()) return reply("unavailable", vaultId);
    const input = this.read(name, value);
    if (!input) return reply("invalid", vaultId);
    const resolved = resolveScopeContext(scope, input.expectedVaultId);
    if (!resolved.ok) return resolved.refusal;
    const { receiptScope } = resolved;
    const receipts = receiptScope ? this.scopedReceipts : this.ownReceipts;
    const key = JSON.stringify(input, Object.keys(input).sort());
    const known = receipts.find(input.requestId, key, receiptScope);
    if (known) return known;
    const result = this.tail
      .then(async () =>
        current()
          ? attachVaultIdToReply(
              JSON.stringify(await this.commit(input, current)),
              vaultId,
            )
          : reply("unavailable", vaultId),
      )
      .catch(() => reply("unknown", vaultId));
    this.tail = result;
    return receipts.add(input.requestId, key, result, receiptScope);
  }
}
