<script lang="ts">
  import { onDestroy } from "svelte";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { dev } from "$app/env";
  import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
  import { onlineStatus } from "#lib/stores/online.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import type {
    AdventureExportCompileResult,
    TextDownloader,
  } from "#lib/services/adventure/compiled-adventure-package.js";
  import { unregisterDevelopmentServiceWorkers } from "#lib/utils/dev-service-worker.js";
  import ExportPackageButton from "./ExportPackageButton.svelte";
  import {
    GuardedHandoffLifecycle,
    defaultClearOwnedPending,
    defaultExportAdventureFile,
    defaultNavigateToSoloPending,
    type CompiledAdventureOk,
    type GuardedHandoffOrigin,
    type StagePendingAdventureFn,
  } from "./adventure-module-handoff.svelte.js";

  type GeneratorEngine =
    (typeof import("#lib/services/seo/generator-engine.js"))["generatorEngine"];
  type ScenarioDoc = NonNullable<GeneratorOutput["adventureScenario"]>;
  type HorizonActNumber = 2 | 3 | 4;
  type ActExpandFn = (
    doc: ScenarioDoc,
    act: HorizonActNumber,
    signal: AbortSignal,
  ) => ReturnType<GeneratorEngine["expandAdventureHorizon"]>;

  const EXPANDABLE_HORIZON_KINDS = new Set([
    "location",
    "npc",
    "clue",
    "threat",
  ]);

  function isHorizonAct(act: number | undefined): act is HorizonActNumber {
    return act === 2 || act === 3 || act === 4;
  }

  function collectUnexpandedActs(
    scenario: ScenarioDoc | null | undefined,
  ): HorizonActNumber[] {
    if (!scenario || scenario.prepMode !== "horizon") return [];
    const acts = new Set<HorizonActNumber>();
    for (const node of scenario.graph.nodes) {
      if (
        node.detailState === "horizon" &&
        EXPANDABLE_HORIZON_KINDS.has(node.kind) &&
        isHorizonAct(node.act)
      ) {
        acts.add(node.act);
      }
    }
    for (const climax of scenario.climaxSetPieces) {
      if (climax.detailState === "horizon") {
        acts.add(isHorizonAct(climax.act) ? climax.act : 3);
      }
    }
    return [...acts].sort((a, b) => a - b);
  }

  let {
    output,
    slug,
    useAI = false,
    onReplace = undefined,
    loadEngine = async () =>
      (await import("#lib/services/seo/generator-engine.js")).generatorEngine,
    onCompile = async (item: GeneratorOutput) => {
      const { compileAdventureForExport } =
        await import("#lib/services/adventure/compiled-adventure-package.js");
      return compileAdventureForExport(item);
    },
    onExportFile = defaultExportAdventureFile,
    onStagePending = undefined,
    onClearOwnedPending = defaultClearOwnedPending,
    onUnregisterServiceWorkers = () => unregisterDevelopmentServiceWorkers(dev),
    onNavigate = () =>
      dev
        ? window.location.assign(resolve("/(app)/adventure"))
        : goto(resolve("/(app)/adventure")),
    onNavigateSolo = defaultNavigateToSoloPending,
  }: {
    output: GeneratorOutput;
    slug: string;
    useAI?: boolean;
    onReplace?: (next: GeneratorOutput) => void;
    loadEngine?: () => Promise<GeneratorEngine>;
    onCompile?: (
      item: GeneratorOutput,
    ) => Promise<AdventureExportCompileResult>;
    onExportFile?: (
      compiled: Pick<CompiledAdventureOk, "package">,
      downloader?: TextDownloader,
    ) => { filename: string } | Promise<{ filename: string }>;
    onStagePending?: StagePendingAdventureFn;
    onClearOwnedPending?: (ownerToken: string) => void | Promise<void>;
    onUnregisterServiceWorkers?: () => Promise<void>;
    onNavigate?: () => unknown;
    onNavigateSolo?: () => unknown;
  } = $props();

  const canUseAI = $derived(
    useAI &&
      onlineStatus.current &&
      (typeof navigator === "undefined" || navigator.onLine) &&
      !discoveryPolicyStore.aiDisabled,
  );

  const remainingActs = $derived(
    collectUnexpandedActs(output.adventureScenario),
  );

  const hasUnexpandedHorizon = $derived(
    output.adventureScenario?.prepMode === "horizon" &&
      remainingActs.length > 0,
  );

  interface GeneratorOrigin extends GuardedHandoffOrigin {
    output: typeof output;
    slug: string;
  }

  const lifecycle = new GuardedHandoffLifecycle<
    GeneratorOrigin,
    "export" | "play" | "solo" | "expand"
  >((token) => onClearOwnedPending(token));

  let expandController: AbortController | null = null;
  let expandRun = 0;
  let actionsDestroyed = false;
  let expandingAct = $state<2 | 3 | 4 | null>(null);
  let lastSlug: string | undefined = undefined;
  // Set while our own replacement travels back through the parent. The parent
  // keeps the output in deep $state, so object identity cannot recognise it.
  let awaitingOwnOutput = false;

  function abortExpansion(): void {
    expandController?.abort();
    expandController = null;
    expandRun += 1;
    expandingAct = null;
  }

  $effect(() => {
    const currentScenario = output.adventureScenario;
    const currentSlug = slug;
    if (currentScenario && awaitingOwnOutput && currentSlug === lastSlug) {
      awaitingOwnOutput = false;
      return;
    }
    awaitingOwnOutput = false;
    lastSlug = currentSlug;
    abortExpansion();
    lifecycle.resetOnInputChange();
  });

  onDestroy(() => {
    actionsDestroyed = true;
    abortExpansion();
    lifecycle.destroy();
  });

  function isExpandStale(run: number, controller: AbortController): boolean {
    return actionsDestroyed || run !== expandRun || controller.signal.aborted;
  }

  function isStale(origin: GeneratorOrigin): boolean {
    return lifecycle.isOriginStale(
      origin,
      output === origin.output && slug === origin.slug,
    );
  }

  async function cleanupServiceWorkersBestEffort(): Promise<void> {
    try {
      await onUnregisterServiceWorkers();
    } catch {
      // Stale service worker cleanup is best-effort.
    }
  }

  function runAction(
    mode: "export" | "play" | "solo",
    fallbackError: string,
    execute: (
      compiled: CompiledAdventureOk,
      origin: GeneratorOrigin,
    ) => Promise<void>,
  ): Promise<void> {
    return lifecycle.runCompiled({
      mode,
      fallbackError,
      createOrigin: (run, ownerToken) => ({
        run,
        ownerToken,
        handedOff: false,
        output,
        slug,
      }),
      isStale,
      compile: (origin) => onCompile(origin.output),
      execute,
    });
  }

  function handleExport(): Promise<void> {
    return runAction(
      "export",
      "Could not compile this adventure into Adventure JSON v1.",
      async (compiled, origin) => {
        const { filename } = await onExportFile(compiled);
        if (!isStale(origin)) {
          lifecycle.statusMessage = `Downloaded ${filename}.`;
        }
      },
    );
  }

  function handleStagedNavigation(
    mode: "play" | "solo",
    navigate: () => unknown,
    fallbackError: string,
  ): Promise<void> {
    return runAction(mode, fallbackError, (compiled, origin) =>
      lifecycle.stageAndNavigate({
        origin,
        pkg: compiled.package,
        isStale,
        stage: (pkg, current) =>
          lifecycle.stagePackage({
            pkg,
            origin: current,
            sourceSlug: current.slug,
            gmRevealed: true,
            isStale,
            customStage: onStagePending,
          }),
        beforeNavigate: cleanupServiceWorkersBestEffort,
        navigate,
      }),
    );
  }
  async function resolveActExpander(
    expandWithAi: boolean,
  ): Promise<ActExpandFn> {
    if (expandWithAi) {
      const engine = await loadEngine();
      return (doc, act, signal) =>
        engine.expandAdventureHorizon(
          doc,
          { kind: "act", act },
          { useAI: true, signal },
        );
    }
    const { expandAdventureHorizonTarget } =
      await import("generator-engine/adventure");
    return (doc, act, signal) =>
      expandAdventureHorizonTarget(
        doc,
        { kind: "act", act },
        { useAI: false, signal },
      );
  }

  function applyExpandedOutput(
    workingOutput: GeneratorOutput,
    result: Awaited<ReturnType<ActExpandFn>>,
  ): GeneratorOutput {
    const nextOutput = {
      ...workingOutput,
      ...result.output,
      type: workingOutput.type,
      status: workingOutput.status,
      adventureScenario: result.document,
    } as GeneratorOutput;
    if (onReplace) {
      awaitingOwnOutput = true;
      onReplace(nextOutput);
    }
    return nextOutput;
  }

  async function expandActsSequentially(
    expander: ActExpandFn,
    actsToExpand: readonly HorizonActNumber[],
    initialOutput: GeneratorOutput,
    run: number,
    controller: AbortController,
    onApplied: () => void,
  ): Promise<{ expandedAny: boolean; usedFallback: boolean }> {
    let workingOutput = initialOutput;
    let workingScenario = initialOutput.adventureScenario!;
    let expandedAny = false;
    let usedFallback = false;

    for (const act of actsToExpand) {
      if (isExpandStale(run, controller)) break;
      expandingAct = act;
      const result = await expander(workingScenario, act, controller.signal);
      if (isExpandStale(run, controller)) break;
      if (result.aiFallback) usedFallback = true;
      if (result.document === workingScenario) continue;
      workingScenario = result.document;
      workingOutput = applyExpandedOutput(workingOutput, result);
      expandedAny = true;
      onApplied();
    }

    return { expandedAny, usedFallback };
  }

  function settleExpandRun(run: number, controller: AbortController): void {
    if (expandController === controller) expandController = null;
    if (expandRun !== run) return;
    expandingAct = null;
    if (lifecycle.busy === "expand") lifecycle.busy = null;
  }

  async function runExpandActs(
    actsToExpand: readonly HorizonActNumber[],
    run: number,
    controller: AbortController,
  ): Promise<void> {
    let expandedAny = false;
    try {
      const expander = await resolveActExpander(canUseAI);
      if (isExpandStale(run, controller)) return;
      const summary = await expandActsSequentially(
        expander,
        actsToExpand,
        $state.snapshot(output) as GeneratorOutput,
        run,
        controller,
        () => {
          expandedAny = true;
        },
      );
      if (isExpandStale(run, controller) || !summary.expandedAny) return;
      lifecycle.statusMessage = summary.usedFallback
        ? "Expanded remaining acts using local tables."
        : "All acts expanded. Ready to export or play in full.";
    } catch {
      if (isExpandStale(run, controller)) return;
      lifecycle.errorMessage = expandedAny
        ? "Could not expand all acts. Completed acts were kept."
        : "Could not expand remaining acts right now.";
    } finally {
      settleExpandRun(run, controller);
    }
  }

  function handleExpandAllActs(): Promise<void> | undefined {
    if (lifecycle.busy !== null || !hasUnexpandedHorizon) return;
    const actsToExpand = [...remainingActs];
    if (!output.adventureScenario || actsToExpand.length === 0) return;

    const run = ++expandRun;
    const controller = new AbortController();
    expandController = controller;
    lifecycle.busy = "expand";
    lifecycle.errorMessage = null;
    lifecycle.statusMessage = null;
    return runExpandActs(actsToExpand, run, controller);
  }
</script>

<section
  class="mt-4 rounded-xl border border-theme-border bg-theme-surface/50 p-4 space-y-3"
  data-testid="adventure-module-actions"
  aria-label="Adventure module export and play actions"
>
  <div
    class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
  >
    <div class="min-w-0 space-y-1">
      <h3 class="text-sm font-semibold text-theme-text">
        Adventure Package (.v1.json)
      </h3>
      <p class="text-xs text-theme-text">
        Download a validated Adventure JSON v1 file offline, or save this full
        module to your Vault and play with the Oracle.
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2 shrink-0">
      <ExportPackageButton
        testid="export-adventure-v1-json"
        busy={lifecycle.busy === "export"}
        disabled={lifecycle.busy !== null}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-theme-text/75 bg-theme-bg px-3.5 py-2 text-xs font-semibold text-theme-text transition-colors hover:border-theme-primary cursor-pointer disabled:cursor-not-allowed"
        onclick={() => void handleExport()}
      />
      <button
        type="button"
        class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-theme-text/75 bg-theme-bg px-3.5 py-2 text-xs font-semibold text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
        data-testid="play-adventure-solo"
        aria-busy={lifecycle.busy === "solo"}
        disabled={lifecycle.busy !== null}
        onclick={() =>
          void handleStagedNavigation(
            "solo",
            onNavigateSolo,
            "Could not open Solo Adventure Mode right now. Try Export .v1.json instead.",
          )}
      >
        <span
          aria-hidden="true"
          class={lifecycle.busy === "solo"
            ? "icon-[lucide--loader-2] h-4 w-4 animate-spin"
            : "icon-[lucide--book-open-text] h-4 w-4"}
        ></span>
        {lifecycle.busy === "solo" ? "Preparing…" : "Play this adventure"}
      </button>
      <button
        type="button"
        class="inline-flex min-h-11 items-center gap-2 rounded-lg bg-theme-primary px-4 py-2 text-xs font-semibold text-theme-on-primary transition-all hover:brightness-110 cursor-pointer disabled:cursor-not-allowed"
        data-testid="save-play-full-module"
        aria-busy={lifecycle.busy === "play"}
        disabled={lifecycle.busy !== null}
        onclick={() =>
          void handleStagedNavigation(
            "play",
            onNavigate,
            "Could not open Adventure Mode right now. Try Export .v1.json instead.",
          )}
      >
        <span
          aria-hidden="true"
          class={lifecycle.busy === "play"
            ? "icon-[lucide--loader-2] h-4 w-4 animate-spin"
            : "icon-[lucide--play] h-4 w-4"}
        ></span>
        {lifecycle.busy === "play" ? "Preparing…" : "Save & Play Full Module"}
      </button>
    </div>
  </div>

  {#if hasUnexpandedHorizon}
    <div
      class="flex flex-wrap items-center justify-between gap-2"
      data-testid="adventure-horizon-helper-note"
    >
      <p class="text-xs text-theme-text">
        Includes Act I in full and Horizon sketches for Acts II–IV; expand acts
        first if you want full detail before export.
      </p>
      <button
        type="button"
        data-testid="expand-all-acts-first"
        aria-busy={lifecycle.busy === "expand"}
        disabled={lifecycle.busy !== null}
        onclick={() => void handleExpandAllActs()}
        class="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-theme-text/75 bg-theme-bg px-3 py-2 text-xs font-semibold text-theme-text transition hover:border-theme-primary hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer disabled:cursor-not-allowed"
      >
        <span
          aria-hidden="true"
          class={lifecycle.busy === "expand"
            ? "icon-[lucide--loader-2] h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
            : "icon-[lucide--layers] h-3.5 w-3.5"}
        ></span>
        {#if lifecycle.busy === "expand"}
          Expanding Act {expandingAct ?? remainingActs[0] ?? 2}…
        {:else}
          Expand all acts first
        {/if}
      </button>
    </div>
  {/if}

  {#if lifecycle.statusMessage}
    <p
      class="flex items-center gap-1.5 text-xs text-theme-text"
      role="status"
      aria-live="polite"
    >
      <span aria-hidden="true" class="icon-[lucide--check] h-4 w-4"></span>
      {lifecycle.statusMessage}
    </p>
  {/if}

  {#if lifecycle.errorMessage}
    <p
      class="flex items-center gap-1.5 rounded-md border border-theme-danger bg-theme-danger/10 px-3 py-2 text-xs text-theme-text"
      role="alert"
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--alert-circle] h-4 w-4 shrink-0"
      ></span>
      {lifecycle.errorMessage}
    </p>
  {/if}
</section>
