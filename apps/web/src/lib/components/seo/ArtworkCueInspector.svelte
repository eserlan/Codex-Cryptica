<script lang="ts">
  import { onDestroy } from "svelte";
  import {
    CUE_GROUP_KEYS,
    formatDiagnosticForCopy,
    formatIdentityHints,
    type ArtworkCueDiagnostic,
    type ArtworkMatchOutcome,
    type ArtworkPostStatus,
    type ArtworkSubjectDiagnostic,
  } from "./generator-artwork-diagnostics";

  let { snapshot }: { snapshot: ArtworkCueDiagnostic } = $props();

  type CopyState = "idle" | "copied" | "failed";
  let copyState = $state<CopyState>("idle");
  let resetTimer: ReturnType<typeof setTimeout> | null = null;
  let mounted = true;

  onDestroy(() => {
    mounted = false;
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
  });

  $effect(() => {
    void snapshot;
    copyState = "idle";
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
  });

  const copyButtonMeta = $derived.by(() => {
    if (copyState === "copied") {
      return {
        label: "Copied",
        icon: "icon-[lucide--check]",
        ariaLabel: "Diagnostic copied",
      };
    }
    if (copyState === "failed") {
      return {
        label: "Copy failed",
        icon: "icon-[lucide--alert-triangle]",
        ariaLabel: "Failed to copy diagnostic",
      };
    }
    return {
      label: "Copy",
      icon: "icon-[lucide--copy]",
      ariaLabel: "Copy diagnostic",
    };
  });

  async function handleCopy() {
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    try {
      if (
        typeof navigator === "undefined" ||
        typeof navigator.clipboard?.writeText !== "function"
      ) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(formatDiagnosticForCopy(snapshot));
      if (!mounted) return;
      copyState = "copied";
    } catch {
      if (!mounted) return;
      copyState = "failed";
    }
    resetTimer = setTimeout(() => {
      copyState = "idle";
      resetTimer = null;
    }, 2000);
  }

  const statusMeta: Record<
    ArtworkPostStatus,
    { label: string; icon: string; badgeClass: string }
  > = {
    sent: {
      label: "POST sent",
      icon: "icon-[lucide--check-circle]",
      badgeClass: "border-theme-primary/60 bg-theme-primary/15 text-theme-text",
    },
    skipped: {
      label: "POST skipped",
      icon: "icon-[lucide--alert-triangle]",
      badgeClass: "border-theme-border bg-theme-bg text-theme-text",
    },
    failed: {
      label: "POST failed",
      icon: "icon-[lucide--x-circle]",
      badgeClass: "border-theme-border bg-theme-bg text-theme-text",
    },
    pending: {
      label: "pending",
      icon: "icon-[lucide--alert-triangle]",
      badgeClass: "border-theme-border/70 bg-theme-bg text-theme-text",
    },
  };

  const meta = $derived(statusMeta[snapshot.postStatus]);
  const outcomeSummary = $derived.by(() => {
    const outcomes = snapshot.subjects
      .map((subject) => subject.outcome)
      .filter((value): value is ArtworkMatchOutcome => value !== undefined);
    if (!outcomes.length) return null;
    const counts = new Map<ArtworkMatchOutcome, number>();
    for (const outcome of outcomes) {
      counts.set(outcome, (counts.get(outcome) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([outcome, count]) =>
        outcomes.length > 1 ? `${count} ${outcome}` : outcome,
      )
      .join(", ");
  });
  const cueGroupEntries = $derived.by(() => {
    const groups = snapshot.raw.visualCueGroups;
    if (!groups) return [];
    return CUE_GROUP_KEYS.map((key) => ({
      key,
      values: groups[key] ?? [],
    })).filter((entry) => entry.values.length > 0);
  });
  const postStats = $derived([
    { label: "status", value: snapshot.postStatus },
    ...(snapshot.httpStatus !== undefined
      ? [{ label: "HTTP", value: String(snapshot.httpStatus) }]
      : []),
    ...(snapshot.attempts !== undefined
      ? [{ label: "attempts", value: String(snapshot.attempts) }]
      : []),
    { label: "genre", value: snapshot.genre ?? "none" },
  ]);
  const subjectCards = $derived(
    snapshot.subjects.map((subject, idx) => ({
      idx,
      type: subject.type,
      outcome: subject.outcome ?? "not evaluated",
      matchedAssetId: subject.matchedAssetId ?? "null",
      surviving: survivingRows(subject),
      matcher: matcherRows(subject),
    })),
  );
  const multiSubjectRows = $derived(
    snapshot.subjects.length > 1 ? snapshot.subjects : [],
  );

  function survivingRows(
    subject: ArtworkSubjectDiagnostic,
  ): Array<[string, readonly string[]]> {
    return [
      ["cues", subject.survivingCues],
      ["demographicCues", subject.survivingDemographicCues],
      ["featureCues", subject.survivingFeatureCues],
      ["settingCues", subject.survivingSettingCues],
      ["moodCues", subject.survivingMoodCues],
      ["timeCues", subject.survivingTimeCues],
    ];
  }

  function matcherRows(
    subject: ArtworkSubjectDiagnostic,
  ): Array<[string, readonly string[] | undefined]> {
    return [
      ["requestedCues", subject.requestedCues],
      ["demographicCues", subject.demographicCues],
      ["featureCues", subject.featureCues],
      ["settingCues", subject.settingCues],
      ["moodCues", subject.moodCues],
      ["timeCues", subject.timeCues],
      ["identityHints", formatIdentityHints(subject.identityHints)],
    ];
  }
</script>

{#snippet cueRow(label: string, items: readonly string[] | undefined)}
  <div class="flex flex-wrap items-baseline gap-1.5 min-w-0">
    <span class="font-mono text-xs font-semibold text-theme-text shrink-0">
      {label}:
    </span>
    <div class="flex flex-wrap gap-1 min-w-0">
      {#each items ?? [] as item, idx (`${label}-${idx}-${item}`)}
        <span
          class="inline-block max-w-full break-words rounded border border-theme-border/70 bg-theme-bg px-1.5 py-0.5 font-mono text-xs text-theme-text"
        >
          {item}
        </span>
      {/each}
      {#if !items?.length}
        <span class="font-mono text-xs text-theme-text">None</span>
      {/if}
    </div>
  </div>
{/snippet}

<details
  class="group mt-4 rounded-xl border border-theme-border/70 bg-theme-surface/40 text-theme-text shadow-sm"
  data-testid="artwork-cue-inspector"
>
  <summary
    class="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs select-none"
  >
    <span class="flex items-center gap-2 font-semibold text-theme-text min-w-0">
      <span
        class="icon-[lucide--bug] h-4 w-4 shrink-0 text-theme-text"
        aria-hidden="true"
      ></span>
      <span class="truncate">Artwork Cue &amp; Signal Inspector</span>
    </span>
    <span class="flex flex-wrap items-center gap-1.5 min-w-0">
      <span
        class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-xs font-semibold {meta.badgeClass}"
        data-testid="inspector-status-pill"
      >
        <span class="{meta.icon} h-3.5 w-3.5 shrink-0" aria-hidden="true"
        ></span>
        {meta.label}
      </span>
      {#if outcomeSummary}
        <span
          class="rounded-full border border-theme-border/60 bg-theme-bg px-2 py-0.5 font-mono text-xs text-theme-text"
        >
          {outcomeSummary}
        </span>
      {/if}
      <span
        class="max-w-full break-words font-mono text-xs text-theme-text"
        data-testid="inspector-summary-reason"
      >
        {snapshot.postReason}
      </span>
      <span
        class="icon-[lucide--chevron-down] h-4 w-4 shrink-0 text-theme-text transition-transform group-open:rotate-180"
        aria-hidden="true"
      ></span>
    </span>
  </summary>

  <div class="space-y-3 border-t border-theme-border/60 px-3.5 py-3 text-xs">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-theme-text">
        Local in-memory debug view only — never persisted or sent.
      </p>
      <button
        type="button"
        data-testid="copy-cue-diagnostic"
        onclick={() => void handleCopy()}
        aria-label={copyButtonMeta.ariaLabel}
        class="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-theme-border bg-theme-surface px-3 py-1.5 font-mono text-xs font-semibold text-theme-text transition-colors hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      >
        <span class="{copyButtonMeta.icon} h-4 w-4 shrink-0" aria-hidden="true"
        ></span>
        <span>{copyButtonMeta.label}</span>
      </button>
    </div>

    <section
      class="space-y-1.5 rounded-lg border border-theme-border/50 bg-theme-bg/60 p-2.5 overflow-x-auto"
    >
      <h3
        class="font-mono text-xs font-bold uppercase tracking-wider text-theme-text"
      >
        1. Raw LLM Cues
      </h3>
      {@render cueRow("visualCues", snapshot.raw.visualCues)}
      <div class="space-y-1">
        <span class="block font-mono text-xs font-semibold text-theme-text">
          visualCueGroups:
          {#if !cueGroupEntries.length}
            <span class="font-normal text-theme-text">None</span>
          {/if}
        </span>
        {#each cueGroupEntries as group (group.key)}
          <div class="pl-2 border-l border-theme-border/50">
            {@render cueRow(group.key, group.values)}
          </div>
        {/each}
      </div>
      <div class="font-mono text-xs break-words">
        <span class="font-semibold text-theme-text">coverLocation:</span>
        <span class="text-theme-text">
          {snapshot.raw.coverLocation ?? "None"}
        </span>
      </div>
    </section>

    <section
      class="space-y-2 rounded-lg border border-theme-border/50 bg-theme-bg/60 p-2.5 overflow-x-auto"
    >
      <h3
        class="font-mono text-xs font-bold uppercase tracking-wider text-theme-text"
      >
        2. Surviving Projected Cues
      </h3>
      {#if !subjectCards.length}
        <p class="font-mono text-xs text-theme-text">No projected subjects.</p>
      {/if}
      {#each subjectCards as card (`surviving-${card.idx}-${card.type}`)}
        <div
          class="space-y-1 rounded border border-theme-border/40 bg-theme-surface/30 p-2"
        >
          <div class="font-mono text-xs font-semibold text-theme-text">
            Subject #{card.idx + 1} ({card.type})
          </div>
          {#each card.surviving as [label, items] (label)}
            {@render cueRow(label, items)}
          {/each}
        </div>
      {/each}
    </section>

    <section
      class="space-y-2 rounded-lg border border-theme-border/50 bg-theme-bg/60 p-2.5 overflow-x-auto"
    >
      <h3
        class="font-mono text-xs font-bold uppercase tracking-wider text-theme-text"
      >
        3. Matcher Decision
      </h3>
      {#if !subjectCards.length}
        <p class="font-mono text-xs text-theme-text">
          Matcher did not run ({snapshot.postReason}).
        </p>
      {/if}
      {#each subjectCards as card (`matcher-${card.idx}-${card.type}`)}
        <div
          class="space-y-1 rounded border border-theme-border/40 bg-theme-surface/30 p-2"
        >
          <div class="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span class="font-semibold text-theme-text">
              Subject #{card.idx + 1} ({card.type})
            </span>
            <span>
              outcome: <strong>{card.outcome}</strong>
            </span>
            <span class="break-words">
              matchedAssetId: <strong>{card.matchedAssetId}</strong>
            </span>
          </div>
          {#each card.matcher as [label, items] (label)}
            {@render cueRow(label, items)}
          {/each}
        </div>
      {/each}
    </section>

    <section
      class="space-y-1.5 rounded-lg border border-theme-border/50 bg-theme-bg/60 p-2.5 overflow-x-auto"
    >
      <h3
        class="font-mono text-xs font-bold uppercase tracking-wider text-theme-text"
      >
        4. POST /api/artwork-gaps
      </h3>
      <div class="flex flex-wrap items-center gap-2 font-mono text-xs">
        {#each postStats as stat (stat.label)}
          <span>
            {stat.label}: <strong>{stat.value}</strong>
          </span>
        {/each}
      </div>
      <p class="font-mono text-xs break-words text-theme-text">
        reason: {snapshot.postReason}
      </p>
      <ul class="space-y-0.5 pl-3 list-disc font-mono text-xs text-theme-text">
        {#each multiSubjectRows as subject, idx (`post-${idx}-${subject.type}`)}
          <li class="break-words">
            #{idx + 1} ({subject.type}): {subject.postStatus} — {subject.postReason}
          </li>
        {/each}
      </ul>
    </section>
  </div>
</details>
