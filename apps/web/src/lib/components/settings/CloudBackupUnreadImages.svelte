<script lang="ts">
  /** Names the entries and maps whose images the last full save could not read. */
  import type { UnreadImageOwner } from "#lib/services/cloud-backup-unread-images.js";

  let { owners }: { owners: UnreadImageOwner[] } = $props();
</script>

{#if owners.length > 0}
  <section
    aria-label="Images that could not be read"
    class="border border-theme-border p-3 text-sm text-theme-text"
  >
    <p>
      The last save could not read these images on this device. Add an image
      again, then save to the cloud.
    </p>
    {#if owners.some((owner) => owner.kind !== "entry")}
      <p class="mt-2">
        Keep the maps listed here. Deleting a map also deletes its pins and fog.
      </p>
    {/if}
    <ul class="mt-2 max-h-48 list-disc overflow-y-auto pl-5">
      {#each owners as owner (`${owner.kind}:${owner.id}`)}
        <li class="break-words">
          <strong>{owner.name}</strong> ({owner.kind}):
          {owner.kept
            ? "an earlier copy is still in the backup"
            : "not in the backup"}
        </li>
      {/each}
    </ul>
  </section>
{/if}
