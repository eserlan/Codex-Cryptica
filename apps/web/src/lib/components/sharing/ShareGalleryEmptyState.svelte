<script lang="ts">
  import { resolve } from "$app/paths";

  let { hasActiveFilters }: { hasActiveFilters: boolean } = $props();
</script>

<div
  class="rounded-xl border border-theme-border bg-theme-surface/50 px-6 py-12 text-center"
>
  <p class="text-base font-medium text-theme-text">
    {hasActiveFilters
      ? "No public shared results match those filters yet."
      : "No public shared results yet."}
  </p>
  <p class="mt-2 text-sm text-theme-text">
    Create something with any generator and check “List in the public community
    gallery” when sharing to appear here.
  </p>
  <div class="mt-5 flex flex-wrap justify-center gap-3">
    {#if hasActiveFilters}
      <a
        href={resolve("/shares" as any)}
        class="inline-flex items-center rounded-lg border border-theme-text px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-surface"
      >
        Reset filters
      </a>
    {/if}
    <a
      href={resolve("/generators" as any)}
      class="inline-flex items-center rounded-lg bg-theme-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-on-primary transition hover:brightness-110"
    >
      Browse Generators
    </a>
  </div>
</div>
