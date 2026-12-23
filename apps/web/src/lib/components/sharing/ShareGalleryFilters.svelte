<script lang="ts">
  import { resolve } from "$app/paths";
  import { GENERATOR_CATALOGUE } from "#lib/content/generator-catalogue.js";
  import { HUB_THEME_LABELS } from "#lib/content/hub-themes.js";

  let {
    generator = $bindable(""),
    theme = $bindable(""),
    q = $bindable(""),
    hasActiveFilters,
    onSubmit,
  }: {
    generator: string;
    theme: string;
    q: string;
    hasActiveFilters: boolean;
    onSubmit: (event: SubmitEvent) => void;
  } = $props();

  const themeOptions = Object.entries(HUB_THEME_LABELS);
  const catalogueSlugs = new Set<string>(
    GENERATOR_CATALOGUE.map((entry) => entry.slug),
  );
  const hasCustomGeneratorOption = $derived(
    Boolean(generator) && !catalogueSlugs.has(generator),
  );
</script>

<form
  role="search"
  onsubmit={onSubmit}
  class="grid gap-4 rounded-xl border border-theme-border bg-theme-surface/60 p-4 md:grid-cols-[1fr_1fr_1.4fr_auto]"
>
  <label for="shares-generator" class="space-y-1.5">
    <span
      class="block font-mono text-xs font-medium uppercase tracking-wider text-theme-text"
    >
      Generator
    </span>
    <select
      id="shares-generator"
      name="generator"
      bind:value={generator}
      class="min-h-11 w-full rounded-lg border border-theme-text bg-theme-bg px-3 py-2 text-sm text-theme-text"
    >
      <option value="">All generators</option>
      {#if hasCustomGeneratorOption}
        <option value={generator}>{generator.replaceAll("-", " ")}</option>
      {/if}
      {#each GENERATOR_CATALOGUE as entry (entry.slug)}
        <option value={entry.slug}>{entry.label}</option>
      {/each}
    </select>
  </label>

  <label for="shares-theme" class="space-y-1.5">
    <span
      class="block font-mono text-xs font-medium uppercase tracking-wider text-theme-text"
    >
      Theme
    </span>
    <select
      id="shares-theme"
      name="theme"
      bind:value={theme}
      class="min-h-11 w-full rounded-lg border border-theme-text bg-theme-bg px-3 py-2 text-sm text-theme-text"
    >
      <option value="">All themes</option>
      {#each themeOptions as [slug, label] (slug)}
        <option value={slug}>{label}</option>
      {/each}
    </select>
  </label>

  <label for="shares-q" class="space-y-1.5">
    <span
      class="block font-mono text-xs font-medium uppercase tracking-wider text-theme-text"
    >
      Search
    </span>
    <input
      id="shares-q"
      name="q"
      type="search"
      bind:value={q}
      placeholder="Search titles…"
      class="min-h-11 w-full rounded-lg border border-theme-text bg-theme-bg px-3 py-2 text-sm text-theme-text placeholder:text-theme-muted"
    />
  </label>

  <div class="flex items-end gap-2">
    <button
      type="submit"
      class="min-h-11 rounded-lg bg-theme-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-on-primary transition hover:brightness-110"
    >
      Filter
    </button>
    {#if hasActiveFilters}
      <a
        href={resolve("/shares" as any)}
        class="inline-flex min-h-11 items-center rounded-lg border border-theme-text px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-surface"
      >
        Clear
      </a>
    {/if}
  </div>
</form>
