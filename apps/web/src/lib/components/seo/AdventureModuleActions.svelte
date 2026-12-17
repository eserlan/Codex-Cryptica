<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { dev } from "$app/env";
  import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
  import type { AdventureExportCompileResult } from "#lib/services/adventure/compiled-adventure-package.js";
  import type { TextDownloader } from "#lib/services/adventure/compiled-adventure-package.js";
  import { unregisterDevelopmentServiceWorkers } from "#lib/utils/dev-service-worker.js";
  import type { AdventureJsonV1 } from "@codex/adventure-engine";

  type CompiledOk = Extract<AdventureExportCompileResult, { ok: true }>;

  let {
    output,
    slug,
    onCompile = async (item: GeneratorOutput) => {
      const { compileAdventureForExport } =
        await import("#lib/services/adventure/compiled-adventure-package.js");
      return compileAdventureForExport(item);
    },
    onExportFile = async (
      compiled: Pick<CompiledOk, "package">,
      downloader?: TextDownloader,
    ) => {
      const { exportAdventurePackageFile } =
        await import("#lib/services/adventure/compiled-adventure-package.js");
      return exportAdventurePackageFile(compiled, downloader);
    },
    onStagePending = async (pkg: AdventureJsonV1, sourceSlug: string) => {
      const { pendingAdventurePackageService } =
        await import("#lib/services/adventure/pending-adventure-package.js");
      return pendingAdventurePackageService.stage(pkg, sourceSlug);
    },
    onUnregisterServiceWorkers = () => unregisterDevelopmentServiceWorkers(dev),
    onNavigate = () =>
      dev
        ? window.location.assign(resolve("/(app)/adventure"))
        : goto(resolve("/(app)/adventure")),
  }: {
    output: GeneratorOutput;
    slug: string;
    onCompile?: (
      item: GeneratorOutput,
    ) => Promise<AdventureExportCompileResult>;
    onExportFile?: (
      compiled: Pick<CompiledOk, "package">,
      downloader?: TextDownloader,
    ) => { filename: string } | Promise<{ filename: string }>;
    onStagePending?: (
      pkg: AdventureJsonV1,
      sourceSlug: string,
    ) =>
      | ({ ok: true } | { ok: false; error: string })
      | Promise<{ ok: true } | { ok: false; error: string }>;
    onUnregisterServiceWorkers?: () => Promise<void>;
    onNavigate?: () => unknown;
  } = $props();

  let busy = $state<"export" | "play" | null>(null);
  let errorMessage = $state<string | null>(null);
  let statusMessage = $state<string | null>(null);
  let actionRun = 0;

  const hasUnexpandedHorizon = $derived(
    output.adventureScenario?.prepMode === "horizon" &&
      output.adventureScenario.graph.nodes.some(
        (n) => n.detailState === "horizon",
      ),
  );

  $effect(() => {
    void output;
    actionRun += 1;
    busy = null;
    errorMessage = null;
    statusMessage = null;
  });

  type GuardedOrigin = {
    run: number;
    output: typeof output;
    slug: string;
  };

  function isStale(origin: GuardedOrigin): boolean {
    return (
      actionRun !== origin.run ||
      output !== origin.output ||
      slug !== origin.slug
    );
  }

  async function cleanupServiceWorkersBestEffort(): Promise<void> {
    try {
      await onUnregisterServiceWorkers();
    } catch {
      // Stale service worker cleanup is best-effort.
    }
  }

  async function runCompiledAction(
    mode: "export" | "play",
    fallbackError: string,
    execute: (
      compiled: Extract<Awaited<ReturnType<typeof onCompile>>, { ok: true }>,
      origin: GuardedOrigin,
    ) => Promise<void>,
  ): Promise<void> {
    if (busy) return;
    const origin: GuardedOrigin = {
      run: ++actionRun,
      output,
      slug,
    };
    busy = mode;
    errorMessage = null;
    statusMessage = null;
    try {
      const compiled = await onCompile(origin.output);
      if (isStale(origin)) return;
      if (!compiled.ok) {
        errorMessage = compiled.error;
        return;
      }
      await execute(compiled, origin);
    } catch {
      if (!isStale(origin)) {
        errorMessage = fallbackError;
      }
    } finally {
      if (actionRun === origin.run) {
        busy = null;
      }
    }
  }

  function handleExport(): Promise<void> {
    return runCompiledAction(
      "export",
      "Could not compile this adventure into Adventure JSON v1.",
      async (compiled, origin) => {
        const { filename } = await onExportFile(compiled);
        if (!isStale(origin)) {
          statusMessage = `Downloaded ${filename}.`;
        }
      },
    );
  }

  function handleSaveAndPlay(): Promise<void> {
    return runCompiledAction(
      "play",
      "Could not open Adventure Mode right now. Try Export .v1.json instead.",
      async (compiled, origin) => {
        const staged = await onStagePending(compiled.package, origin.slug);
        if (isStale(origin)) return;
        if (!staged.ok) {
          errorMessage = staged.error;
          return;
        }
        await cleanupServiceWorkersBestEffort();
        if (!isStale(origin)) {
          await onNavigate();
        }
      },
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
      <button
        type="button"
        class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-theme-text/75 bg-theme-bg px-3.5 py-2 text-xs font-semibold text-theme-text transition-colors hover:border-theme-primary cursor-pointer disabled:cursor-not-allowed"
        data-testid="export-adventure-v1-json"
        aria-busy={busy === "export"}
        disabled={busy !== null}
        onclick={() => void handleExport()}
      >
        <span
          aria-hidden="true"
          class={busy === "export"
            ? "icon-[lucide--loader-2] h-4 w-4 animate-spin"
            : "icon-[lucide--download] h-4 w-4"}
        ></span>
        {busy === "export" ? "Compiling…" : "Export .v1.json"}
      </button>
      <button
        type="button"
        class="inline-flex min-h-11 items-center gap-2 rounded-lg bg-theme-primary px-4 py-2 text-xs font-semibold text-theme-on-primary transition-all hover:brightness-110 cursor-pointer disabled:cursor-not-allowed"
        data-testid="save-play-full-module"
        aria-busy={busy === "play"}
        disabled={busy !== null}
        onclick={() => void handleSaveAndPlay()}
      >
        <span
          aria-hidden="true"
          class={busy === "play"
            ? "icon-[lucide--loader-2] h-4 w-4 animate-spin"
            : "icon-[lucide--play] h-4 w-4"}
        ></span>
        {busy === "play" ? "Preparing…" : "Save & Play Full Module"}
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

  {#if statusMessage}
    <p
      class="flex items-center gap-1.5 text-xs text-theme-text"
      role="status"
      aria-live="polite"
    >
      <span aria-hidden="true" class="icon-[lucide--check] h-4 w-4"></span>
      {statusMessage}
    </p>
  {/if}

  {#if errorMessage}
    <p
      class="flex items-center gap-1.5 rounded-md border border-theme-danger bg-theme-danger/10 px-3 py-2 text-xs text-theme-text"
      role="alert"
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--alert-circle] h-4 w-4 shrink-0"
      ></span>
      {errorMessage}
    </p>
  {/if}
</section>
