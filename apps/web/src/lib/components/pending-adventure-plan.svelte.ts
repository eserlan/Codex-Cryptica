import type {
  EntityMatchCandidate,
  ExistingEntitySummary,
} from "@codex/adventure-engine/materialiser";
import type { OneShotMaterialisePlanResult } from "#lib/services/generators/one-shot-materialise-types.js";
import type { PendingAdventureEnvelope } from "#lib/services/seo/pending-adventure-handoff.js";
import type {
  buildPendingAdventurePlan,
  PendingAdventureMaterialiseChoices,
} from "#lib/services/seo/pending-adventure-materialise.js";
import {
  PENDING_ADVENTURE_PLAN_DEBOUNCE_MS,
  PENDING_ADVENTURE_PLAN_SYNC_THRESHOLD,
} from "./pending-adventure-import-helpers.js";

function identityTag(decision: { entityType: string; title: string }): string {
  return `${decision.entityType}:${decision.title.trim().toLowerCase()}`;
}

export class PendingAdventurePlanController {
  planResult = $state<OneShotMaterialisePlanResult | undefined>(undefined);
  planStatus = $state<"loading" | "ready" | "error">("loading");
  planError = $state<string | null>(null);
  cachedCandidates = $state(new Map<string, readonly EntityMatchCandidate[]>());

  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private requestId = 0;
  private readonly confirmedIdentities = new Map<string, string>();

  clearPendingTimer(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
  }

  invalidatePending(): void {
    this.clearPendingTimer();
    this.requestId += 1;
  }

  resetForVaultSwitch(): void {
    this.invalidatePending();
    this.planStatus = "loading";
    this.planResult = undefined;
    this.planError = null;
    this.confirmedIdentities.clear();
    this.cachedCandidates = new Map();
  }

  recordConfirmedReuse(sourceId: string, entityId: string | null): void {
    if (!entityId) {
      this.confirmedIdentities.delete(sourceId);
      return;
    }
    const decision = this.planResult?.ok
      ? this.planResult.plan.matchDecisions.find((d) => d.sourceId === sourceId)
      : undefined;
    if (decision) {
      this.confirmedIdentities.set(sourceId, identityTag(decision));
    }
  }

  hasPendingDebounce(): boolean {
    return this.debounceTimer !== undefined;
  }

  private keepValidReuseIds(
    reuse: Readonly<Record<string, string>> | undefined,
    summaries: readonly ExistingEntitySummary[],
  ): Record<string, string> {
    if (!reuse) return {};
    const present = new Set(summaries.map((item) => item.id));
    return Object.fromEntries(
      Object.entries(reuse).filter(([, id]) => id && present.has(id)),
    );
  }

  private collectInvalidReuseTargets(
    result: Extract<OneShotMaterialisePlanResult, { ok: false }>,
  ): Set<string> {
    const stale = new Set<string>();
    for (const issue of result.errors) {
      if (issue.code === "INVALID_REUSE_TARGET" && issue.entityId) {
        stale.add(issue.entityId);
      }
    }
    return stale;
  }

  private collectIdentityMismatches(
    reuse: Readonly<Record<string, string>>,
    result: Extract<OneShotMaterialisePlanResult, { ok: true }>,
  ): Set<string> {
    const stale = new Set<string>();
    const currentTags = new Map(
      result.plan.matchDecisions.map((d) => [d.sourceId, identityTag(d)]),
    );
    for (const sourceId of Object.keys(reuse)) {
      const expected = this.confirmedIdentities.get(sourceId);
      const actual = currentTags.get(sourceId);
      if (expected && actual && expected !== actual) {
        stale.add(sourceId);
      }
    }
    return stale;
  }

  private dropStaleReuseEntries(
    reuse: Readonly<Record<string, string>>,
    result: OneShotMaterialisePlanResult,
  ): Record<string, string> | null {
    const stale = result.ok
      ? this.collectIdentityMismatches(reuse, result)
      : this.collectInvalidReuseTargets(result);
    if (stale.size === 0) return null;
    const filtered = Object.entries(reuse).filter(([sid]) => !stale.has(sid));
    return filtered.length === Object.keys(reuse).length
      ? null
      : Object.fromEntries(filtered);
  }

  private syncCandidateCache(result: OneShotMaterialisePlanResult): void {
    if (!result.ok) return;
    const updated = new Map<string, readonly EntityMatchCandidate[]>();
    for (const decision of result.plan.matchDecisions) {
      if (decision.status === "reuse-confirmed") {
        updated.set(
          decision.sourceId,
          this.cachedCandidates.get(decision.sourceId) ?? decision.candidates,
        );
      } else if (
        decision.status === "ambiguous-title" ||
        decision.status === "ambiguous-duplicate"
      ) {
        updated.set(decision.sourceId, decision.candidates);
      }
    }
    this.cachedCandidates = updated;
  }

  private notifyChangedReuse(
    finalReuse: Readonly<Record<string, string>>,
    originalReuse: Readonly<Record<string, string>> | undefined,
    onPruneReuse: (nextReuse: Record<string, string>) => void,
  ): void {
    const prev = originalReuse ?? {};
    const nextEntries = Object.entries(finalReuse);
    const same =
      nextEntries.length === Object.keys(prev).length &&
      nextEntries.every(([key, value]) => prev[key] === value);
    if (!same) {
      onPruneReuse({ ...finalReuse });
    }
  }

  private async resolveCleanedPlan(
    requestId: number,
    envelope: PendingAdventureEnvelope,
    summaries: readonly ExistingEntitySummary[],
    choices: PendingAdventureMaterialiseChoices,
    buildPlan: typeof buildPendingAdventurePlan,
  ): Promise<
    | {
        result: OneShotMaterialisePlanResult;
        activeReuse: Record<string, string>;
      }
    | undefined
  > {
    let activeReuse = this.keepValidReuseIds(choices.confirmedReuse, summaries);
    for (;;) {
      const result = await buildPlan(envelope, {
        existingEntities: summaries,
        choices: { ...choices, confirmedReuse: activeReuse },
      });
      if (requestId !== this.requestId) return undefined;
      const cleaned = this.dropStaleReuseEntries(activeReuse, result);
      if (!cleaned) {
        return { result, activeReuse };
      }
      activeReuse = cleaned;
    }
  }

  async executePlan(
    requestId: number,
    envelope: PendingAdventureEnvelope,
    summaries: readonly ExistingEntitySummary[],
    choices: PendingAdventureMaterialiseChoices,
    buildPlan: typeof buildPendingAdventurePlan,
    onPruneReuse: (nextReuse: Record<string, string>) => void,
  ): Promise<OneShotMaterialisePlanResult | undefined> {
    try {
      const resolved = await this.resolveCleanedPlan(
        requestId,
        envelope,
        summaries,
        choices,
        buildPlan,
      );
      if (!resolved) return undefined;

      const { result, activeReuse } = resolved;
      const validIds = result.ok
        ? new Set(result.plan.matchDecisions.map((d) => d.sourceId))
        : null;
      const finalReuse = validIds
        ? Object.fromEntries(
            Object.entries(activeReuse).filter(([sid]) => validIds.has(sid)),
          )
        : activeReuse;

      this.notifyChangedReuse(finalReuse, choices.confirmedReuse, onPruneReuse);
      this.syncCandidateCache(result);
      this.planResult = result;
      this.planStatus = "ready";
      this.planError = null;
      return result;
    } catch (err) {
      if (requestId !== this.requestId) return undefined;
      this.planResult = undefined;
      this.planStatus = "error";
      this.planError =
        err instanceof Error
          ? err.message
          : "Could not prepare the vault import preview.";
      return undefined;
    }
  }

  private launchPlan(
    envelope: PendingAdventureEnvelope,
    summaries: readonly ExistingEntitySummary[],
    choices: PendingAdventureMaterialiseChoices,
    buildPlan: typeof buildPendingAdventurePlan,
    onPruneReuse: (nextReuse: Record<string, string>) => void,
  ): Promise<OneShotMaterialisePlanResult | undefined> {
    const id = ++this.requestId;
    this.planStatus = "loading";
    this.planError = null;
    return this.executePlan(
      id,
      envelope,
      summaries,
      choices,
      buildPlan,
      onPruneReuse,
    );
  }

  schedulePlan(
    envelope: PendingAdventureEnvelope,
    summaries: readonly ExistingEntitySummary[],
    choices: PendingAdventureMaterialiseChoices,
    buildPlan: typeof buildPendingAdventurePlan,
    onPruneReuse: (nextReuse: Record<string, string>) => void,
    immediateOverride = false,
  ): void {
    this.clearPendingTimer();
    const shouldDebounce =
      !immediateOverride &&
      summaries.length > PENDING_ADVENTURE_PLAN_SYNC_THRESHOLD &&
      this.requestId > 0;

    if (!shouldDebounce) {
      void this.launchPlan(
        envelope,
        summaries,
        choices,
        buildPlan,
        onPruneReuse,
      );
      return;
    }

    this.requestId += 1;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      void this.launchPlan(
        envelope,
        summaries,
        choices,
        buildPlan,
        onPruneReuse,
      );
    }, PENDING_ADVENTURE_PLAN_DEBOUNCE_MS);
  }

  async flushPlan(
    envelope: PendingAdventureEnvelope,
    summaries: readonly ExistingEntitySummary[],
    choices: PendingAdventureMaterialiseChoices,
    buildPlan: typeof buildPendingAdventurePlan,
    onPruneReuse: (nextReuse: Record<string, string>) => void,
  ): Promise<OneShotMaterialisePlanResult | undefined> {
    this.clearPendingTimer();
    return this.launchPlan(
      envelope,
      summaries,
      choices,
      buildPlan,
      onPruneReuse,
    );
  }
}
