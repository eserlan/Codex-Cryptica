<script lang="ts">
  /**
   * Non-blocking NPC composition & optional AI visual-identity enrichment
   * drawer inside ArtworkStudioView (#5977).
   */
  import type {
    NpcVisualIdentity,
    PortraitCompositionChip,
  } from "@codex/adventure-artwork-engine/curation";
  import type {
    AdminNpcVisualIdentityMeta,
    ProposalIdentityContextData,
  } from "schema";

  export type StudioIdentityState = "idle" | "loading" | "ready" | "fallback";

  let {
    chips,
    identityState,
    identity,
    meta,
    identityContext,
    disabled = false,
    onvary,
    onenrich,
  }: {
    chips: readonly PortraitCompositionChip[];
    identityState: StudioIdentityState;
    identity: NpcVisualIdentity | null;
    meta: AdminNpcVisualIdentityMeta | null;
    identityContext?: ProposalIdentityContextData;
    disabled?: boolean;
    onvary: () => void;
    onenrich: () => void;
  } = $props();

  const contextItems = $derived.by(() => {
    if (!identityContext) return [] as { label: string; value: string }[];
    const items: { label: string; value: string }[] = [];
    const { facets } = identityContext;
    if (facets.nationality.values.length) {
      items.push({
        label: "Nationality",
        value: facets.nationality.values.join(", "),
      });
    }
    if (facets.culturalHeritage.values.length) {
      items.push({
        label: "Heritage",
        value: facets.culturalHeritage.values.join(", "),
      });
    }
    if (facets.complexion.value) {
      items.push({ label: "Complexion", value: facets.complexion.value });
    }
    if (facets.hairColour.values.length) {
      items.push({
        label: "Hair colour",
        value: facets.hairColour.values.join(", "),
      });
    }
    if (facets.hairTexture.value) {
      items.push({ label: "Hair texture", value: facets.hairTexture.value });
    }
    return items;
  });

  const fallbackNotice = $derived.by(() => {
    const base = `Procedural fallback (${meta?.fallbackReason ?? "unavailable"})`;
    const details = meta?.fallbackDetails?.join("; ");
    return details ? `${base}: ${details}` : base;
  });

  const traits = $derived(
    identity
      ? [
          ["Age", identity.apparentAge],
          ["Presentation", identity.presentation],
          ["Build", identity.physique],
          ...(identity.speciesTraits
            ? [["Species", identity.speciesTraits]]
            : []),
          ["Face", identity.faceMorphology],
          ["Hair & grooming", identity.hairAndGrooming],
          ["Complexion & marks", identity.complexionAndMarks],
          ["Attire & gear", identity.attireAndAccessories],
        ]
      : [],
  );
</script>

<div
  class="flex flex-col gap-2 rounded border border-theme-border bg-theme-surface p-3 text-xs"
  data-testid="studio-identity-drawer"
>
  <div class="flex flex-wrap items-center gap-2">
    <span class="inline-flex items-center gap-1 font-bold text-theme-text">
      <span class="icon-[lucide--sparkles] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      NPC Composition & Identity
    </span>

    {#if identityState === "loading"}
      <span class="text-theme-text">Enriching identity…</span>
    {:else if identityState === "ready" && meta?.model}
      <span
        class="rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-theme-text"
      >
        {meta.model}
      </span>
    {:else if identityState === "fallback"}
      <span class="text-theme-text" role="status">{fallbackNotice}</span>
    {/if}

    <div class="ml-auto flex flex-wrap gap-1.5">
      <button
        type="button"
        {disabled}
        onclick={onvary}
        class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 text-theme-text hover:underline disabled:cursor-not-allowed"
      >
        <span class="icon-[lucide--shuffle] h-3 w-3" aria-hidden="true"></span>
        Vary composition
      </button>
      <button
        type="button"
        disabled={disabled || identityState === "loading"}
        onclick={onenrich}
        class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 font-bold text-theme-text hover:underline disabled:cursor-not-allowed"
      >
        <span class="icon-[lucide--dices] h-3 w-3" aria-hidden="true"></span>
        {identity ? "New identity" : "Enrich with AI"}
      </button>
    </div>
  </div>

  {#if contextItems.length > 0}
    <div class="flex flex-wrap gap-1.5">
      {#each contextItems as item (item.label)}
        <span
          class="rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-theme-text"
        >
          {item.label}: <strong>{item.value}</strong>
        </span>
      {/each}
    </div>
  {/if}

  <ul class="flex flex-wrap gap-1.5" aria-label="Composition axes">
    {#each chips as chip (chip.axis)}
      <li
        class="rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-theme-text"
      >
        {chip.axisLabel}: <strong>{chip.label}</strong>
      </li>
    {/each}
  </ul>

  {#if traits.length > 0}
    <dl
      class="grid gap-x-3 gap-y-1 border-t border-theme-border pt-2 sm:grid-cols-2"
    >
      {#each traits as [label, value] (label)}
        <div>
          <dt class="inline font-bold text-theme-text">{label}:</dt>
          <dd class="inline text-theme-text">{value}</dd>
        </div>
      {/each}
    </dl>
  {/if}
</div>
