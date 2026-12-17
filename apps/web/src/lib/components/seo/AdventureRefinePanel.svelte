<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import {
    expandAdventureHorizonTarget,
    renderAdventureGmSheet,
    type AdventureExpandTarget,
  } from "generator-engine/adventure";
  import { onlineStatus } from "#lib/stores/online.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import {
    clipboardService as defaultClipboardService,
    type ClipboardService,
  } from "#lib/services/ClipboardService.js";
  import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
  import type { AdventureHorizonRowItem } from "./AdventureHorizonRow.svelte";
  import AdventureRefineActs from "./AdventureRefineActs.svelte";
  import RefineNotice from "./RefineNotice.svelte";

  type GeneratorEngine =
    (typeof import("#lib/services/seo/generator-engine.js"))["generatorEngine"];

  interface PendingFocusRequest {
    fromScenario: unknown;
    clickedIndex: number;
    preferredMode: "primary" | "local";
    triggerKind: "row" | "act";
  }

  let {
    output,
    useAI = false,
    onReplace,
    loadEngine = async () =>
      (await import("#lib/services/seo/generator-engine.js")).generatorEngine,
    clipboardService = defaultClipboardService,
  }: {
    output: GeneratorOutput;
    useAI?: boolean;
    onReplace: (output: GeneratorOutput) => void;
    loadEngine?: () => Promise<GeneratorEngine>;
    clipboardService?: Pick<ClipboardService, "copyContent">;
  } = $props();

  const scenario = $derived(output.adventureScenario);
  const canUseAI = $derived(
    useAI &&
      onlineStatus.current &&
      (typeof navigator === "undefined" || navigator.onLine) &&
      !discoveryPolicyStore.aiDisabled,
  );
  const horizonNodes = $derived(
    scenario
      ? scenario.graph.nodes.filter(
          (n) => n.detailState === "horizon" && n.kind !== "outcome",
        )
      : [],
  );
  const horizonClimaxes = $derived(
    scenario
      ? scenario.climaxSetPieces.filter((c) => c.detailState === "horizon")
      : [],
  );
  const acts = $derived.by(() => {
    const grouped = new Map<2 | 3 | 4, AdventureHorizonRowItem[]>();
    const addItem = (act: 2 | 3 | 4, item: AdventureHorizonRowItem) => {
      const list = grouped.get(act) ?? [];
      list.push(item);
      grouped.set(act, list);
    };
    for (const node of horizonNodes) {
      if (node.act === 2 || node.act === 3 || node.act === 4) {
        addItem(node.act, {
          id: node.id,
          title: node.title,
          act: node.act,
          kindLabel: node.kind,
          target: { kind: "node", nodeId: node.id },
          horizon: node.horizon,
        });
      }
    }
    for (const climax of horizonClimaxes) {
      const actNum: 2 | 3 | 4 =
        climax.act === 2 || climax.act === 3 || climax.act === 4
          ? climax.act
          : 3;
      addItem(actNum, {
        id: climax.id,
        title: climax.title,
        act: actNum,
        kindLabel: "climax",
        target: { kind: "climax", climaxId: climax.id },
        horizon: climax.horizon,
      });
    }
    return [...grouped.entries()].sort((a, b) => a[0] - b[0]);
  });
  const horizonItems = $derived(acts.flatMap(([, items]) => items));
  const nextHorizonAct = $derived(acts[0]?.[0] ?? null);

  let partyChoices = $state("");
  let busyId = $state<string | null>(null);
  let warnings = $state<string[]>([]);
  let notice = $state<string | null>(null);
  let pendingFocus = $state.raw<PendingFocusRequest | null>(null);
  let panelEl = $state<HTMLElement | null>(null);
  let actPrimaryBtnEl = $state<HTMLButtonElement | null>(null);
  let actLocalBtnEl = $state<HTMLButtonElement | null>(null);
  let allDetailedEl = $state<HTMLDivElement | null>(null);
  let requestToken = 0;
  let requestController: AbortController | null = null;
  let observedScenario: unknown = undefined;

  function abortAndReset() {
    requestController?.abort();
    requestController = null;
    requestToken += 1;
    busyId = null;
    pendingFocus = null;
    warnings = [];
    notice = null;
  }

  $effect(() => {
    const currentScenario = scenario;
    if (observedScenario === undefined) {
      observedScenario = currentScenario;
      return;
    }
    if (currentScenario === observedScenario) return;
    observedScenario = currentScenario;
    abortAndReset();
  });

  function resolveFirstRowButton(
    itemId: string,
    mode: "primary" | "local",
  ): HTMLButtonElement | null {
    if (!panelEl) return null;
    const escapedId = itemId.replace(/["\\]/g, "\\$&");
    return (
      panelEl.querySelector<HTMLButtonElement>(
        `button[data-horizon-item-id="${escapedId}"][data-horizon-mode="${mode}"]`,
      ) ??
      panelEl.querySelector<HTMLButtonElement>(
        `button[data-horizon-item-id="${escapedId}"]`,
      )
    );
  }

  $effect(() => {
    const req = pendingFocus;
    const currentScenario = scenario;
    const remaining = horizonItems;
    const busy = busyId;
    if (!req || busy !== null || currentScenario === req.fromScenario) return;
    pendingFocus = null;
    void tick().then(() => {
      if (!panelEl || !panelEl.isConnected) return;
      if (remaining.length === 0) {
        allDetailedEl?.focus();
        return;
      }
      if (req.triggerKind === "act") {
        const actBtn =
          req.preferredMode === "local" && actLocalBtnEl
            ? actLocalBtnEl
            : actPrimaryBtnEl;
        if (actBtn) {
          actBtn.focus();
          return;
        }
      }
      const nextIdx = Math.min(
        Math.max(0, req.clickedIndex),
        remaining.length - 1,
      );
      const nextItem = remaining[nextIdx];
      if (nextItem) {
        resolveFirstRowButton(nextItem.id, req.preferredMode)?.focus();
      }
    });
  });

  onDestroy(() => {
    abortAndReset();
  });

  function isCurrentRequest(token: number, startedFrom: typeof scenario) {
    return token === requestToken && output.adventureScenario === startedFrom;
  }

  function settle(token: number) {
    if (token !== requestToken) return;
    busyId = null;
    requestController = null;
  }

  async function executeExpansion(
    startedFrom: NonNullable<typeof scenario>,
    target: AdventureExpandTarget,
    token: number,
    controller: AbortController,
    useAiForRun: boolean,
  ) {
    if (!useAiForRun) {
      return expandAdventureHorizonTarget(startedFrom, target, {
        useAI: false,
        partyChoices,
        signal: controller.signal,
      });
    }
    const engine = await loadEngine();
    if (!isCurrentRequest(token, startedFrom) || controller.signal.aborted) {
      return null;
    }
    return engine.expandAdventureHorizon(startedFrom, target, {
      useAI: true,
      partyChoices,
      signal: controller.signal,
    });
  }

  function buildExpansionNotice(
    startedFrom: NonNullable<typeof scenario>,
    target: AdventureExpandTarget,
    aiFallback: boolean | undefined,
  ): string {
    const targetSummary =
      target.kind === "act"
        ? `Act ${target.act}`
        : target.kind === "climax"
          ? (startedFrom.climaxSetPieces.find((c) => c.id === target.climaxId)
              ?.title ?? "climax")
          : (startedFrom.graph.nodes.find((n) => n.id === target.nodeId)
              ?.title ?? "node");
    return aiFallback
      ? `Expanded ${targetSummary} using local tables. Locked truth is unchanged.`
      : `Expanded ${targetSummary}. Locked truth and earlier acts are unchanged.`;
  }

  function applyExpansionResult(
    startedFrom: NonNullable<typeof scenario>,
    target: AdventureExpandTarget,
    result: NonNullable<Awaited<ReturnType<typeof executeExpansion>>>,
    focusSnapshot: PendingFocusRequest,
  ): void {
    warnings = result.warnings;
    if (result.document === startedFrom) return;
    busyId = null;
    requestController = null;
    pendingFocus = focusSnapshot;
    observedScenario = result.document;
    onReplace({
      ...output,
      ...result.output,
      type: output.type,
      status: output.status,
      adventureScenario: result.document,
    } as GeneratorOutput);
    notice = buildExpansionNotice(startedFrom, target, result.aiFallback);
  }

  async function runExpansion(
    target: AdventureExpandTarget,
    preferAI = canUseAI,
  ) {
    if (!scenario || busyId) return;
    const itemId =
      target.kind === "act"
        ? `act-${target.act}`
        : target.kind === "climax"
          ? target.climaxId
          : target.nodeId;
    const clickedIndex =
      target.kind === "act"
        ? 0
        : Math.max(
            0,
            horizonItems.findIndex((item) => item.id === itemId),
          );
    const useAiForRun = preferAI && canUseAI;
    const focusSnapshot: PendingFocusRequest = {
      fromScenario: scenario,
      clickedIndex,
      preferredMode: useAiForRun ? "primary" : "local",
      triggerKind: target.kind === "act" ? "act" : "row",
    };

    busyId = itemId;
    warnings = [];
    notice = null;
    const startedFrom = scenario;
    const token = ++requestToken;
    const controller = new AbortController();
    requestController = controller;
    try {
      const result = await executeExpansion(
        startedFrom,
        target,
        token,
        controller,
        useAiForRun,
      );
      if (!result || !isCurrentRequest(token, startedFrom)) return;
      applyExpansionResult(startedFrom, target, result, focusSnapshot);
    } catch {
      if (isCurrentRequest(token, startedFrom)) {
        notice = "That didn't work. Nothing was changed.";
      }
    } finally {
      settle(token);
    }
  }

  async function copyGmSheet() {
    if (!scenario) return;
    try {
      const copied = await clipboardService.copyContent({
        markdown: renderAdventureGmSheet(scenario),
      });
      notice = copied
        ? "GM cheat sheet copied."
        : "Couldn't copy. Select the GM sheet text and copy it by hand.";
    } catch {
      notice = "Couldn't copy. Select the GM sheet text and copy it by hand.";
    }
  }

  const buttonClass =
    "flex items-center gap-1.5 px-2.5 py-1.5 bg-theme-surface border border-theme-text/75 rounded-lg text-helper font-bold text-theme-text enabled:hover:bg-theme-primary enabled:hover:text-theme-on-primary enabled:hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-all cursor-pointer disabled:cursor-not-allowed";
</script>

{#snippet actPrepControls(actNumber: 2 | 3 | 4)}
  <button
    bind:this={actPrimaryBtnEl}
    type="button"
    data-testid="horizon-prep-act-primary"
    class="flex items-center gap-1.5 px-3 py-1.5 bg-theme-primary text-theme-on-primary rounded-lg text-helper font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text transition-all cursor-pointer disabled:cursor-not-allowed"
    disabled={busyId !== null}
    onclick={() => runExpansion({ kind: "act", act: actNumber }, canUseAI)}
  >
    <span
      class={busyId === `act-${actNumber}`
        ? "icon-[lucide--refresh-cw] h-3.5 w-3.5 animate-spin"
        : "icon-[lucide--layers] h-3.5 w-3.5"}
      aria-hidden="true"
    ></span>
    Prep Next Act (Act {actNumber}){canUseAI ? " with AI" : ""}
  </button>
  {#if canUseAI}
    <button
      bind:this={actLocalBtnEl}
      type="button"
      data-testid="horizon-prep-act-local"
      class={buttonClass}
      disabled={busyId !== null}
      onclick={() => runExpansion({ kind: "act", act: actNumber }, false)}
    >
      <span class="icon-[lucide--shield-check] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Prep Act {actNumber} Locally
    </button>
  {/if}
{/snippet}

{#snippet aiDisclosureBanner()}
  <p
    class="mt-2 rounded-lg border border-theme-border/60 bg-theme-bg/60 px-3 py-2 text-helper text-theme-text leading-relaxed"
    data-testid="horizon-ai-disclosure"
  >
    {#if canUseAI}
      AI expansion sends this adventure's campaign canon (including locked
      hidden truth and GM secrets) and your party choices below off-device.
      Choose
      <strong>Expand Locally</strong> or
      <strong>Prep Act {nextHorizonAct ?? 2} Locally</strong> to stay on your device.
    {:else}
      AI expansion is disabled or offline. Horizon expansions run locally on
      your device without sending campaign canon or party choices off-device.
    {/if}
  </p>
{/snippet}

{#if scenario}
  <section
    bind:this={panelEl}
    class="mt-4 rounded-xl border border-theme-border/60 bg-theme-surface/40 p-4"
    aria-labelledby="adventure-horizon-heading"
    data-testid="adventure-refine-panel"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2
        id="adventure-horizon-heading"
        class="text-meta font-bold uppercase tracking-wider text-theme-text"
      >
        Horizon Prep
      </h2>
      <div class="flex flex-wrap items-center gap-2">
        {#if nextHorizonAct !== null}
          {@render actPrepControls(nextHorizonAct)}
        {/if}
        <button type="button" class={buttonClass} onclick={copyGmSheet}>
          <span
            class="icon-[lucide--clipboard-list] h-3.5 w-3.5"
            aria-hidden="true"
          ></span>
          Copy GM sheet
        </button>
      </div>
    </div>

    {#if horizonItems.length > 0}
      <p class="mt-1 text-helper text-theme-text leading-relaxed">
        Act I and the core mystery are locked. Expand individual Horizon
        sketches below or prep the entire next act as the party plays.
      </p>

      {#if useAI}
        {@render aiDisclosureBanner()}
      {/if}

      <div class="mt-3 flex flex-col gap-1">
        <label
          for="adventure-party-choices"
          class="text-micro font-bold uppercase tracking-wider text-theme-text"
        >
          What happened so far / Party choices (optional)
        </label>
        <textarea
          id="adventure-party-choices"
          bind:value={partyChoices}
          maxlength="1200"
          rows="2"
          disabled={busyId !== null}
          placeholder="e.g. Allied with the harbour watch; lost the cipher in the flood."
          class="w-full rounded-lg border border-theme-text/75 bg-theme-bg px-3 py-2 text-xs leading-relaxed text-theme-text placeholder:text-theme-text/85 focus:border-theme-primary focus:outline-none resize-y"
        ></textarea>
      </div>

      <AdventureRefineActs
        {acts}
        {busyId}
        {canUseAI}
        {buttonClass}
        onExpandItem={runExpansion}
      />
    {:else}
      <div
        bind:this={allDetailedEl}
        tabindex="-1"
        role="status"
        class="mt-3 flex items-center gap-2 rounded-lg border border-theme-border/50 bg-theme-bg/40 px-3 py-2 text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        data-testid="horizon-all-detailed"
      >
        <span
          class="icon-[lucide--check-circle-2] h-4 w-4 shrink-0 text-theme-primary"
          aria-hidden="true"
        ></span>
        <span>
          <strong>All acts detailed.</strong> Copy the GM cheat sheet, refine prose
          above, or save directly to your Vault.
        </span>
      </div>
    {/if}

    <RefineNotice {notice} {warnings} />
  </section>
{/if}
