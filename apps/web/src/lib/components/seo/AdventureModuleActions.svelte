<script lang="ts">
  import { onDestroy } from "svelte";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { dev } from "$app/env";
  import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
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

  let {
    output,
    slug,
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

  const hasUnexpandedHorizon = $derived(
    output.adventureScenario?.prepMode === "horizon" &&
      output.adventureScenario.graph.nodes.some(
        (n) => n.detailState === "horizon",
      ),
  );

  interface GeneratorOrigin extends GuardedHandoffOrigin {
    output: typeof output;
    slug: string;
  }

  const lifecycle = new GuardedHandoffLifecycle<
    GeneratorOrigin,
    "export" | "play" | "solo"
  >((token) => onClearOwnedPending(token));

  $effect(() => {
    void [output, slug];
    lifecycle.resetOnInputChange();
  });

  onDestroy(() => lifecycle.destroy());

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
    <p
      class="text-xs text-theme-text"
      data-testid="adventure-horizon-helper-note"
    >
      Includes Act I in full and Horizon sketches for Acts II–IV; expand acts
      first if you want full detail before export.
    </p>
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
