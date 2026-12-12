<script lang="ts">
  import { libraryCatalogue } from "#lib/services/library-artwork";
  let {
    search,
    busy,
    choose,
  }: {
    search: string;
    busy: boolean;
    choose: (choice: { illustrationId: string }) => void;
  } = $props();
  let limit = $state(24);
  const catalogue = libraryCatalogue();
  $effect(() => {
    void search;
    limit = 24;
  });
</script>

{#await catalogue}<p>Loading illustrations…</p>{:then assets}
  {@const matches = assets.filter((asset) =>
    [asset.alt, ...asset.genres, ...asset.primaryCues, ...asset.settingCues]
      .join(" ")
      .toLowerCase()
      .includes(search),
  )}
  <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
    {#each matches.slice(0, limit) as asset (asset.id)}
      <button
        type="button"
        disabled={busy}
        class="rounded border border-theme-text p-1 text-left text-xs hover:underline"
        onclick={() => choose({ illustrationId: asset.id })}
      >
        <img
          loading="lazy"
          referrerpolicy="no-referrer"
          class="mb-2 h-32 w-full rounded object-contain"
          src={asset.variants.preview.url}
          alt={asset.alt}
        />
        {asset.primaryCues.join(" · ")}
      </button>
    {:else}<p>No matching illustrations.</p>{/each}
  </div>
  {#if matches.length > limit}<button
      type="button"
      class="p-3 underline"
      onclick={() => (limit += 24)}>Show more</button
    >{/if}
{:catch}<p role="alert">
    Could not load illustrations. Reopen this tab to retry.
  </p>{/await}
