import type {
  AdventureSession,
  EsserLedgerEntry,
} from "@codex/adventure-engine";
import {
  plainClone,
  type AdventureUndoSnapshot,
} from "#lib/services/adventure/adventure-undo-storage.js";
import type { AdventureRuntime } from "./adventure-runtime";

export interface AdventureUndoMeta {
  vaultId: string;
  sessionId: string;
  committedTurnId: string;
  playerAction: string;
}

function isTerminalEsserStatus(status: EsserLedgerEntry["status"]): boolean {
  return status === "applied" || status === "dismissed" || status === "skipped";
}

function mergeSettledPreTurnLedger(
  baseLedger: readonly EsserLedgerEntry[] | undefined,
  currentLedger: readonly EsserLedgerEntry[] | undefined,
): EsserLedgerEntry[] | undefined {
  if (!baseLedger) return undefined;
  if (!currentLedger || currentLedger.length === 0) return [...baseLedger];
  const currentById = new Map(currentLedger.map((entry) => [entry.id, entry]));
  return baseLedger.map((entry) => {
    const live = currentById.get(entry.id);
    if (!live || !isTerminalEsserStatus(live.status)) return entry;
    return {
      ...entry,
      status: live.status,
      ...(live.note !== undefined ? { note: live.note } : {}),
      ...(live.resolvedAt !== undefined ? { resolvedAt: live.resolvedAt } : {}),
    };
  });
}

function buildRestoredSession(
  snapshot: AdventureUndoSnapshot,
  current: AdventureSession,
  now: string,
): AdventureSession {
  const base = plainClone(snapshot.preTurnSession);
  const maxTurnCount = base.turns.length;
  const clampedOoc = base.oocExchanges?.filter(
    (exchange) => exchange.afterTurnCount <= maxTurnCount,
  );
  const mergedLedger = mergeSettledPreTurnLedger(
    base.esserLedger,
    current.esserLedger,
  );
  return {
    ...base,
    ...(clampedOoc !== undefined ? { oocExchanges: clampedOoc } : {}),
    ...(mergedLedger !== undefined ? { esserLedger: mergedLedger } : {}),
    pendingRoll: null,
    status: "active",
    revision: current.revision + 1,
    updatedAt: now,
    lastPlayedAt: now,
  };
}

function isSnapshotMatchingTurn(
  snapshot: AdventureUndoSnapshot | null,
  current: AdventureSession,
): snapshot is AdventureUndoSnapshot {
  const lastTurn = current.turns.at(-1);
  return Boolean(
    snapshot &&
    snapshot.targetSessionId === current.id &&
    snapshot.vaultId === current.vaultId &&
    lastTurn &&
    snapshot.committedTurnId === lastTurn.id &&
    !current.pendingRoll &&
    snapshot.playerAction.trim().length > 0,
  );
}

/**
 * Latest-turn Undo, Edit & Re-run, and Regenerate workflow backed by an OPFS
 * root sidecar outside `vaults/`.
 */
export class AdventureRewind {
  snapshotMeta = $state<AdventureUndoMeta | null>(null);
  rewinding = $state(false);

  constructor(private readonly runtime: AdventureRuntime) {}

  get canRewindLatestTurn(): boolean {
    const state = this.runtime.state;
    const session = state.session;
    const meta = this.snapshotMeta;
    if (
      state.readOnly ||
      !session ||
      session.status !== "active" ||
      session.pendingRoll ||
      !meta ||
      meta.vaultId !== session.vaultId ||
      meta.sessionId !== session.id
    ) {
      return false;
    }
    const lastTurn = session.turns.at(-1);
    return Boolean(
      lastTurn &&
      lastTurn.id === meta.committedTurnId &&
      lastTurn.playerAction.trim().length > 0,
    );
  }

  clearLocalState(): void {
    this.snapshotMeta = null;
  }

  async refresh(): Promise<void> {
    const state = this.runtime.state;
    const session = state.session;
    const lastTurn = session?.turns.at(-1);
    if (
      !session ||
      state.readOnly ||
      session.status !== "active" ||
      session.pendingRoll ||
      !lastTurn ||
      lastTurn.playerAction.trim().length === 0
    ) {
      this.snapshotMeta = null;
      return;
    }
    try {
      const snapshot = await this.runtime.deps.undoStore.load(
        session.vaultId,
        session.id,
      );
      const current = this.runtime.state.session;
      if (current?.id !== session.id || current?.vaultId !== session.vaultId) {
        return;
      }
      this.snapshotMeta =
        snapshot &&
        snapshot.committedTurnId === lastTurn.id &&
        snapshot.playerAction.trim().length > 0
          ? {
              vaultId: snapshot.vaultId,
              sessionId: snapshot.targetSessionId,
              committedTurnId: snapshot.committedTurnId,
              playerAction: snapshot.playerAction,
            }
          : null;
    } catch {
      this.snapshotMeta = null;
    }
  }

  private async persistSnapshot(
    snapshot: AdventureUndoSnapshot,
  ): Promise<void> {
    try {
      await this.runtime.deps.undoStore.save(snapshot);
      this.snapshotMeta = snapshot.committedTurnId
        ? {
            vaultId: snapshot.vaultId,
            sessionId: snapshot.targetSessionId,
            committedTurnId: snapshot.committedTurnId,
            playerAction: snapshot.playerAction,
          }
        : null;
    } catch {
      this.snapshotMeta = null;
      await this.runtime.deps.undoStore
        .delete(snapshot.vaultId, snapshot.targetSessionId)
        .catch(() => {});
    }
  }

  private async clearSidecar(
    vaultId: string,
    sessionId: string,
  ): Promise<void> {
    this.snapshotMeta = null;
    await this.runtime.deps.undoStore
      .delete(vaultId, sessionId)
      .catch(() => {});
  }

  private async saveCompletedTurnSnapshot(
    previous: AdventureSession,
    saved: AdventureSession,
  ): Promise<void> {
    const lastTurn = saved.turns.at(-1)!;
    if (lastTurn.playerAction.trim().length === 0) {
      await this.clearSidecar(saved.vaultId, saved.id);
      return;
    }
    await this.persistSnapshot({
      version: 1,
      vaultId: saved.vaultId,
      targetSessionId: saved.id,
      committedTurnId: lastTurn.id,
      playerAction: lastTurn.playerAction,
      preTurnSession: plainClone(previous),
      esserAppliedDeltas: [],
      createdAt: this.runtime.deps.now(),
    });
  }

  private async stagePendingRollSnapshot(
    previous: AdventureSession,
    saved: AdventureSession,
  ): Promise<void> {
    const pendingRoll = saved.pendingRoll!;
    if (pendingRoll.playerAction.trim().length === 0) {
      await this.clearSidecar(saved.vaultId, saved.id);
      return;
    }
    await this.persistSnapshot({
      version: 1,
      vaultId: saved.vaultId,
      targetSessionId: saved.id,
      committedTurnId: "",
      pendingRollInputId: pendingRoll.inputId,
      playerAction: pendingRoll.playerAction,
      preTurnSession: plainClone(previous),
      esserAppliedDeltas: [],
      createdAt: this.runtime.deps.now(),
    });
  }

  private async promoteRollResolutionSnapshot(
    previous: AdventureSession,
    saved: AdventureSession,
  ): Promise<void> {
    const lastTurn = saved.turns.at(-1)!;
    const prevRoll = previous.pendingRoll!;
    const action = prevRoll.playerAction || lastTurn.playerAction;
    if (action.trim().length === 0) {
      await this.clearSidecar(saved.vaultId, saved.id);
      return;
    }
    const existing = await this.runtime.deps.undoStore
      .load(saved.vaultId, saved.id)
      .catch(() => null);
    const preTurnSession =
      existing?.pendingRollInputId === prevRoll.inputId
        ? plainClone(existing.preTurnSession)
        : plainClone({ ...previous, pendingRoll: null });
    await this.persistSnapshot({
      version: 1,
      vaultId: saved.vaultId,
      targetSessionId: saved.id,
      committedTurnId: lastTurn.id,
      playerAction: action,
      preTurnSession,
      esserAppliedDeltas: [],
      createdAt: this.runtime.deps.now(),
    });
  }

  async onTurnSaved(
    previous: AdventureSession,
    saved: AdventureSession,
  ): Promise<void> {
    const turnAdded = saved.turns.length === previous.turns.length + 1;
    if (!previous.pendingRoll && !saved.pendingRoll && turnAdded) {
      await this.saveCompletedTurnSnapshot(previous, saved);
      return;
    }
    if (!previous.pendingRoll && saved.pendingRoll && !turnAdded) {
      await this.stagePendingRollSnapshot(previous, saved);
      return;
    }
    if (previous.pendingRoll && saved.pendingRoll) return;
    if (previous.pendingRoll && !saved.pendingRoll) {
      if (turnAdded) {
        await this.promoteRollResolutionSnapshot(previous, saved);
      } else {
        await this.clearSidecar(saved.vaultId, saved.id);
      }
      return;
    }
    const addedPlayerRest =
      (saved.esserLedger?.length ?? 0) > (previous.esserLedger?.length ?? 0) &&
      saved.esserLedger?.at(-1)?.source === "player";
    if (addedPlayerRest) {
      await this.clearSidecar(saved.vaultId, saved.id);
    }
  }

  async recordEsserDelta(
    entry: EsserLedgerEntry,
    appliedDelta: -1 | 0 | 1,
  ): Promise<void> {
    const session = this.runtime.state.session;
    if (!session) return;
    try {
      const snapshot = await this.runtime.deps.undoStore.load(
        session.vaultId,
        session.id,
      );
      if (
        !snapshot?.committedTurnId ||
        snapshot.committedTurnId !== entry.turnId
      ) {
        return;
      }
      const existing = snapshot.esserAppliedDeltas ?? [];
      if (existing.some((item) => item.entryId === entry.id)) return;
      await this.runtime.deps.undoStore.save({
        ...snapshot,
        esserAppliedDeltas: [...existing, { entryId: entry.id, appliedDelta }],
      });
    } catch {
      // Sidecar delta tracking must never block ledger settlement.
    }
  }

  private canStartRestore(editedAction: string | null): boolean {
    const state = this.runtime.state;
    const busy =
      state.phase === "generating" ||
      state.oocGenerating ||
      state.rollMutationPending;
    if (!this.canRewindLatestTurn || this.rewinding || busy) return false;
    return editedAction === null || editedAction.trim().length > 0;
  }

  private async loadAndVerifyRestoreTarget(
    current: AdventureSession,
  ): Promise<AdventureUndoSnapshot | null> {
    const snapshot = await this.runtime.deps.undoStore
      .load(current.vaultId, current.id)
      .catch(() => null);
    if (!isSnapshotMatchingTurn(snapshot, current)) {
      this.snapshotMeta = null;
      this.runtime.state.errorMessage =
        "Undo is no longer available for this turn.";
      return null;
    }
    try {
      await this.runtime.verifySession(current);
      return snapshot;
    } catch (cause) {
      this.runtime.state.errorMessage =
        cause instanceof Error ? cause.message : "Could not undo this turn.";
      return null;
    }
  }

  private async reverseTurnStrikes(
    current: AdventureSession,
    snapshot: AdventureUndoSnapshot,
  ): Promise<{ ok: true; reversedSheetDelta: number } | { ok: false }> {
    const netEsserDelta = (snapshot.esserAppliedDeltas ?? []).reduce(
      (sum, item) => sum + item.appliedDelta,
      0,
    );
    if (netEsserDelta === 0) return { ok: true, reversedSheetDelta: 0 };
    const reverse = this.runtime.deps.esser.reverseStrikeDelta;
    if (!reverse) {
      this.runtime.state.errorMessage =
        "Could not undo because the character sheet could not be updated: ESSER reversal is unavailable.";
      return { ok: false };
    }
    try {
      const reversal = await reverse(current, netEsserDelta);
      if (reversal.ok)
        return { ok: true, reversedSheetDelta: reversal.appliedDelta };
      this.runtime.state.errorMessage = `Could not undo because the character sheet could not be updated: ${reversal.reason}`;
      return { ok: false };
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      this.runtime.state.errorMessage = `Could not undo because the character sheet could not be updated: ${reason}`;
      return { ok: false };
    }
  }

  private async saveRestoredOrCompensate(
    current: AdventureSession,
    restored: AdventureSession,
    reversedSheetDelta: number,
  ): Promise<AdventureSession | null> {
    const compensate = async () => {
      if (reversedSheetDelta === 0) return;
      await this.runtime.deps.esser
        .reverseStrikeDelta?.(current, reversedSheetDelta)
        .catch(() => {});
    };
    try {
      this.runtime.assertCurrentSession(current);
      const saved = await this.runtime.deps.repository.save(
        current.revision,
        restored,
      );
      if (saved.ok) return saved.session;
      await compensate();
      this.runtime.state.errorMessage = saved.error.message;
      return null;
    } catch (cause) {
      await compensate();
      this.runtime.state.errorMessage =
        cause instanceof Error ? cause.message : "Could not undo this turn.";
      return null;
    }
  }

  async restore(editedAction: string | null): Promise<boolean> {
    if (!this.canStartRestore(editedAction)) return false;
    const state = this.runtime.state;
    this.rewinding = true;
    state.errorMessage = null;
    try {
      const current = state.session;
      if (!current) {
        this.snapshotMeta = null;
        return false;
      }
      const snapshot = await this.loadAndVerifyRestoreTarget(current);
      if (!snapshot) return false;
      this.runtime.summarizer.cancel();
      const strikeReversal = await this.reverseTurnStrikes(current, snapshot);
      if (!strikeReversal.ok) return false;
      const restored = buildRestoredSession(
        snapshot,
        current,
        this.runtime.deps.now(),
      );
      const saved = await this.saveRestoredOrCompensate(
        current,
        restored,
        strikeReversal.reversedSheetDelta,
      );
      if (!saved) return false;
      await this.runtime.deps
        .clearGenerationInteraction(saved.id)
        .catch(() => {});
      await this.runtime.reconcileLocalSave("unknown", saved, false);
      await this.clearSidecar(saved.vaultId, saved.id);
      state.session = saved;
      state.streamedNarration = "";
      state.lastTurnRejection = null;
      state.lastRollResult = null;
      state.phase = "ready";
      state.composerMode = "play";
      state.draft =
        editedAction !== null ? editedAction.trim() : snapshot.playerAction;
      return true;
    } finally {
      this.rewinding = false;
    }
  }
}
