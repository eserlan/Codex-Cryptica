<script lang="ts">
  import IllustrationGrid from "./IllustrationGrid.svelte";
  import { vault } from "#lib/stores/vault.svelte.js";
  import EntityArtThumbnail from "../ui/EntityArtThumbnail.svelte";
  let {
    mine,
    busy,
    choose,
    upload,
  }: {
    mine: boolean;
    busy: boolean;
    choose: (choice: {
      illustrationId?: string;
      image?: string;
      thumbnail?: string;
    }) => void;
    upload: (file: File) => void;
  } = $props();
  let query = $state("");
  let limit = $state(24);
  const search = $derived(query.trim().toLowerCase());
  const images = $derived.by(() => {
    if (!mine) return [];
    const seen = new Set<string>();
    return (vault.allEntities ?? []).filter((item) => {
      if (
        !item.image ||
        !item.image.startsWith("images/") ||
        seen.has(item.image) ||
        !item.title.toLowerCase().includes(search)
      )
        return false;
      seen.add(item.image);
      return true;
    });
  });
</script>

<div class="min-h-0 overflow-y-auto p-4 text-theme-text">
  <input
    class="mb-3 w-full rounded border border-theme-text bg-theme-bg p-3"
    type="search"
    aria-label="Search artwork"
    placeholder={mine
      ? "Search by entry title"
      : "Search by subject, genre or description"}
    bind:value={query}
    oninput={() => (limit = 24)}
  />
  {#if mine}
    <label class="block py-2"
      >Upload an image <input
        type="file"
        accept="image/*"
        disabled={busy}
        onchange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) upload(file);
        }}
      /></label
    >
    <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {#each images.slice(0, limit) as item (item.id)}
        <button
          type="button"
          disabled={busy}
          class="flex items-center gap-2 rounded border border-theme-text p-3 hover:underline"
          onclick={() =>
            choose({ image: item.image, thumbnail: item.thumbnail })}
        >
          <EntityArtThumbnail entity={item} icon="icon-[lucide--image]" /><span
            class="truncate">{item.title}</span
          ></button
        >
      {:else}<p>No matching vault images.</p>{/each}
    </div>
    {#if images.length > limit}<button
        type="button"
        class="p-3 underline"
        onclick={() => (limit += 24)}>Show more</button
      >{/if}
  {:else}
    <p class="mb-3 text-sm">
      Curated AI illustrations by Codex Cryptica. Select a picture to use it.
    </p>
    <IllustrationGrid {search} {busy} {choose} />
  {/if}
</div>
