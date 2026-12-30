<script lang="ts">
  let {
    aiDisabled = false,
    readOnly = false,
    onCreateEntity,
    onImport,
    onGenerateStarterWorld,
    onSetupAI,
  }: {
    aiDisabled?: boolean;
    readOnly?: boolean;
    onCreateEntity: () => void;
    onImport: () => void;
    onGenerateStarterWorld: () => Promise<void>;
    onSetupAI: () => void;
  } = $props();
</script>

<div
  data-testid="start-your-world-card"
  class="rounded-3xl border border-theme-primary/30 bg-theme-surface/90 flex flex-col gap-4 shadow-xl max-md:panel-flat md:p-8 md:backdrop-blur-sm"
>
  {#if readOnly}
    <div>
      <h2 class="font-header text-xl font-bold text-theme-text sm:text-2xl">
        Nothing shared yet
      </h2>

      <p class="mt-2 text-sm text-theme-text/85 leading-relaxed max-w-xl">
        The host hasn&apos;t shared any world entries yet. Entries will appear
        here as the session unfolds.
      </p>
    </div>
  {:else}
    <div>
      <div
        class="inline-flex items-center gap-2 rounded-full border border-theme-primary/30 bg-theme-bg px-3 py-1 text-xs font-bold uppercase tracking-[0.2em] text-theme-text mb-3"
      >
        <span aria-hidden="true" class="icon-[lucide--sparkles] h-3.5 w-3.5"
        ></span>
        First Steps
      </div>
      <h2 class="font-header text-xl font-bold text-theme-text sm:text-2xl">
        Start your world
      </h2>

      <p class="mt-2 text-sm text-theme-text/85 leading-relaxed max-w-xl">
        Welcome to your new archive! Start shaping your world by creating your
        first entity, importing existing notes, or letting the Oracle generate
        starter content.
      </p>
    </div>

    <div class="flex flex-wrap gap-3 mt-2">
      <button
        type="button"
        class="touch-target inline-flex items-center gap-2 rounded-full bg-theme-primary px-5 py-2.5 text-xs font-bold uppercase tracking-[0.15em] text-theme-on-primary hover:brightness-95 transition-all"
        onclick={onCreateEntity}
      >
        <span aria-hidden="true" class="icon-[lucide--plus] h-4 w-4"></span>
        Create Entity
      </button>

      <button
        type="button"
        class="touch-target inline-flex items-center gap-2 rounded-full border border-theme-text/75 bg-theme-surface hover:bg-theme-bg px-5 py-2.5 text-xs font-bold uppercase tracking-[0.15em] text-theme-text transition-colors"
        onclick={onImport}
      >
        <span aria-hidden="true" class="icon-[lucide--upload] h-4 w-4"></span>
        Import
      </button>

      {#if !aiDisabled}
        <button
          type="button"
          class="touch-target inline-flex items-center gap-2 rounded-full border border-theme-text/75 bg-theme-bg hover:bg-theme-surface px-5 py-2.5 text-xs font-bold uppercase tracking-[0.15em] text-theme-text transition-colors"
          onclick={onGenerateStarterWorld}
        >
          <span aria-hidden="true" class="icon-[lucide--bot] h-4 w-4"></span>
          Generate starter world
        </button>
      {:else}
        <button
          type="button"
          class="touch-target inline-flex items-center gap-2 rounded-full border border-dashed border-theme-text/75 bg-theme-bg hover:bg-theme-surface px-5 py-2.5 text-xs font-medium uppercase tracking-[0.15em] text-theme-text transition-colors"
          onclick={onSetupAI}
        >
          <span aria-hidden="true" class="icon-[lucide--settings] h-4 w-4"
          ></span>
          Set up AI to generate
        </button>
      {/if}
    </div>
  {/if}
</div>
