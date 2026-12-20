import {
  recordPendingRollOutcome,
  resolveRecordedRoll,
  dismissPendingRoll,
  type AdventureSession,
  type SuppliedRollOutcome,
} from "@codex/adventure-engine";
import { acceptedSession } from "./adventure-session";
import { generateAcceptedTurn } from "./adventure-turn-retry";

import {
  generationDescriptorFor,
  sceneBoundaryResetReason,
  type AdventureRuntime,
} from "./adventure-runtime";

export class AdventureRolls {
  private readonly state;
  private cancelPendingRollResolution = false;
  /** Runs after a roll's resolution turn is saved (settles ESSER Strikes). */
  onRollResolved?: () => Promise<void>;
  constructor(private readonly runtime: AdventureRuntime) {
    this.state = runtime.state;
  }

  private async persistRecordedOutcome(
    session: AdventureSession,
    outcome: SuppliedRollOutcome,
    onRecorded?: () => void,
  ): Promise<void> {
    const pendingRoll = session.pendingRoll;
    if (!pendingRoll) return;
    await this.runtime.verifyControl();
    const result = recordPendingRollOutcome(
      session,
      pendingRoll.inputId,
      outcome,
      this.runtime.rollMetadata(pendingRoll.inputId),
    );
    const next = acceptedSession(result, "invalid-roll");
    this.state.session = await this.runtime.saveTurn(session, next);
    this.state.errorMessage = null;
    this.state.phase = "ready-to-resolve";
    onRecorded?.();
    if (this.cancelPendingRollResolution) {
      this.cancelPendingRollResolution = false;
      return;
    }
    await this.resolveRoll();
  }

  /** `onRecorded` runs once the outcome is saved, before the GM resolves it. */
  async recordRollOutcome(
    outcome: SuppliedRollOutcome,
    onRecorded?: () => void,
  ): Promise<void> {
    if (
      !this.state.session?.pendingRoll ||
      this.state.readOnly ||
      this.state.oocGenerating ||
      this.state.rollMutationPending
    )
      return;
    this.state.rollMutationPending = true;
    this.cancelPendingRollResolution = false;
    try {
      await this.persistRecordedOutcome(
        this.state.session,
        outcome,
        onRecorded,
      );
    } catch (cause) {
      this.state.errorMessage =
        cause instanceof Error
          ? cause.message
          : "Unable to record the roll outcome.";
    } finally {
      this.cancelPendingRollResolution = false;
      this.state.rollMutationPending = false;
    }
  }

  async rollCodexDice(): Promise<void> {
    if (this.state.oocGenerating || this.state.rollMutationPending) return;
    const expression = this.state.session?.pendingRoll?.dice?.expression;
    if (!expression || this.state.session?.pendingRoll?.suppliedOutcome) return;
    let result: ReturnType<typeof this.runtime.deps.dice.evaluate>;
    try {
      result = this.runtime.deps.dice.evaluate(expression);
    } catch (cause) {
      this.state.errorMessage =
        cause instanceof Error
          ? `Invalid roll expression: ${cause.message}`
          : "Invalid roll expression.";
      return;
    }
    this.state.lastRollResult = `${expression} = ${result.total}`;
    await this.recordRollOutcome({
      kind: "numeric",
      value: result.total,
      label: `${expression} = ${result.total}`,
      // The dice as actually rolled, persisted with the outcome so the roll
      // history can show them later without re-deriving anything (#3443).
      parts: result.parts,
    });
  }

  private async saveRollResolutionTurn(
    session: AdventureSession,
    signal: AbortSignal,
  ): Promise<void> {
    const pendingRoll = session.pendingRoll;
    if (!pendingRoll?.suppliedOutcome) return;
    const next = await generateAcceptedTurn({
      generate: (correction) =>
        this.generateRollResolution(session, signal, correction),
      apply: (proposal, attempt) =>
        acceptedSession(
          resolveRecordedRoll(
            session,
            proposal,
            this.runtime.newTurnMetadata(
              pendingRoll.playerAction,
              generationDescriptorFor(proposal, {
                resetReason:
                  attempt === 2
                    ? "rejected-turn"
                    : sceneBoundaryResetReason(
                        session,
                        proposal,
                        this.runtime.deps.packages.peek(session),
                      ),
              }),
            ),
          ),
          "roll-rejected",
        ),
      signal,
      resetProviderContext: () =>
        this.runtime.deps.clearGenerationInteraction(session.id),
    });
    const saved = await this.runtime.saveTurn(session, next);
    if (!this.runtime.isGenerationWriteCurrent(session, signal)) return;
    this.state.session = saved;
    this.state.streamedNarration = "";
    this.state.phase = "ready";
    await this.onRollResolved?.();
  }

  private async generateRollResolution(
    session: AdventureSession,
    signal: AbortSignal,
    correction?: string,
  ) {
    const pendingRoll = session.pendingRoll!;
    const proposal = await this.runtime.deps.generation.generate(
      {
        session,
        phase: "roll-resolution",
        rollResolution: pendingRoll.suppliedOutcome,
        anchors: [],
        relevant: [],
        ...(correction ? { correction } : {}),
        onNarration: this.runtime.narrationPreview(session.id, signal),
      },
      { signal },
    );
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    if (proposal.kind !== "complete") {
      throw new Error("roll-resolution-requires-complete-turn");
    }
    return proposal;
  }

  async resolveRoll(): Promise<void> {
    if (
      !this.state.session?.pendingRoll?.suppliedOutcome ||
      this.state.readOnly ||
      this.state.phase === "generating" ||
      this.state.oocGenerating
    ) {
      return;
    }
    const session = this.state.session;
    await this.runtime.runTurnGeneration(
      (signal) => this.saveRollResolutionTurn(session, signal),
      "ready-to-resolve",
    );
  }

  cancel(): void {
    if (this.state.oocGenerating) {
      this.runtime.oocController?.abort();
      this.state.oocErrorMessage = null;
      return;
    }
    if (this.state.rollMutationPending) {
      this.cancelPendingRollResolution = true;
    }
    if (this.state.phase !== "generating") return;
    this.runtime.generationController?.abort();
    this.state.streamedNarration = "";
    if (this.state.session)
      void this.runtime.deps.clearGenerationInteraction(this.state.session.id);
    this.runtime.generationController = null;
    this.state.errorMessage = null;
    this.state.phase = this.state.session?.pendingRoll?.suppliedOutcome
      ? "ready-to-resolve"
      : "ready";
  }

  async dismissRoll(): Promise<void> {
    if (
      !this.state.session?.pendingRoll ||
      this.state.readOnly ||
      this.state.oocGenerating ||
      this.state.rollMutationPending
    )
      return;
    this.state.rollMutationPending = true;
    try {
      const session = this.state.session;
      const pendingRoll = session.pendingRoll!;
      const result = dismissPendingRoll(
        session,
        pendingRoll.inputId,
        this.runtime.rollMetadata(pendingRoll.inputId),
      );
      const next = acceptedSession(result, "invalid-roll");
      this.state.session = await this.runtime.saveTurn(session, next);
      this.state.phase = "ready";
    } finally {
      this.state.rollMutationPending = false;
    }
  }
}
