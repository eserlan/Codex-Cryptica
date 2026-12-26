<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    AdventureExportCompileResult,
    TextDownloader,
  } from "#lib/services/adventure/compiled-adventure-package.js";
  import ExportPackageButton from "#lib/components/seo/ExportPackageButton.svelte";
  import {
    GuardedHandoffLifecycle,
    buildEffectiveShareLabels,
    defaultClearOwnedPending,
    defaultExportAdventureFile,
    defaultNavigateToSoloPending,
    safeSharePackageId,
    type CompiledAdventureOk,
    type GuardedHandoffOrigin,
    type StagePendingAdventureFn,
  } from "#lib/components/seo/adventure-module-handoff.svelte.js";

  export interface ShareCompileInput {
    title: string;
    summary?: string;
    content: string;
    labels?: string[];
  }

  export interface ShareCompileOptions {
    packageId: string;
    sourceTitle?: string;
  }

  let {
    shareId,
    title,
    theme,
    summary,
    content,
    labels,
    revealed,
    onCompile = async (
      item: ShareCompileInput,
      options: ShareCompileOptions,
    ) => {
      const { compileAdventureForExport } =
        await import("#lib/services/adventure/compiled-adventure-package.js");
      return compileAdventureForExport(item, options);
    },
    onExportFile = defaultExportAdventureFile,
    onStagePending = undefined,
    onClearOwnedPending = defaultClearOwnedPending,
    onNavigateSolo = defaultNavigateToSoloPending,
  }: {
    shareId: string;
    title?: string;
    theme?: string;
    summary?: string;
    content: string;
    labels?: readonly string[];
    revealed: boolean;
    onCompile?: (
      item: ShareCompileInput,
      options: ShareCompileOptions,
    ) => Promise<AdventureExportCompileResult>;
    onExportFile?: (
      compiled: Pick<CompiledAdventureOk, "package">,
      downloader?: TextDownloader,
    ) => { filename: string } | Promise<{ filename: string }>;
    onStagePending?: StagePendingAdventureFn;
    onClearOwnedPending?: (ownerToken: string) => void | Promise<void>;
    onNavigateSolo?: () => unknown;
  } = $props();

  interface ShareOrigin extends GuardedHandoffOrigin {
    shareId: string;
    content: string;
    gmRevealed: boolean;
  }

  const lifecycle = new GuardedHandoffLifecycle<ShareOrigin, "export" | "play">(
    (token) => onClearOwnedPending(token),
  );

  $effect(() => {
    void [shareId, content];
    lifecycle.resetOnInputChange();
  });

  onDestroy(() => lifecycle.destroy());

  function isStale(origin: ShareOrigin): boolean {
    return lifecycle.isOriginStale(
      origin,
      shareId === origin.shareId && content === origin.content,
    );
  }

  function compileForOrigin(origin: ShareOrigin) {
    const effectiveLabels = buildEffectiveShareLabels(labels, theme);
    const compileInput: ShareCompileInput = {
      title: title ?? "",
      ...(summary ? { summary } : {}),
      content: origin.content,
      ...(effectiveLabels ? { labels: effectiveLabels } : {}),
    };
    const compileOptions: ShareCompileOptions = {
      packageId: safeSharePackageId(origin.shareId),
      ...(title?.trim() ? { sourceTitle: title.trim() } : {}),
    };
    return onCompile(compileInput, compileOptions);
  }

  function runAction(
    mode: "export" | "play",
    fallbackError: string,
    execute: (
      compiled: CompiledAdventureOk,
      origin: ShareOrigin,
    ) => Promise<void>,
  ): Promise<void> {
    return lifecycle.runCompiled({
      mode,
      fallbackError,
      createOrigin: (run, ownerToken) => ({
        run,
        ownerToken,
        handedOff: false,
        shareId,
        content,
        gmRevealed: revealed,
      }),
      isStale,
      compile: compileForOrigin,
      execute,
    });
  }

  function handleExport(): Promise<void> {
    if (!revealed) return Promise.resolve();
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

  function handlePlayInSolo(): Promise<void> {
    return runAction(
      "play",
      "Could not open Solo Adventure Mode right now.",
      (compiled, origin) =>
        lifecycle.stageAndNavigate({
          origin,
          pkg: compiled.package,
          isStale,
          stage: (pkg, current) =>
            lifecycle.stagePackage({
              pkg,
              origin: current,
              sourceSlug: current.shareId.slice(0, 120),
              gmRevealed: current.gmRevealed,
              isStale,
              customStage: onStagePending,
            }),
          navigate: onNavigateSolo,
        }),
    );
  }
</script>

<button
  type="button"
  class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
  data-testid="share-play-adventure"
  aria-busy={lifecycle.busy === "play"}
  disabled={lifecycle.busy !== null}
  onclick={() => void handlePlayInSolo()}
>
  <span
    aria-hidden="true"
    class={lifecycle.busy === "play"
      ? "icon-[lucide--loader-2] h-4 w-4 animate-spin"
      : "icon-[lucide--play] h-4 w-4"}
  ></span>
  {lifecycle.busy === "play" ? "Preparing…" : "Play this adventure"}
</button>

{#if revealed}
  <ExportPackageButton
    testid="share-export-v1-json"
    busy={lifecycle.busy === "export"}
    disabled={lifecycle.busy !== null}
    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-theme-text/75 bg-theme-surface px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
    onclick={() => void handleExport()}
  />
{/if}

{#if lifecycle.statusMessage}
  <p
    class="mt-2 flex w-full items-center gap-1.5 text-xs text-theme-text"
    role="status"
    aria-live="polite"
    data-testid="share-action-status"
  >
    <span aria-hidden="true" class="icon-[lucide--check] h-4 w-4"></span>
    {lifecycle.statusMessage}
  </p>
{/if}

{#if lifecycle.errorMessage}
  <p
    class="mt-2 flex w-full items-center gap-1.5 rounded-md border border-theme-danger bg-theme-danger/10 px-3 py-2 text-xs text-theme-text"
    role="alert"
    data-testid="share-action-error"
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--alert-circle] h-4 w-4 shrink-0"
    ></span>
    {lifecycle.errorMessage}
  </p>
{/if}
