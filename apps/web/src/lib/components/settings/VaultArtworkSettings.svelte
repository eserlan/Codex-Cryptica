<script lang="ts">
  import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { modes, type ArtworkMode } from "#lib/services/library-artwork";
  import VaultArt from "../ui/VaultArt.svelte";
  let saving = $state(false);
  let error = $state(false);
  const record = $derived(vaultRegistry.activeVaultRecord);
  const samples = $derived.by(() => {
    const result = [];
    for (const entity of vault.allEntities ?? []) {
      if (!entity.image && !entity.illustrationId && !entity.silhouette)
        result.push(entity);
      if (result.length === 3) break;
    }
    return result;
  });
  async function save(select: HTMLSelectElement) {
    if (saving || !record) return;
    saving = true;
    error = false;
    try {
      await vaultRegistry.setArtworkMode(select.value as ArtworkMode);
    } catch {
      error = true;
      select.value = record?.artworkMode ?? "illustrations-first";
    } finally {
      saving = false;
    }
  }
</script>

{#if record && !vault.isGuest}
  <section class="space-y-2 text-chrome-text">
    <label class="block text-sm font-bold" for="vault-artwork"
      >Automatic artwork · {record.name}</label
    >
    <select
      id="vault-artwork"
      class="w-full rounded border border-chrome-border bg-chrome-surface p-2"
      disabled={saving}
      value={record.artworkMode ?? "illustrations-first"}
      onchange={(e) => save(e.currentTarget)}
    >
      {#each Object.entries(modes) as [value, label] (value)}<option {value}
          >{label}</option
        >{/each}
    </select>
    <p class="text-xs">
      Applies to this vault on this device. Your own pictures and manual choices
      always win. Illustrations are curated AI artwork. Matching runs locally
      and images load from Codex Cryptica.
    </p>
    {#if error}<p role="alert">Could not save the artwork preference.</p>{/if}
    <div class="flex gap-3">
      {#each samples as item (item.id)}
        <div class="min-w-0 flex-1">
          <span class="relative flex h-16 w-16 items-center justify-center"
            ><VaultArt subject={item} /></span
          >
          <div class="truncate text-xs">{item.title}</div>
        </div>
      {/each}
    </div>
  </section>
{/if}
