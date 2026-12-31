<script lang="ts">
  import type { OneShotRegenTarget } from "generator-engine/public-one-shot";
  import type { OneShotAdventure } from "generator-engine/one-shot-types";
  import OneShotPartRow from "#lib/components/seo/OneShotPartRow.svelte";
  import RefineNotice from "#lib/components/seo/RefineNotice.svelte";

  let {
    adventure,
    busyId,
    canUseAI,
    notice,
    warnings,
    onRun,
    onCopyGmSheet,
  }: {
    adventure: OneShotAdventure;
    busyId: string | null;
    canUseAI: boolean;
    notice: string | null;
    warnings: string[];
    onRun: (target: OneShotRegenTarget, instruction?: string) => void;
    onCopyGmSheet: () => void;
  } = $props();

  const labelClass =
    "text-helper font-bold uppercase tracking-wider text-chrome-muted";
  const partButtonClass =
    "flex items-center gap-1.5 rounded-lg border border-chrome-muted bg-chrome-bg px-2.5 py-1 text-helper font-bold uppercase tracking-wider text-chrome-text transition-colors hover:border-chrome-accent hover:bg-chrome-accent hover:text-chrome-on-accent disabled:cursor-not-allowed disabled:opacity-50";
</script>

<section
  class="rounded-lg border border-chrome-border bg-chrome-bg/25 p-3"
  aria-labelledby="one-shot-refine-heading"
  data-testid="one-shot-refine-panel"
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h3 id="one-shot-refine-heading" class={labelClass}>Refine one part</h3>
    <button type="button" class={partButtonClass} onclick={onCopyGmSheet}>
      <span class="icon-[lucide--clipboard-list] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Copy GM sheet
    </button>
  </div>
  <p class="mt-1 text-helper text-chrome-muted">
    Rewrite a single scene or NPC{canUseAI
      ? ", or tell it what to change"
      : ""}. Your central truth, clues, and links stay intact.
  </p>

  <ul class="mt-3 flex flex-col gap-1.5">
    {#each adventure.scenes as scene (scene.id)}
      <OneShotPartRow
        target={{ kind: "scene", id: scene.id }}
        label={`scene ${scene.title}`}
        meta={`${scene.minutes} min · ${scene.essential ? "essential" : "optional"}`}
        {busyId}
        useAI={canUseAI}
        buttonClass={partButtonClass}
        {onRun}
      />
    {/each}
  </ul>

  <ul class="mt-3 flex flex-col gap-1.5 border-t border-chrome-border pt-3">
    {#each adventure.npcs as npc (npc.id)}
      <OneShotPartRow
        target={{ kind: "npc", id: npc.id }}
        label={`NPC ${npc.name}`}
        meta={npc.role}
        {busyId}
        useAI={canUseAI}
        buttonClass={partButtonClass}
        {onRun}
      />
    {/each}
  </ul>

  <RefineNotice {notice} {warnings} />
</section>
