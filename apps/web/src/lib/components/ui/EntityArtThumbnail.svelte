<script lang="ts">
  import type { Entity } from "schema";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
  import VaultArt from "./VaultArt.svelte";
  let { entity, icon }: { entity: Entity; icon: string } = $props();
  let url = $state("");
  $effect(() => {
    const path = entity.thumbnail || entity.image;
    if (!path?.startsWith("images/")) {
      url = "";
      return;
    }
    url = "";

    let stale = false;
    void vault
      .resolveImageUrl(path)
      .then((value) => {
        if (!stale) url = value || "";
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  });
</script>

<span class="relative inline-flex h-6 w-6 shrink-0 items-center justify-center">
  {#if url}
    <img
      src={url}
      alt=""
      class="h-full w-full rounded object-cover"
      loading="lazy"
      onerror={() => (url = "")}
    />
  {:else if entity.illustrationId || entity.silhouette || vaultRegistry.activeVaultRecord?.artworkMode}
    <VaultArt subject={entity} {icon} />
  {:else}
    <span class="{icon} h-4 w-4" aria-hidden="true"></span>
  {/if}
</span>
