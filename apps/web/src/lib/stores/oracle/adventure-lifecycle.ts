import type { AdventureSession } from "@codex/adventure-engine";
import type { AdventureControlLease } from "#lib/services/adventure/adventure-control-lease.js";
import { systemClock, type Clock } from "#lib/utils/runtime-deps.js";

import { PACKAGE_UNAVAILABLE_COPY } from "#lib/services/adventure/adventure-start-failure.js";
import type { AdventureRuntime } from "./adventure-runtime";

function isReadOnlyLoad(
  loaded: Exclude<
    Awaited<ReturnType<AdventureRuntime["deps"]["repository"]["load"]>>,
    { condition: "unreadable" }
  >,
): boolean {
  return (
    loaded.condition === "duplicate-active-conflict" ||
    loaded.condition === "migration-recovery" ||
    loaded.session.status === "archived"
  );
}

/**
 * A control lease lapses at most 10s after its holder stops renewing (a
 * closed, reloaded or backgrounded tab often cannot release it). Waiting that
 * long once beats making the player click again and again.
 */
export const TAKE_CONTROL_WAIT_MS = 11_000;
export const TAKE_CONTROL_POLL_MS = 1_000;

export class AdventureLifecycle {
  private leaseHeldByOther = false;
  private readonly state;
  constructor(
    private readonly runtime: AdventureRuntime,
    private readonly resolveRoll: () => Promise<void> = async () => {},
    private readonly clock: Clock = systemClock,
  ) {
    this.state = runtime.state;
  }

  async open(
    vaultId: string,
    sessionId: string,
    isCurrent?: () => boolean,
    options?: { autoResumeRecordedRoll?: boolean },
  ): Promise<void> {
    const request = isCurrent ? null : ++this.runtime.activeRestoreRequest;
    const isRequestCurrent =
      isCurrent ?? (() => request === this.runtime.activeRestoreRequest);
    const loaded = await this.runtime.deps.repository.load(vaultId, sessionId);
    if (loaded.condition === "unreadable") throw loaded.error;
    if (!isRequestCurrent()) return;
    const readOnly = isReadOnlyLoad(loaded);
    if (await this.openUnavailable(loaded.session, isRequestCurrent)) return;
    try {
      this.runtime.deps.warmArtworkCatalogue();
    } catch {
      // Artwork warming is optional and non-blocking.
    }
    const opened = await this.acquireAndRefreshOpenedSession(
      vaultId,
      sessionId,
      loaded.session,
      readOnly,
      isRequestCurrent,
    );
    if (!opened) return;
    if (!isRequestCurrent()) {
      if (opened.lease) await this.runtime.deps.authority.release(opened.lease);
      return;
    }
    this.activateOpenedSession(opened.session, opened.readOnly, opened.lease);
    await this.resumeRecordedRollIfNeeded(
      isRequestCurrent,
      options?.autoResumeRecordedRoll,
    );
  }

  /** Shows a package session whose pinned package fails its check, read-only. */
  private async openUnavailable(
    session: AdventureSession,
    isCurrent: () => boolean,
  ): Promise<boolean> {
    if (!session.sourcePackage || session.status !== "active") return false;
    const check = await this.runtime.deps.packages.verifyPin(session);
    if (check.status === "available") return false;
    if (!isCurrent()) return true;
    if (
      !this.state.session ||
      this.state.session.id !== session.id ||
      this.state.session.vaultId !== session.vaultId
    ) {
      this.state.lastTurnRejection = null;
    }
    this.state.session = session;
    await this.runtime.enterPackageUnavailable(check.otherVersionAvailable);
    return true;
  }

  private async acquireAndRefreshOpenedSession(
    vaultId: string,
    sessionId: string,
    session: AdventureSession,
    readOnly: boolean,
    isCurrent: () => boolean,
  ): Promise<{
    session: AdventureSession;
    readOnly: boolean;
    lease: AdventureControlLease | null;
  } | null> {
    const lease = await this.acquireOpenedSessionLease(
      vaultId,
      sessionId,
      readOnly,
      isCurrent,
    );
    if (!lease) return { session, readOnly: true, lease: null };
    if (!isCurrent()) {
      await this.runtime.deps.authority.release(lease);
      return null;
    }
    return this.refreshOpenedSession(vaultId, sessionId, lease, isCurrent);
  }

  private async refreshOpenedSession(
    vaultId: string,
    sessionId: string,
    lease: AdventureControlLease,
    isCurrent: () => boolean,
  ): Promise<{
    session: AdventureSession;
    readOnly: boolean;
    lease: AdventureControlLease | null;
  } | null> {
    let refreshed: Awaited<
      ReturnType<typeof this.runtime.deps.repository.load>
    >;
    try {
      refreshed = await this.runtime.deps.repository.load(vaultId, sessionId);
    } catch (cause) {
      await this.runtime.deps.authority.release(lease);
      throw cause;
    }
    if (!isCurrent()) {
      await this.runtime.deps.authority.release(lease);
      return null;
    }
    if (refreshed.condition === "unreadable") {
      await this.runtime.deps.authority.release(lease);
      throw refreshed.error;
    }
    const canWrite =
      refreshed.condition === "normal" && refreshed.session.status === "active";
    if (!canWrite) await this.runtime.deps.authority.release(lease);
    return {
      session: refreshed.session,
      readOnly: !canWrite,
      lease: canWrite ? lease : null,
    };
  }

  /**
   * Retry a previously unavailable control lease without stealing it from
   * another tab. open() reloads the latest committed session before enabling
   * writes, so a stale read-only transcript cannot overwrite newer turns.
   */
  async tryTakeControl(): Promise<boolean> {
    const session = this.state.session;
    if (
      !session ||
      !this.state.readOnly ||
      session.status !== "active" ||
      !this.runtime.deps.isVaultCurrent(session.vaultId)
    ) {
      return false;
    }
    const request = ++this.runtime.activeRestoreRequest;
    const isCurrent = () =>
      request === this.runtime.activeRestoreRequest &&
      this.state.session?.vaultId === session.vaultId &&
      this.state.session?.id === session.id;
    return this.openUntilLeaseLapses(session, isCurrent);
  }

  private async openUntilLeaseLapses(
    session: AdventureSession,
    isCurrent: () => boolean,
  ): Promise<boolean> {
    const deadline = this.clock.now() + TAKE_CONTROL_WAIT_MS;
    do {
      this.leaseHeldByOther = false;
      await this.open(session.vaultId, session.id, isCurrent);
      if (!isCurrent()) return false;
      if (!this.state.readOnly) return true;
      // Only a held lease can clear by waiting; other read-only causes
      // (archived, recovery) will not.
      if (!this.leaseHeldByOther) return false;
      await new Promise((resolve) => setTimeout(resolve, TAKE_CONTROL_POLL_MS));
    } while (this.clock.now() < deadline);
    return false;
  }

  private async acquireOpenedSessionLease(
    vaultId: string,
    sessionId: string,
    readOnly: boolean,
    isCurrent: () => boolean,
  ): Promise<AdventureControlLease | null> {
    if (readOnly) return null;
    const acquired = await this.runtime.deps.authority.acquire({
      vaultId,
      sessionId,
    });
    if (!isCurrent()) {
      if (acquired.ok)
        await this.runtime.deps.authority.release(acquired.lease);
      return null;
    }
    this.leaseHeldByOther = !acquired.ok && acquired.reason === "held";
    return acquired.ok ? acquired.lease : null;
  }

  private activateOpenedSession(
    session: AdventureSession,
    readOnly: boolean,
    lease: AdventureControlLease | null,
  ) {
    this.state.session = session;
    this.state.readOnly = readOnly;
    this.state.composerMode = "play";
    this.state.oocDraft = "";
    this.state.oocGenerating = false;
    this.state.rollMutationPending = false;
    this.state.oocErrorMessage = null;
    this.state.lastTurnRejection = null;
    this.state.packageUnavailable = null;
    if (this.state.errorCause === "package-unavailable")
      this.state.errorCause = null;
    if (lease) {
      this.state.lease = lease;
      this.runtime.deps.coordinator.start(lease);
    }
    this.state.phase = session.pendingRoll?.suppliedOutcome
      ? "ready-to-resolve"
      : session.pendingRoll
        ? "awaiting-roll"
        : "ready";
  }

  private async resumeRecordedRollIfNeeded(
    isCurrent: () => boolean,
    autoResumeOverride?: boolean,
  ) {
    const shouldAutoResume =
      autoResumeOverride ?? this.runtime.deps.autoResumeRecordedRoll;
    if (
      shouldAutoResume &&
      !this.state.readOnly &&
      this.state.session?.pendingRoll?.suppliedOutcome &&
      this.state.lease &&
      isCurrent()
    ) {
      await this.resolveRoll();
    }
  }

  private resetAdventureView(): void {
    this.state.session = null;
    this.state.readOnly = false;
    this.state.draft = "";
    this.state.composerMode = "play";
    this.state.oocDraft = "";
    this.state.oocGenerating = false;
    this.state.oocErrorMessage = null;
    this.state.streamedNarration = "";
    this.state.errorMessage = null;
    this.state.lastTurnRejection = null;
    this.state.lastRollResult = null;
    this.state.phase = "idle";
  }

  private async leavePreviousVault(
    vaultId: string,
    isCurrent: () => boolean,
  ): Promise<boolean> {
    if (!this.state.session || this.state.session.vaultId === vaultId)
      return true;
    await this.destroy(isCurrent);
    if (!isCurrent()) return false;
    this.resetAdventureView();
    return true;
  }

  /**
   * Moves from the adventure being played to another one: releases control of
   * the current adventure first, so its lease and coordinator do not leak.
   */
  async switchTo(
    vaultId: string,
    sessionId: string,
    options?: { autoResumeRecordedRoll?: boolean },
  ): Promise<void> {
    if (
      this.state.session?.vaultId === vaultId &&
      this.state.session.id === sessionId
    ) {
      return;
    }
    if (this.state.session) await this.close();
    await this.open(vaultId, sessionId, undefined, options);
  }

  async openActive(vaultId: string): Promise<boolean> {
    const request = ++this.runtime.activeRestoreRequest;
    const isCurrent = () => request === this.runtime.activeRestoreRequest;
    if (
      this.state.session?.vaultId === vaultId &&
      this.state.session.status === "active"
    ) {
      return true;
    }
    if (!(await this.leavePreviousVault(vaultId, isCurrent))) return false;
    const { effectiveActiveId } =
      await this.runtime.deps.repository.list(vaultId);
    if (!isCurrent() || !effectiveActiveId) return false;
    await this.open(vaultId, effectiveActiveId, isCurrent);
    return isCurrent() && this.state.session?.vaultId === vaultId;
  }

  private async archiveSession(
    session: AdventureSession,
  ): Promise<AdventureSession> {
    const result = await this.runtime.deps.repository.archive(
      session.vaultId,
      session.id,
      session.revision,
    );
    if (!result.ok) throw result.error;
    return result.session;
  }

  /**
   * Stops the control coordinator, capturing (not swallowing) a cleanup
   * failure so callers can settle their view state first and only then
   * surface the error. The coordinator drops its in-memory lease either
   * way, so a later leave never retries the same failing release.
   */
  private async stopCoordinator(): Promise<unknown> {
    try {
      await this.runtime.deps.coordinator.stop();
      return null;
    } catch (error) {
      return error;
    }
  }

  async end(): Promise<void> {
    const session = this.state.session;
    if (!session || this.state.readOnly) return;
    const request = ++this.runtime.activeRestoreRequest;
    const isCurrent = () =>
      request === this.runtime.activeRestoreRequest &&
      this.state.session?.id === session.id;
    this.runtime.summarizer.cancel();
    const archived = await this.archiveSession(session);
    if (!isCurrent()) return;
    this.state.session = archived;
    void this.runtime.deps.clearGenerationInteraction(archived.id);
    this.state.readOnly = true;
    const cleanupError = await this.stopCoordinator();
    if (!isCurrent()) return;
    this.state.lease = null;
    this.state.phase = "ready";
    if (cleanupError) throw cleanupError;
  }

  /**
   * Closes the active adventure view, releases the control lease, and returns
   * the UI to the start/archive screen without archiving the adventure.
   * Progress remains safely persisted in the repository.
   */
  async close(): Promise<void> {
    const request = ++this.runtime.activeRestoreRequest;
    const originSessionId = this.state.session?.id;
    const capturedLease = this.state.lease;
    const isCurrent = () =>
      request === this.runtime.activeRestoreRequest &&
      this.state.session?.id === originSessionId;
    this.runtime.summarizer.cancel();
    this.runtime.generationController?.abort();
    this.runtime.generationController = null;
    this.runtime.oocController?.abort();
    this.runtime.oocController = null;
    if (this.state.session) {
      void this.runtime.deps.clearGenerationInteraction(this.state.session.id);
    }
    let cleanupError = await this.stopCoordinator();
    if (!isCurrent()) return;
    if (capturedLease) {
      try {
        await this.runtime.deps.authority.release(capturedLease);
      } catch (error) {
        cleanupError ??= error;
      }
      if (!isCurrent()) return;
      this.state.lease = null;
    }
    // Reset the view before surfacing a cleanup failure: leaving must not
    // depend on the lease release succeeding.
    this.resetAdventureView();
    this.state.packageUnavailable = null;
    if (this.state.errorCause === "package-unavailable")
      this.state.errorCause = null;
    if (cleanupError) throw cleanupError;
  }

  /**
   * Re-runs open() for a session paused by a missing or changed package. It
   * never generates a turn and never moves the session to another version.
   */
  async retryPackageCheck(): Promise<boolean> {
    const session = this.state.session;
    if (!session || this.state.phase !== "package-unavailable") return false;
    await this.open(session.vaultId, session.id);
    return (
      !this.state.readOnly &&
      this.state.phase !== "package-unavailable" &&
      this.state.lease !== null
    );
  }

  /**
   * Archives the current session even when this tab never holds (or has
   * lost) the control lease — recovers a session stuck read-only with no
   * other tab actually able to advance it, e.g. one whose opening-turn
   * generation failed and whose own cleanup archive also failed, leaving
   * an orphaned lease that keeps renewing itself. Goes straight through
   * the repository's revision check rather than `manager.end()`'s
   * lease-based `readOnly` gate: if another tab is genuinely mid-turn, its
   * next save will have moved the revision on, so this fails with
   * `revision-conflict` instead of silently cutting it off.
   */
  async forceEnd(): Promise<void> {
    if (!this.state.session) return;
    this.runtime.summarizer.cancel();
    const archived = await this.archiveSession(this.state.session);
    void this.runtime.deps.clearGenerationInteraction(archived.id);
    const cleanupError = await this.stopCoordinator();
    this.state.lease = null;
    this.state.session = null;
    this.state.lastTurnRejection = null;
    this.state.readOnly = false;
    this.state.errorMessage = null;
    this.state.phase = "idle";
    if (cleanupError) throw cleanupError;
  }

  /**
   * Resumes an archived (or freshly duplicated) adventure. A Vault may hold
   * several active adventures; this one simply becomes active again.
   */
  async resumeArchived(
    vaultId: string,
    sessionId: string,
  ): Promise<AdventureSession> {
    const loaded = await this.runtime.deps.repository.load(vaultId, sessionId);
    if (loaded.condition === "unreadable") throw loaded.error;
    if (
      loaded.session.sourcePackage &&
      (await this.runtime.deps.packages.verifyPin(loaded.session)).status ===
        "unavailable"
    ) {
      throw new Error(PACKAGE_UNAVAILABLE_COPY);
    }
    const now = this.runtime.deps.now();
    const resumed: AdventureSession = {
      ...loaded.session,
      status: "active",
      revision: loaded.session.revision + 1,
      updatedAt: now,
      lastPlayedAt: now,
    };
    const saved = await this.runtime.deps.repository.save(
      loaded.session.revision,
      resumed,
    );
    if (!saved.ok) throw saved.error;
    await this.switchTo(vaultId, sessionId);
    if (!this.state.session) throw new Error("resume-failed");
    return this.state.session;
  }

  async destroy(isCurrent?: () => boolean): Promise<void> {
    if (!isCurrent) this.runtime.activeRestoreRequest += 1;
    this.runtime.summarizer.cancel();
    this.runtime.generationController?.abort();
    this.runtime.generationController = null;
    this.runtime.oocController?.abort();
    this.runtime.oocController = null;
    this.state.oocGenerating = false;
    try {
      await this.runtime.deps.coordinator.stop();
    } finally {
      this.state.lease = null;
    }
  }
}
