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

  const cuePills = $derived([
    ...gap.requestedCues.map((cue) => ({
      key: `req:${cue}`,
      text: cue,
      mono: true,
    })),
    ...gap.demographicCues.map((demo) => ({
      key: `demo:${demo}`,
      text: demo,
      mono: false,
    })),
    ...(gap.featureCues ?? []).map((cue) => ({
      key: `feature:${cue}`,
      text: `feature: ${cue}`,
      mono: false,
    })),
    ...(gap.settingCues ?? []).map((cue) => ({
      key: `setting:${cue}`,
      text: `setting: ${cue}`,
      mono: false,
    })),
    ...(gap.moodCues ?? []).map((cue) => ({
      key: `mood:${cue}`,
      text: `mood: ${cue}`,
      mono: false,
    })),
    ...(gap.timeCues ?? []).map((cue) => ({
      key: `time:${cue}`,
      text: `time: ${cue}`,
      mono: false,
    })),
  ]);

  const STATUS_OPTIONS: readonly { status: GapStatus; label: string }[] = [
    { status: "resolved", label: "Resolve" },
    { status: "ignored", label: "Ignore" },
    { status: "open", label: "Reopen" },
  ];
  const statusActions = $derived(
    STATUS_OPTIONS.filter((opt) => opt.status !== gap.status),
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
      {#each cuePills as pill (pill.key)}
        <span
          class="rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-theme-text {pill.mono
            ? 'font-mono'
            : ''}"
        >
          {pill.text}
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
    {#each statusActions as action (action.status)}
      <button
        type="button"
        disabled={busy}
        onclick={() => onstatus(gap, action.status)}
        class="rounded border border-theme-text px-2 py-1 text-theme-text hover:underline disabled:cursor-not-allowed"
      >
        {action.label}
      </button>
    {/each}
  </div>
</li>
