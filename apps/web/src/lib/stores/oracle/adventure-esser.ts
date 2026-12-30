import {
  pendingEsserEntries,
  recordEsserRest,
  resolveEsserLedgerEntry,
  type AdventureSession,
  type EsserCheckRequest,
  type EsserLedgerEntry,
} from "@codex/adventure-engine";
import type {
  EsserCheckBonusPreview,
  EsserLedgerApplyResult,
} from "#lib/services/adventure/adventure-esser-port.js";
import { acceptedSession } from "./adventure-session";
import type { AdventureRuntime } from "./adventure-runtime";
import type { AdventureRolls } from "./adventure-rolls";

/**
 * Native ESSER play for the adventure (#5841): resolves the AI GM's check in
 * the app and settles Strike changes through the idempotent session ledger.
 */
export class AdventureEsser {
  private settling = false;
  private rolling = false;
  onEntryApplied?: (
    entry: EsserLedgerEntry,
    appliedDelta: -1 | 0 | 1,
  ) => Promise<void>;

  constructor(
    private readonly runtime: AdventureRuntime,
    private readonly rolls: AdventureRolls,
  ) {}

  get active(): boolean {
    return this.runtime.deps.esser.isActive();
  }

  /** Read-only bonus preview for the pending ESSER check, if active. */
  previewCheck(check: EsserCheckRequest): EsserCheckBonusPreview | null {
    const session = this.runtime.state.session;
    if (!this.active || !session) return null;
    return this.runtime.deps.esser.previewCheck?.(session, check) ?? null;
  }

  /** Rolls the pending ESSER check in the app and records the result. */
  async rollCheck(): Promise<void> {
    const state = this.runtime.state;
    const session = state.session;
    const check = session?.pendingRoll?.esserCheck;
    if (!session || !check || this.rolling || !this.canRoll(session)) return;
    const inputId = session.pendingRoll!.inputId;
    this.rolling = true;
    try {
      const result = await this.runtime.deps.esser.runCheck(session, check);
      // Drop the result if the session or its pending roll changed meanwhile.
      if (!this.stillPending(session.id, inputId)) return;
      if (!result.ok) {
        state.errorMessage = result.reason;
        return;
      }
      state.lastRollResult = result.outcome.label ?? null;
      // Announce the roll only once the adventure has saved it.
      await this.rolls.recordRollOutcome(result.outcome, () => {
        void result.publish?.().catch(() => {});
      });
    } finally {
      this.rolling = false;
    }
  }

  private stillPending(sessionId: string, inputId: string): boolean {
    const current = this.runtime.state.session;
    return (
      current?.id === sessionId && current.pendingRoll?.inputId === inputId
    );
  }

  private canRoll(session: AdventureSession): boolean {
    const state = this.runtime.state;
    return !(
      state.readOnly ||
      session.pendingRoll?.suppliedOutcome ||
      state.oocGenerating ||
      state.rollMutationPending
    );
  }

  /**
   * Applies each pending Strike change to the sheet once, then marks it
   * settled. A change that cannot be applied is skipped, never retried.
   */
  async settlePending(): Promise<void> {
    const state = this.runtime.state;
    if (this.settling || state.readOnly || !this.active) return;
    this.settling = true;
    try {
      while (await this.settleNext()) {
        // Keep going until nothing is pending.
      }
    } catch (cause) {
      state.errorMessage =
        cause instanceof Error
          ? cause.message
          : "Unable to record the Strike change.";
    } finally {
      this.settling = false;
    }
  }

  /** Settles the first pending change; false when there is nothing to do. */
  private async settleNext(): Promise<boolean> {
    const state = this.runtime.state;
    const session = state.session;
    const entry = session && pendingEsserEntries(session)[0];
    if (!session || !entry) return false;
    const applied = await this.applyToSheet(session, entry);
    // A failed write leaves the change pending so it is retried, not lost.
    if (applied === "write-failed") return false;
    // The session may have moved on while the sheet was written.
    const current = state.session;
    if (!current || current.id !== session.id) return false;
    if (applied.ok) {
      await this.onEntryApplied?.(entry, applied.appliedDelta ?? 0);
    }
    await this.commit(
      current,
      resolveEsserLedgerEntry(
        current,
        entry.id,
        applied.ok ? "applied" : "skipped",
        this.runtime.deps.now(),
        applied.ok ? applied.note : applied.reason,
      ),
    );
    return true;
  }

  /** "write-failed" means the sheet could not be saved: retry later. */
  private async applyToSheet(
    session: AdventureSession,
    entry: EsserLedgerEntry,
  ): Promise<EsserLedgerApplyResult | "write-failed"> {
    try {
      return await this.runtime.deps.esser.applyLedgerEntry(session, entry);
    } catch (cause) {
      this.runtime.state.errorMessage =
        cause instanceof Error
          ? `The Strike could not be saved to the sheet: ${cause.message}`
          : "The Strike could not be saved to the sheet.";
      return "write-failed";
    }
  }

  /** The player agrees to a GM-declared change that needed confirmation. */
  async confirm(entryId: string): Promise<void> {
    await this.step(entryId, "confirmed");
    await this.settlePending();
  }

  async dismiss(entryId: string): Promise<void> {
    await this.step(entryId, "dismissed");
  }

  /** A rest the player asked for: removes one Strike. */
  async rest(): Promise<void> {
    const session = this.runtime.state.session;
    if (!session || this.runtime.state.readOnly || !this.active) return;
    try {
      await this.commit(
        session,
        recordEsserRest(
          session,
          `rest-${this.runtime.deps.idGenerator()}`,
          this.runtime.deps.now(),
        ),
      );
    } catch (cause) {
      this.runtime.state.errorMessage =
        cause instanceof Error ? cause.message : "Unable to record the rest.";
      return;
    }
    await this.settlePending();
  }

  private async step(
    entryId: string,
    resolution: "confirmed" | "dismissed",
  ): Promise<void> {
    const session = this.runtime.state.session;
    if (!session || this.runtime.state.readOnly) return;
    try {
      await this.commit(
        session,
        resolveEsserLedgerEntry(
          session,
          entryId,
          resolution,
          this.runtime.deps.now(),
        ),
      );
    } catch (cause) {
      this.runtime.state.errorMessage =
        cause instanceof Error
          ? cause.message
          : "Unable to update the Strike record.";
    }
  }

  private async commit(
    previous: AdventureSession,
    result: Parameters<typeof acceptedSession>[0],
  ): Promise<void> {
    await this.runtime.verifyControl();
    const next = acceptedSession(result, "invalid-roll");
    this.runtime.state.session = await this.runtime.saveTurn(previous, next);
  }
}
