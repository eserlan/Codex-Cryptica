<script lang="ts">
  /**
   * LLM visual identity panel, fallback notice, and procedural-vs-enriched
   * prompt comparison for NPC proposals in ArtworkStudio.
   */
  import type {
    NpcVisualIdentity,
    ProposalIdentityContext,
  } from "@codex/adventure-artwork-engine/curation";
  import type { AdminNpcVisualIdentityMeta } from "schema";
  import ArtworkPortraitCompareCard from "./ArtworkPortraitCompareCard.svelte";
  import ArtworkPortraitDirtyBanner from "./ArtworkPortraitDirtyBanner.svelte";
  import ArtworkPortraitRequestedContext from "./ArtworkPortraitRequestedContext.svelte";

  export type StudioIdentityState = "idle" | "loading" | "ready" | "fallback";
  export type StudioPromptMode = "enriched" | "procedural";

  let {
    identityState,
    identity,
    meta,
    identityContext,
    promptMode,
    promptDirty,
    showCompare,
    enrichedPrompt,
    proceduralPrompt,
    disabled = false,
    onnewidentity,
    ontogglecompare,
    onapplymode,
  }: {
    identityState: StudioIdentityState;
    identity: NpcVisualIdentity | null;
    meta: AdminNpcVisualIdentityMeta | null;
    identityContext?: ProposalIdentityContext;
    promptMode: StudioPromptMode;
    promptDirty: boolean;
    showCompare: boolean;
    enrichedPrompt: string;
    proceduralPrompt: string;
    disabled?: boolean;
    onnewidentity: () => void;
    ontogglecompare: () => void;
    onapplymode: (mode: StudioPromptMode) => void;
  } = $props();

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
  class="mt-3 rounded border border-theme-border p-2 text-xs"
  data-testid="portrait-identity"
>
  <div class="flex flex-wrap items-center gap-2">
    <span class="inline-flex items-center gap-1 font-bold text-theme-text">
      <span class="icon-[lucide--user-check] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Identity
    </span>
    {#if identityState === "loading"}
      <span class="text-theme-text">Rolling visual identity…</span>
    {:else if identityState === "ready" && meta?.model}
      <span
        class="rounded border border-theme-border px-1.5 py-0.5 text-theme-text"
      >
        {meta.model}
      </span>
    {:else if identityState === "fallback"}
      <span
        class="inline-flex items-center gap-1 text-theme-text"
        role="status"
      >
        <span
          class="icon-[lucide--alert-triangle] h-3.5 w-3.5"
          aria-hidden="true"
        ></span>
        Procedural fallback ({meta?.fallbackReason ?? "unavailable"})
      </span>
    {/if}

    <div class="ml-auto flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        {disabled}
        class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-0.5 text-xs hover:underline disabled:cursor-not-allowed disabled:border-dashed"
        onclick={onnewidentity}
      >
        <span class="icon-[lucide--dices] h-3 w-3" aria-hidden="true"></span>
        New identity
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-0.5 text-xs hover:underline"
        onclick={ontogglecompare}
      >
        <span class="icon-[lucide--columns-2] h-3 w-3" aria-hidden="true"
        ></span>
        {showCompare ? "Hide compare" : "Compare prompts"}
      </button>
    </div>
  </div>

  <ArtworkPortraitRequestedContext {identityContext} />

  {#if traits.length > 0}
    <div class="mt-2" data-testid="portrait-generated-traits">
      <p class="font-medium text-theme-text">Generated visual traits</p>
      <dl class="mt-1 grid gap-x-3 gap-y-1 sm:grid-cols-2">
        {#each traits as [label, value] (label)}
          <div>
            <dt class="inline font-medium text-theme-text">{label}:</dt>
            <dd class="inline text-theme-text">{value}</dd>
          </div>
        {/each}
      </dl>
    </div>
  {/if}

  {#if promptDirty}
    <ArtworkPortraitDirtyBanner
      hasIdentity={!!identity}
      {showCompare}
      {disabled}
      {onapplymode}
    />
  {/if}

  {#if showCompare}
    <div
      class="mt-2 grid gap-2 border-t border-theme-border pt-2 sm:grid-cols-2"
      data-testid="portrait-prompt-compare"
    >
      <ArtworkPortraitCompareCard
        title="Enriched"
        active={promptMode === "enriched" && !promptDirty}
        buttonLabel="Apply enriched"
        promptText={enrichedPrompt}
        showButton={!!identity}
        {disabled}
        onapply={() => onapplymode("enriched")}
      />
      <ArtworkPortraitCompareCard
        title="Procedural (#5944)"
        active={promptMode === "procedural" && !promptDirty}
        buttonLabel="Use procedural"
        promptText={proceduralPrompt}
        {disabled}
        onapply={() => onapplymode("procedural")}
      />
    </div>
  {/if}
</div>
