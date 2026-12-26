import {
  selectAdventureContinuationCandidates,
  selectPendingAdventureCompletion,
  type AdventureContinuationCandidate,
} from "@codex/adventure-engine";
import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

type NotificationSink = Pick<typeof notificationStore, "notify">;

/**
 * Acknowledge a completion event via the manager, surfacing a non-fatal error
 * notification if persistence fails so lifecycle exit can still proceed.
 */
async function acknowledgeCompletionSafely(
  manager: AdventureManager,
  eventId: string,
  notifications: NotificationSink = notificationStore,
): Promise<void> {
  if (manager.readOnly) return;
  try {
    await manager.acknowledgeCompletion(eventId);
  } catch {
    notifications.notify(
      "Dismissed for this view, but the acknowledgement could not be saved.",
      "error",
    );
  }
}

/**
 * Resolve and acknowledge the latest unacknowledged completion before an
 * explicit OOC lifecycle exit so resuming/reopening cannot replay it.
 * Returns `false` if the active session was superseded while awaiting.
 */
export async function acknowledgePendingAdventureCompletion(
  manager: AdventureManager,
  notifications: NotificationSink = notificationStore,
): Promise<boolean> {
  const originSessionId = manager.session?.id;
  if (!manager.session) return true;
  const pending = selectPendingAdventureCompletion(manager.session, {
    includeUnacknowledged: true,
    sourcePackage: manager.peekSourcePackage?.() ?? undefined,
  });
  if (pending) {
    await acknowledgeCompletionSafely(manager, pending.eventId, notifications);
  }
  return !originSessionId || manager.session?.id === originSessionId;
}

/** Completion choices and their shared in-flight guard belong to this view. */
export class AdventureFocusCompletion {
  private dismissedIds = $state<string[]>([]);
  busy = $state(false);

  private rawPending = $derived.by(() => {
    const manager = this.getManager();
    if (
      !manager.session ||
      manager.phase === "generating" ||
      manager.streamedNarration ||
      manager.session.pendingRoll
    ) {
      return null;
    }
    const latestOoc = manager.session.oocExchanges?.at(-1);
    const hasOocFinishIntent =
      latestOoc?.status === "answered" &&
      latestOoc.lifecycleIntent === "finish-arc";
    return selectPendingAdventureCompletion(manager.session, {
      includeUnacknowledged: hasOocFinishIntent,
      sourcePackage: manager.peekSourcePackage?.() ?? undefined,
    });
  });

  readonly pending = $derived.by(() => {
    const pending = this.rawPending;
    return pending && !this.dismissedIds.includes(pending.eventId)
      ? pending
      : null;
  });

  readonly continuations = $derived.by(() => {
    const pending = this.pending;
    const session = this.getManager().session;
    return pending && session
      ? selectAdventureContinuationCandidates(session, {
          sourceOutcomeId: pending.eventId,
        })
      : null;
  });

  constructor(
    private readonly getManager: () => AdventureManager,
    private readonly restoreFocus: () => void,
    private readonly notifications: Pick<
      typeof notificationStore,
      "notify"
    > = notificationStore,
  ) {}

  continueExploring(eventId: string): Promise<void> {
    return this.run(() => this.dismiss(eventId));
  }

  findAnother(eventId: string): Promise<void> {
    return this.leave(
      eventId,
      "close",
      "Unable to leave this adventure right now. Please try again.",
    );
  }

  finish(eventId: string): Promise<void> {
    return this.leave(
      eventId,
      "end",
      "Unable to archive this adventure right now. You can retry or continue exploring.",
    );
  }

  launch(
    eventId: string,
    candidate: AdventureContinuationCandidate,
  ): Promise<void> {
    return this.run(async () => {
      await this.getManager().launchContinuation(candidate);
      await this.dismiss(eventId);
    }, "Unable to launch that story right now. Please try again.");
  }

  private leave(
    eventId: string,
    action: "close" | "end",
    errorMessage: string,
  ): Promise<void> {
    return this.run(async () => {
      const originSessionId = this.getManager().session?.id;
      await this.dismiss(eventId, false);
      if (
        originSessionId &&
        this.getManager().session?.id !== originSessionId
      ) {
        return;
      }
      await this.getManager()[action]();
    }, errorMessage);
  }

  private async dismiss(eventId: string, restoreFocus = true): Promise<void> {
    const manager = this.getManager();
    await acknowledgeCompletionSafely(manager, eventId, this.notifications);
    if (!this.dismissedIds.includes(eventId)) {
      this.dismissedIds = [...this.dismissedIds, eventId];
    }
    if (restoreFocus) this.restoreFocus();
  }

  private async run(
    action: () => Promise<void>,
    errorMessage?: string,
  ): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await action();
    } catch (error) {
      if (!errorMessage) throw error;
      this.notifications.notify(errorMessage, "error");
    } finally {
      this.busy = false;
    }
  }
}
