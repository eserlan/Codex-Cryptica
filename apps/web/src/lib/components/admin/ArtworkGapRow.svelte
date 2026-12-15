<script lang="ts">
  /**
   * Single Missing Gap row with hit badge, cues, identity hints, Studio handoff,
   * and status actions (#5977).
   */
  import type { GapStatus } from "@codex/adventure-artwork-engine/gaps-contract";
  import type { ArtworkGapRow } from "#lib/services/admin/artwork-gaps.js";

  let {
    gap,
    busy = false,
    onopenstudio,
    onstatus,
  }: {
    gap: ArtworkGapRow;
    busy?: boolean;
    onopenstudio: (gap: ArtworkGapRow) => void;
    onstatus: (gap: ArtworkGapRow, nextStatus: GapStatus) => void;
  } = $props();

  const hints = $derived(
    gap.identityHints
      ? Object.entries(gap.identityHints)
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`)
          .join(" · ")
      : "",
  );
</script>

<li
  class="flex flex-col gap-2 rounded border border-theme-border bg-theme-surface p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
  data-testid="gap-row"
>
  <div class="flex flex-col gap-1">
    <div class="flex flex-wrap items-center gap-2">
      <span
        class="rounded bg-theme-primary px-2 py-0.5 font-bold text-theme-on-primary"
      >
        {gap.hits}
        {gap.hits === 1 ? "hit" : "hits"}
      </span>
      <span class="font-bold text-theme-text">
        {gap.type} · {gap.genre} · {gap.outcome}
      </span>
      <span
        class="rounded border border-theme-border px-1.5 py-0.5 text-theme-text"
      >
        {gap.environment} · {gap.status}
      </span>
    </div>

    <div class="flex flex-wrap items-center gap-1">
      {#each gap.requestedCues as cue (cue)}
        <span
          class="rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 font-mono text-theme-text"
        >
          {cue}
        </span>
      {/each}
      {#each gap.demographicCues as demo (demo)}
        <span
          class="rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-theme-text"
        >
          {demo}
        </span>
      {/each}
    </div>

    {#if hints || gap.matchedAssetId}
      <p class="text-theme-text">
        {#if hints}<span>Identity: {hints}</span>{/if}
        {#if hints && gap.matchedAssetId}<span> · </span>{/if}
        {#if gap.matchedAssetId}<span
            >Matched: <code>{gap.matchedAssetId}</code></span
          >{/if}
      </p>
    {/if}
    <p class="text-theme-text">Last seen {gap.lastSeenAt.slice(0, 10)}</p>
  </div>

  <div class="flex flex-wrap items-center gap-1.5">
    <button
      type="button"
      onclick={() => onopenstudio(gap)}
      class="inline-flex items-center gap-1 rounded bg-theme-primary px-3 py-1.5 font-bold text-theme-on-primary hover:underline"
    >
      <span class="icon-[lucide--wand-sparkles] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Generate in Studio
    </button>
    {#if gap.status !== "resolved"}
      <button
        type="button"
        disabled={busy}
        onclick={() => onstatus(gap, "resolved")}
        class="rounded border border-theme-text px-2 py-1 text-theme-text hover:underline disabled:cursor-not-allowed"
      >
        Resolve
      </button>
    {/if}
    {#if gap.status !== "ignored"}
      <button
        type="button"
        disabled={busy}
        onclick={() => onstatus(gap, "ignored")}
        class="rounded border border-theme-text px-2 py-1 text-theme-text hover:underline disabled:cursor-not-allowed"
      >
        Ignore
      </button>
    {/if}
    {#if gap.status !== "open"}
      <button
        type="button"
        disabled={busy}
        onclick={() => onstatus(gap, "open")}
        class="rounded border border-theme-text px-2 py-1 text-theme-text hover:underline disabled:cursor-not-allowed"
      >
        Reopen
      </button>
    {/if}
  </div>
</li>
