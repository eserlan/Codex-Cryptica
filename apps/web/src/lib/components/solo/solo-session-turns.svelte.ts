import type {
  AdventureContinuationCandidate,
  AdventureSession,
} from "@codex/adventure-engine";
import { type SoloRecoveryTarget } from "./solo-adventure-eligibility.js";
import { commitPackageOpening } from "./solo-session-package-start.svelte.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export function isBusy(this: SoloAdventureSessionController): boolean {
  return (
    this.reloading ||
    this.completionMutationPending ||
    this.manager.phase === "generating" ||
    Boolean(this.manager.oocGenerating) ||
    Boolean(this.manager.rollMutationPending) ||
    Boolean(this.manager.rewinding)
  );
}

export function canRunTurnAction(
  this: SoloAdventureSessionController,
): boolean {
  return (
    !this.disposed &&
    !this.isGuestBlocked() &&
    Boolean(this.manager.session) &&
    !this.manager.readOnly &&
    !this.isBusy()
  );
}

export function canRetryOpening(this: SoloAdventureSessionController): boolean {
  const session = this.manager.session;
  return (
    !this.disposed &&
    !this.isGuestBlocked() &&
    Boolean(session) &&
    !this.manager.readOnly &&
    session!.turns.length === 0 &&
    !session!.pendingRoll &&
    this.manager.phase !== "generating"
  );
}

export function canResolvePendingRoll(
  this: SoloAdventureSessionController,
): boolean {
  return (
    !this.disposed &&
    !this.isGuestBlocked() &&
    Boolean(this.manager.session?.pendingRoll?.suppliedOutcome) &&
    !this.manager.readOnly &&
    !this.isBusy()
  );
}

export function settlePhaseRecovery(
  this: SoloAdventureSessionController,
  target: SoloRecoveryTarget,
): void {
  if (this.disposed) return;
  if (this.manager.phase === "error" || this.manager.phase === "offline") {
    this.recovery = this.classifyFailure(target, this.manager.errorMessage);
  }
}

export function recordCommitIfAdvanced(
  this: SoloAdventureSessionController,
  prevRevision: number,
): void {
  const current = this.manager.session;
  if (
    !this.disposed &&
    current &&
    current.revision > prevRevision &&
    !this.lastSaveError
  ) {
    this.confirmExitWithUnsaved = false;
    this.saveStore.markCampaignCommitted(
      current.vaultId,
      current.id,
      current.updatedAt,
    );
  }
}

export async function runTrackedTurn(
  this: SoloAdventureSessionController,
  action: () => Promise<void>,
  afterCommit?: () => void,
): Promise<void> {
  const run = (async () => {
    const prevRevision = this.manager.session?.revision ?? -1;
    this.recovery = null;
    this.lastProviderError = null;
    this.lastSaveError = null;
    await action();
    this.recordCommitIfAdvanced(prevRevision);
    afterCommit?.();
  })();
  this.activeTurnTask = run;
  try {
    await run;
  } finally {
    if (this.activeTurnTask === run) {
      this.activeTurnTask = null;
    }
  }
}

export async function submitPlayAction(
  this: SoloAdventureSessionController,
  action?: string,
): Promise<void> {
  if (!canSubmitPlay(this)) return;
  const text = action ?? this.manager.draft;
  if (!text.trim()) return;
  this.manager.draft = text;
  await this.ensureSettingsBeforeAction();
  if (!canSubmitPlay(this) || !this.checkActionEligibility("play")) {
    return;
  }

  await this.runTrackedTurn(
    () => this.manager.submitAction(text, true),
    () => this.settlePhaseRecovery("play"),
  );
}

export async function undoLatestTurn(
  this: SoloAdventureSessionController,
): Promise<boolean> {
  if (!this.canRunTurnAction() || !this.manager.canRewindLatestTurn) {
    return false;
  }
  this.cancelledRecordedRollId = null;
  let ok = false;
  await this.runTrackedTurn(async () => {
    ok = await this.manager.undoLatestTurn();
  });
  return ok;
}

async function runPreFlightRewind(
  controller: SoloAdventureSessionController,
  action: () => Promise<boolean>,
): Promise<boolean> {
  if (
    !controller.canRunTurnAction() ||
    !controller.manager.canRewindLatestTurn
  ) {
    return false;
  }
  await controller.ensureSettingsBeforeAction();
  if (
    !controller.canRunTurnAction() ||
    !controller.manager.canRewindLatestTurn ||
    !controller.checkActionEligibility("play")
  ) {
    return false;
  }
  controller.cancelledRecordedRollId = null;
  let ok = false;
  await controller.runTrackedTurn(
    async () => {
      ok = await action();
    },
    () => controller.settlePhaseRecovery("play"),
  );
  return ok;
}

export async function editAndRerunLatestTurn(
  this: SoloAdventureSessionController,
  editedAction: string,
): Promise<boolean> {
  const trimmed = editedAction.trim();
  if (!trimmed) return false;
  return runPreFlightRewind(this, () =>
    this.manager.editAndRerunLatestTurn(trimmed),
  );
}

export async function regenerateLatestTurn(
  this: SoloAdventureSessionController,
): Promise<boolean> {
  return runPreFlightRewind(this, () => this.manager.regenerateLatestTurn());
}

export async function runOocAction(
  this: SoloAdventureSessionController,
  run: () => Promise<void>,
): Promise<void> {
  await this.ensureSettingsBeforeAction();
  if (!this.canRunTurnAction() || !this.checkActionEligibility("ooc")) {
    return;
  }

  await this.runTrackedTurn(run, () => {
    if (
      !this.disposed &&
      !this.isGuestBlocked() &&
      this.manager.oocErrorMessage
    ) {
      this.recovery = this.classifyFailure("ooc", this.manager.oocErrorMessage);
    }
  });
}

export async function submitAskGm(
  this: SoloAdventureSessionController,
  question?: string,
): Promise<void> {
  if (!this.canRunTurnAction()) return;
  const text = question ?? this.manager.oocDraft;
  if (!text.trim()) return;
  this.manager.oocDraft = text;
  await this.runOocAction(() => this.manager.submitOocQuestion(text, true));
}

export async function retryOocQuestion(
  this: SoloAdventureSessionController,
  exchangeId: string,
): Promise<void> {
  if (!this.canRunTurnAction()) return;
  await this.runOocAction(() => this.manager.retryOocQuestion(exchangeId));
}

export async function retryOpening(
  this: SoloAdventureSessionController,
): Promise<void> {
  if (!this.canRetryOpening()) return;
  await this.ensureSettingsBeforeAction();
  if (!this.canRetryOpening() || !this.checkActionEligibility("opening")) {
    return;
  }

  await this.runTrackedTurn(
    () => this.manager.retryOpening(),
    () => finishRetriedOpening.call(this),
  );
}

export async function resolvePendingRoll(
  this: SoloAdventureSessionController,
): Promise<void> {
  if (!this.canResolvePendingRoll()) return;
  await this.ensureSettingsBeforeAction();
  if (!this.canResolvePendingRoll() || !this.checkActionEligibility("roll")) {
    return;
  }
  this.cancelledRecordedRollId = null;

  await this.runTrackedTurn(
    () => this.manager.resolveRoll(),
    () => this.settlePhaseRecovery("roll"),
  );
}

export function cancel(this: SoloAdventureSessionController): void {
  const pendingRoll = this.manager.session?.pendingRoll;
  if (
    pendingRoll?.id &&
    (pendingRoll.suppliedOutcome ||
      this.manager.phase === "generating" ||
      this.manager.rollMutationPending)
  ) {
    this.cancelledRecordedRollId = pendingRoll.id;
  }
  this.manager.cancel();
  this.lastProviderError = null;
  this.recovery = null;
}

export async function launchContinuation(
  this: SoloAdventureSessionController,
  candidate: AdventureContinuationCandidate,
): Promise<AdventureSession> {
  if (this.disposed || this.manager.readOnly || !this.manager.session) {
    throw new Error("adventure-session-read-only");
  }
  return this.runCompletionMutation(async () => {
    const updated = await this.manager.launchContinuation(candidate);
    if (!this.disposed) {
      this.saveStore.markCampaignCommitted(
        updated.vaultId,
        updated.id,
        updated.updatedAt,
      );
    }
    return updated;
  });
}

export async function acknowledgeCompletion(
  this: SoloAdventureSessionController,
  eventId: string,
): Promise<"persisted" | "noop" | "failed"> {
  const session = this.manager.session;
  if (this.disposed || !session || this.manager.readOnly) return "noop";
  if (session.acknowledgedOutcomeIds?.includes(eventId)) return "noop";
  if (this.isTurnInFlight) return "failed";
  try {
    return await this.runCompletionMutation(async () => {
      const prevRevision = this.manager.session?.revision ?? -1;
      this.lastSaveError = null;
      await this.manager.acknowledgeCompletion(eventId);
      if (this.lastSaveError) return "failed";
      const current = this.manager.session;
      if (current && current.revision > prevRevision) {
        this.recordCommitIfAdvanced(prevRevision);
        return "persisted";
      }
      return "noop";
    });
  } catch {
    return "failed";
  }
}

export async function runCompletionMutation<T>(
  this: SoloAdventureSessionController,
  work: () => Promise<T>,
): Promise<T> {
  if (this.isTurnInFlight) throw new Error("adventure-session-busy");
  this.completionMutationPending = true;
  const task = work();
  this.completionMutationTask = task;
  try {
    return await task;
  } finally {
    if (this.completionMutationTask === task) {
      this.completionMutationTask = null;
      this.completionMutationPending = false;
    }
  }
}

function finishRetriedOpening(this: SoloAdventureSessionController): void {
  this.settlePhaseRecovery("opening");
  const pendingPkg = this.pendingPackageOpening;
  const current = this.manager.session;
  if (!pendingPkg || !current || !matchesPendingPackage(pendingPkg, current))
    return;
  commitPackageOpening.call(this, pendingPkg.vaultId, current, pendingPkg);
}

function canSubmitPlay(controller: SoloAdventureSessionController): boolean {
  return (
    controller.canRunTurnAction() && !controller.manager.session?.pendingRoll
  );
}

function matchesPendingPackage(
  pending: NonNullable<SoloAdventureSessionController["pendingPackageOpening"]>,
  current: AdventureSession,
): boolean {
  return (
    current.turns.length > 0 &&
    current.vaultId === pending.vaultId &&
    (pending.sessionId === null || current.id === pending.sessionId) &&
    current.sourcePackage?.hash === pending.hash
  );
}
