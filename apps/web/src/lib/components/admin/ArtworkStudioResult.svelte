<script lang="ts">
  /** Published variant links and catalogue draft status inside ArtworkStudio. */
  import type { PublishedVariant } from "#lib/services/admin/artwork-curation.js";

  let {
    done,
    added,
    adding,
    addError,
    onretry,
  }: {
    done: Record<"preview" | "display", PublishedVariant>;
    added: boolean;
    adding: boolean;
    addError: string;
    onretry: () => void;
  } = $props();
</script>

<ul class="mt-3 text-xs" data-testid="artwork-links">
  {#each ["display", "preview"] as const as name (name)}
    <li>
      <a
        href={done[name].url}
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1 break-all underline"
      >
        <span class="icon-[lucide--external-link] h-3 w-3" aria-hidden="true"
        ></span>
        {done[name].url}
      </a>
      {done[name].existed ? " (already there)" : ""}
    </li>
  {/each}
</ul>
{#if added}
  <p class="mt-2 text-xs" role="status" data-testid="catalogue-added">
    Added to the catalogue draft. Publish a release from Vocabulary → Release to
    ship it, to staging first.
  </p>
{:else if adding}
  <p class="mt-2 text-xs" role="status">Adding to the catalogue draft…</p>
{:else if addError}
  <div class="mt-2 flex items-center gap-2 text-xs">
    <p role="alert">{addError}</p>
    <button
      type="button"
      class="ml-auto inline-flex items-center gap-1 rounded border border-theme-text px-2 py-0.5 hover:underline"
      onclick={onretry}
    >
      <span class="icon-[lucide--rotate-ccw] h-3 w-3" aria-hidden="true"></span>
      Try again
    </button>
  </div>
{/if}
