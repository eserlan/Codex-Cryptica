import {
  selectAdventureContinuationCandidates,
  type AdventureContinuationCandidate,
} from "@codex/adventure-engine";
import type { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
import type { SoloPlayerView } from "./solo-player-view.js";

export interface SoloCompletionStat {
  id: string;
  label: string;
  value: string;
}

export interface SoloCompletionRecap {
  stats: SoloCompletionStat[];
  highlights: string[];
}

const MAX_HIGHLIGHTS = 3;
const LAUNCH_ERROR_COPY =
  "Couldn't start that related adventure right now. Your completed ending is still here — try again or continue exploring.";
const READ_ONLY_LAUNCH_COPY =
  "This adventure is currently read-only, so a related adventure can't be started here.";
const ACK_ERROR_COPY =
  "Couldn't save that ending acknowledgement. Your ending summary is still open — try again.";
const LEAVE_ERROR_COPY =
  "Unable to leave this ending right now. Your progress is still saved.";

function pushCountStat(
  stats: SoloCompletionStat[],
  id: string,
  count: number,
  singular: string,
  plural: string,
): void {
  if (count <= 0) return;
  stats.push({
    id,
    label: count === 1 ? singular : plural,
    value: String(count),
  });
}

function collectHighlights(view: SoloPlayerView): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw: string | undefined) => {
    const trimmed = raw?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key) || out.length >= MAX_HIGHLIGHTS) return;
    seen.add(key);
    out.push(trimmed);
  };
  for (const item of view.discoveries) push(item.title ?? item.text);
  for (const fact of view.provisionalFacts) push(fact.name);
  return out;
}

/**
 * Derives spoiler-safe completion counts and highlights strictly from the
 * allowlisted `SoloPlayerView`. Zero/missing fields are omitted.
 */
export function deriveSoloCompletionRecap(
  view: SoloPlayerView,
): SoloCompletionRecap {
  const stats: SoloCompletionStat[] = [];
  pushCountStat(stats, "turns", view.transcript.length, "turn", "turns");
  pushCountStat(
    stats,
    "discoveries",
    view.discoveries.length + view.provisionalFacts.length,
    "discovery",
    "discoveries",
  );
  pushCountStat(stats, "people", view.knownPeople.length, "person", "people");
  pushCountStat(stats, "places", view.knownPlaces.length, "place", "places");
  if (view.elapsedLabel) {
    stats.push({ id: "elapsed", label: "elapsed", value: view.elapsedLabel });
  }
  return { stats, highlights: collectHighlights(view) };
}

/** Solo completion state and guarded actions that keep failures in-view. */
export class SoloAdventureCompletionController {
  private dismissedIds = $state<string[]>([]);
  busy = $state(false);
  errorMessage = $state<string | null>(null);

  readonly pending = $derived.by(() => {
    const controller = this.getController();
    const view = this.getView();
    const completion = view?.completion ?? null;
    if (
      !completion ||
      !controller.manager.session ||
      controller.manager.phase === "generating" ||
      controller.manager.streamedNarration ||
      controller.manager.session.pendingRoll
    ) {
      return null;
    }
    return this.dismissedIds.includes(completion.eventId) ? null : completion;
  });

  readonly recap = $derived.by(() => {
    const view = this.getView();
    return view
      ? deriveSoloCompletionRecap(view)
      : { stats: [], highlights: [] };
  });

  readonly candidates = $derived.by((): AdventureContinuationCandidate[] => {
    const pending = this.pending;
    const session = this.getController().manager.session;
    if (!pending || !session || pending.continuations.length === 0) return [];
    const safeById = new Map(pending.continuations.map((c) => [c.id, c]));
    return selectAdventureContinuationCandidates(session, {
      sourceOutcomeId: pending.eventId,
    })
      .candidates.map((candidate) => {
        const safe = safeById.get(candidate.id);
        if (!safe) return null;
        return {
          ...candidate,
          playerSafeTitle: safe.playerSafeTitle,
          playerSafePremise: safe.playerSafePremise,
          uncertainty: safe.uncertainty,
        };
      })
      .filter((item): item is AdventureContinuationCandidate => item !== null);
  });

  constructor(
    private readonly getController: () => SoloAdventureSessionController,
    private readonly getView: () => SoloPlayerView | null,
    private readonly restoreStoryFocus: () => void,
  ) {}

  private markDismissed(eventId: string): void {
    if (!this.dismissedIds.includes(eventId)) {
      this.dismissedIds = [...this.dismissedIds, eventId];
    }
  }

  private async acknowledgeSafely(eventId: string): Promise<boolean> {
    try {
      const outcome = await this.getController().acknowledgeCompletion(eventId);
      if (outcome === "failed") {
        this.errorMessage = ACK_ERROR_COPY;
        return false;
      }
      return true;
    } catch {
      this.errorMessage = ACK_ERROR_COPY;
      return false;
    }
  }

  private async runGuarded(
    work: () => Promise<void>,
    fallbackError: string,
  ): Promise<void> {
    const controller = this.getController();
    if (
      this.busy ||
      controller.completionMutationPending ||
      controller.isTurnInFlight ||
      controller.manager.oocGenerating
    ) {
      return;
    }
    this.busy = true;
    this.errorMessage = null;
    try {
      await work();
    } catch {
      this.errorMessage = fallbackError;
    } finally {
      this.busy = false;
    }
  }

  continueExploring(eventId: string): Promise<void> {
    return this.runGuarded(async () => {
      if (!(await this.acknowledgeSafely(eventId))) return;
      this.markDismissed(eventId);
      this.restoreStoryFocus();
    }, LEAVE_ERROR_COPY);
  }

  launchRelated(
    eventId: string,
    candidate: AdventureContinuationCandidate,
  ): Promise<void> {
    return this.runGuarded(async () => {
      if (this.getController().manager.readOnly) {
        this.errorMessage = READ_ONLY_LAUNCH_COPY;
        return;
      }
      await this.getController().launchContinuation(candidate);
      if (!(await this.acknowledgeSafely(eventId))) return;
      this.markDismissed(eventId);
      this.restoreStoryFocus();
    }, LAUNCH_ERROR_COPY);
  }

  startFreshAdventure(eventId: string): Promise<void> {
    return this.runGuarded(async () => {
      if (!(await this.acknowledgeSafely(eventId))) return;
      await this.getController().closeSession();
      this.getController().openStartForm();
    }, LEAVE_ERROR_COPY);
  }

  returnToLibrary(eventId: string): Promise<void> {
    return this.runGuarded(async () => {
      if (!(await this.acknowledgeSafely(eventId))) return;
      await this.getController().closeSession();
    }, LEAVE_ERROR_COPY);
  }
}
