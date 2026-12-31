<script lang="ts">
  import { onDestroy } from "svelte";
  import {
    oneShotToOutput,
    renderGmSheet,
    type OneShotRegenTarget,
  } from "generator-engine/public-one-shot";
  import {
    plannedMinutes,
    validateOneShot,
  } from "generator-engine/one-shot-validate";
  import type { OneShotRunMeta } from "generator-engine/campaign-generator-types";
  import type { OneShotAdventure } from "generator-engine/one-shot-types";
  import { onlineStatus } from "#lib/stores/online.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
  import GeneratorAiNotice, {
    hasAiNotice,
  } from "#lib/components/seo/GeneratorAiNotice.svelte";
  import OneShotBriefingEditor from "./OneShotBriefingEditor.svelte";
  import OneShotRefineSection from "./OneShotRefineSection.svelte";
  import OneShotSectionsEditor from "./OneShotSectionsEditor.svelte";
  import {
    canUseOneShotAI,
    OneShotRefineRunner,
    oneShotRefineService,
    type OneShotRefineService,
  } from "#lib/services/generators/one-shot-refine.js";

  let {
    adventure,
    meta = undefined,
    labels = [],
    saving = false,
    refining = $bindable(false),
    useAI = false,
    requestVaultId = null,
    spoilerShield = false,
    spoilerRevealed = $bindable(false),
    refineService = oneShotRefineService,
    onUpdateAdventure,
  }: {
    adventure: OneShotAdventure;
    meta?: OneShotRunMeta;
    labels?: string[];
    saving?: boolean;
    refining?: boolean;
    useAI?: boolean;
    requestVaultId?: string | null;
    spoilerShield?: boolean;
    spoilerRevealed?: boolean;
    refineService?: Pick<OneShotRefineService, "refinePart">;
    onUpdateAdventure: (next: OneShotAdventure) => void;
  } = $props();

  const hideSpoilers = $derived(spoilerShield && !spoilerRevealed);
  const canUseAI = $derived(
    canUseOneShotAI(
      useAI && !discoveryPolicyStore.aiDisabled,
      onlineStatus.current,
    ),
  );

  let noticeDismissed = $state(false);
  let busyId = $state<string | null>(null);
  let warnings = $state<string[]>([]);
  let notice = $state<string | null>(null);
  let activeRunToken = 0;
  const runner = new OneShotRefineRunner();

  function setBusy(id: string | null): void {
    busyId = id;
    refining = id !== null;
  }

  $effect(() => {
    if (saving) {
      runner.cancel();
      activeRunToken += 1;
      if (busyId !== null || refining) {
        setBusy(null);
      }
    }
  });

  onDestroy(() => {
    runner.dispose();
  });

  const noticeData = $derived.by<GeneratorOutput>(() => ({
    ...oneShotToOutput(adventure),
    type: "note",
    kind: "one-shot",
    labels,
    aiFallback: meta?.aiFallback,
    aiReviewSkipped: meta?.aiReviewSkipped,
    aiPartialFallback: meta?.aiPartialFallback,
  }));

  const validationIssues = $derived(validateOneShot(adventure));
  const sceneMinutes = $derived(plannedMinutes(adventure));
  const bufferMinutes = $derived(adventure.timeBudget.bufferMinutes);
  const showAiNotice = $derived(!noticeDismissed && hasAiNotice(noticeData));

  function applyRefineOutcome(
    outcome: Awaited<ReturnType<OneShotRefineRunner["run"]>>,
    target: OneShotRegenTarget,
    startedFrom: OneShotAdventure,
    instruction: string,
  ): void {
    if (outcome.status === "stale") return;
    if (outcome.status === "error") {
      notice = outcome.message;
      return;
    }
    warnings = outcome.result.warnings;
    if (outcome.result.adventure === startedFrom || saving) return;
    onUpdateAdventure(outcome.result.adventure);
    const part = target.kind === "scene" ? "the scene" : "the NPC";
    notice = `${instruction ? "Revised" : "Rewrote"} ${part}. Everything else is unchanged.`;
  }

  async function refinePart(
    target: OneShotRegenTarget,
    instruction = "",
  ): Promise<void> {
    if (busyId || saving) return;
    const token = ++activeRunToken;
    setBusy(target.id);
    warnings = [];
    notice = null;
    const startedFrom = adventure;
    try {
      const outcome = await runner.run(
        refineService,
        $state.snapshot(startedFrom),
        target,
        { useAI: canUseAI, instruction, requestVaultId },
        () => adventure === startedFrom,
      );
      if (token !== activeRunToken || saving) return;
      applyRefineOutcome(outcome, target, startedFrom, instruction);
    } finally {
      if (token === activeRunToken) setBusy(null);
    }
  }

  async function copyGmSheet(): Promise<void> {
    try {
      await navigator.clipboard.writeText(renderGmSheet(adventure));
      notice = "GM cheat sheet copied.";
    } catch {
      notice = "Couldn't copy. Select the GM sheet text and copy it by hand.";
    }
  }
</script>

<!-- Map theme tokens used inside reused SEO subcomponents onto modal chrome tokens for dark/light contrast. -->
<div
  class="flex flex-col gap-4"
  style="--color-theme-bg: var(--color-chrome-bg); --color-theme-surface: var(--color-chrome-surface); --color-theme-border: var(--color-chrome-border); --color-theme-text: var(--color-chrome-text); --color-theme-muted: var(--color-chrome-muted); --color-theme-primary: var(--color-chrome-accent); --color-theme-accent: var(--color-chrome-accent); --color-theme-on-primary: var(--color-chrome-on-accent);"
  data-testid="one-shot-review-panel"
>
  {#if showAiNotice}
    <GeneratorAiNotice
      data={noticeData}
      isBusy={busyId !== null || saving}
      onDismiss={() => (noticeDismissed = true)}
    />
  {/if}

  <p class="text-xs text-chrome-muted" data-testid="one-shot-meta-line">
    {adventure.genre} · {adventure.system} · {adventure.durationMinutes} min · {adventure.partySize}
    players{adventure.partyLevel ? ` · ${adventure.partyLevel}` : ""}
  </p>

  {#if hideSpoilers}
    <div
      class="flex flex-col gap-2 rounded border border-chrome-border bg-chrome-bg/30 p-3"
    >
      <p class="text-sm font-semibold text-chrome-text">{adventure.title}</p>
      <p class="text-xs leading-relaxed text-chrome-text">
        {adventure.briefing.premise}
      </p>
    </div>
    <div
      class="flex flex-col gap-2 rounded border border-chrome-border bg-chrome-bg/30 px-3 py-3"
      data-testid="spoiler-shield"
    >
      <p class="text-xs text-chrome-text">
        The rest of this adventure is hidden so you can play it without knowing
        what's coming. You can still save it.
      </p>
      <button
        type="button"
        onclick={() => (spoilerRevealed = true)}
        class="self-start rounded-lg border border-chrome-muted bg-chrome-bg px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-chrome-text transition-colors hover:border-chrome-accent"
        data-testid="spoiler-reveal"
      >
        Reveal the full adventure
      </button>
    </div>
  {:else}
    <OneShotBriefingEditor {adventure} {saving} {onUpdateAdventure} />

    <div
      class="flex flex-wrap items-center justify-between gap-2 rounded border border-chrome-border bg-chrome-bg/30 px-3 py-2 text-xs text-chrome-text"
      data-testid="one-shot-budget-bar"
    >
      <span>
        Time budget: <strong>{sceneMinutes} min</strong> scenes +
        <strong>{bufferMinutes} min</strong> buffer =
        <strong>{sceneMinutes + bufferMinutes}</strong> / {adventure.durationMinutes}
        min
      </span>
    </div>

    {#if validationIssues.length > 0}
      <div
        class="rounded border border-theme-warning/50 bg-theme-warning/10 px-3 py-2 text-xs text-chrome-text"
        role="status"
        data-testid="one-shot-validation-warnings"
      >
        <p class="font-bold">Playability notes</p>
        <ul class="mt-1 list-disc pl-4">
          {#each validationIssues as issue, idx (`${idx}-${issue.message}`)}
            <li>{issue.message}</li>
          {/each}
        </ul>
      </div>
    {/if}

    <OneShotSectionsEditor {adventure} {saving} {onUpdateAdventure} />

    <OneShotRefineSection
      {adventure}
      busyId={saving ? "__saving__" : busyId}
      {canUseAI}
      {notice}
      {warnings}
      onRun={refinePart}
      onCopyGmSheet={copyGmSheet}
    />
  {/if}
</div>
