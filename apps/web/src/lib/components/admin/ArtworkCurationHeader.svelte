<script lang="ts">
  /** View switcher and live vocabulary selector (`Prod` / `Staging`) for Artwork curation. */
  import type { VocabularyEnvironment } from "#lib/services/admin/artwork-vocabulary.js";

  export type ArtworkCurationView =
    | "proposals"
    | "priority"
    | "candidates"
    | "vocabulary";

  let {
    view = $bindable(),
    hasStagingRelease,
    activeEnvironment,
    switchingDisabled,
    onswitchvocabulary,
  }: {
    view: ArtworkCurationView;
    hasStagingRelease: boolean;
    activeEnvironment: VocabularyEnvironment;
    switchingDisabled: boolean;
    onswitchvocabulary: (env: VocabularyEnvironment) => void;
  } = $props();

  const views: readonly [ArtworkCurationView, string][] = [
    ["proposals", "Proposals"],
    ["priority", "Unmet demand"],
    ["candidates", "Candidate words"],
    ["vocabulary", "Vocabulary"],
  ];

  const environments: readonly [VocabularyEnvironment, string][] = [
    ["prod", "Prod"],
    ["staging", "Staging"],
  ];
</script>

<div class="mb-3 flex flex-wrap items-center gap-2 text-xs">
  <div class="flex flex-wrap gap-2" role="group" aria-label="Artwork view">
    {#each views as [value, label] (value)}
      <button
        type="button"
        aria-pressed={view === value}
        class="rounded border border-theme-text px-2 py-1 {view === value
          ? 'bg-theme-primary text-theme-on-primary'
          : 'text-theme-text hover:underline'}"
        onclick={() => (view = value)}>{label}</button
      >
    {/each}
  </div>
  {#if hasStagingRelease}
    <div
      class="ml-auto flex items-center gap-1.5 text-theme-text"
      role="group"
      aria-label="Vocabulary release"
    >
      <span>Vocabulary:</span>
      {#each environments as [env, label] (env)}
        <button
          type="button"
          disabled={switchingDisabled}
          aria-pressed={activeEnvironment === env}
          class="rounded border border-theme-text px-2 py-1 disabled:cursor-not-allowed {activeEnvironment ===
          env
            ? 'bg-theme-primary text-theme-on-primary'
            : 'text-theme-text hover:underline'}"
          onclick={() => onswitchvocabulary(env)}>{label}</button
        >
      {/each}
    </div>
  {/if}
</div>
