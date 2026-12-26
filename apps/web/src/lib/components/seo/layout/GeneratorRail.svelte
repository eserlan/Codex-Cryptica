<script lang="ts">
  import { fade } from "svelte/transition";
  import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
  import type {
    ProvenanceRecord,
    SessionEntity,
  } from "generator-engine/session-hub-helpers";
  import { renderGeneratorLore } from "#lib/components/seo/markdown-renderers.js";
  import type { ParsedAdventureSection } from "../adventure-module-sections.js";
  import ProvenanceBadge from "../ProvenanceBadge.svelte";

  let {
    generatedData,
    lore,
    variant,
    generatorType = undefined,
    provenance,
    onSelectEntity,
  }: {
    generatedData: GeneratorOutput | null;
    lore: string;
    variant: "default" | "names";
    generatorType?: string;
    provenance: ProvenanceRecord | undefined;
    onSelectEntity: (entity: SessionEntity) => void;
  } = $props();

  const isEligibleAdventureRail = $derived(
    variant !== "names" &&
      (generatorType === "adventure-generator" ||
        generatorType === "adventure-idea-generator") &&
      Boolean(lore.trim()),
  );

  type RailAdventureBundle = {
    Component: (typeof import("../AdventureCollapsibleSection.svelte"))["default"];
    isStructured: (markdown: string) => boolean;
    parseRail: (markdown: string) => ParsedAdventureSection[];
  };
  let railAdventureBundle = $state<RailAdventureBundle | null>(null);

  $effect(() => {
    if (!isEligibleAdventureRail) {
      railAdventureBundle = null;
      return;
    }
    if (railAdventureBundle) return;
    let active = true;
    void Promise.all([
      import("../AdventureCollapsibleSection.svelte"),
      import("../adventure-module-sections.js"),
    ])
      .then(([compMod, secMod]) => {
        if (active) {
          railAdventureBundle = {
            Component: compMod.default,
            isStructured: secMod.isStructuredAdventureMarkdown,
            parseRail: secMod.parseAdventureRailSections,
          };
        }
      })
      .catch(() => {
        if (active) railAdventureBundle = null;
      });
    return () => {
      active = false;
    };
  });

  const railAdventureSections = $derived.by(() => {
    if (!isEligibleAdventureRail || !railAdventureBundle) return null;
    if (
      generatedData?.content &&
      !railAdventureBundle.isStructured(generatedData.content)
    ) {
      return null;
    }
    const sections = railAdventureBundle.parseRail(lore);
    return sections.some((section) => section.collapsible) ? sections : null;
  });
  const railClass = $derived(
    `seo-rail seo-md min-w-0 text-lg lg:text-base leading-relaxed text-theme-text/85 ${
      variant === "names" ? "py-2" : ""
    }`,
  );
  const showAdventureRail = $derived(
    Boolean(railAdventureSections && railAdventureBundle),
  );
  const railSections = $derived(railAdventureSections ?? []);
  const activeProvenance = $derived(generatedData ? provenance : undefined);
</script>

<!-- Mobile label — hidden on lg where the sticky card makes the context clear -->
<p
  class="lg:hidden text-base font-bold uppercase tracking-widest font-header text-theme-text mb-2"
>
  GM Reference
</p>
<div class="sticky top-24 flex min-w-0 flex-col gap-6">
  <div
    class="min-w-0 p-4 md:p-5 bg-theme-surface/50 border border-theme-border/50 rounded-2xl shadow-sm backdrop-blur-sm"
  >
    {#if generatedData}
      <div in:fade={{ duration: 250 }} class={railClass}>
        {#if showAdventureRail}
          {@const Collapsible = railAdventureBundle!.Component}
          <div class="space-y-3" data-testid="adventure-rail-sections">
            {#each railSections as section (section.id)}
              {#if section.collapsible}
                <Collapsible
                  id={`rail-${section.id}`}
                  heading={section.heading}
                  itemCount={section.itemCount}
                  resetKey={lore}
                  variant="rail"
                >
                  <div>
                    {@html renderGeneratorLore(section.body, variant)}
                  </div>
                </Collapsible>
              {:else}
                <div>
                  {@html renderGeneratorLore(section.markdown, variant)}
                </div>
              {/if}
            {/each}
          </div>
        {:else}
          {@html renderGeneratorLore(lore, variant)}
        {/if}
      </div>
    {:else}
      <div class="flex flex-col items-center text-center text-theme-text py-8">
        <span aria-hidden="true" class="icon-[lucide--scroll] w-8 h-8 mb-3"
        ></span>
        <p class="text-sm uppercase tracking-widest font-header">
          At the Table
        </p>
        <p class="text-base mt-2 leading-relaxed">
          GM utility details appear here after generation.
        </p>
      </div>
    {/if}
    {#if activeProvenance}
      <div class="seo-rail seo-md">
        <ProvenanceBadge record={activeProvenance} onSelect={onSelectEntity} />
      </div>
    {/if}
  </div>
</div>

<style>
  .seo-md :global(h2) {
    font-family: var(--font-header);
    font-weight: 700;
    font-size: 1.125rem;
    margin: 1.5rem 0 0.75rem;
    border-bottom: 1px solid
      color-mix(in srgb, var(--color-border) 40%, transparent);
    padding-bottom: 0.25rem;
  }
  /* Desaturated heading — primary actions keep saturated red (#1272) */
  .seo-md :global(h3) {
    font-family: var(--font-header);
    font-weight: 700;
    font-size: 1rem;
    margin: 1rem 0 0.5rem;
    color: color-mix(in srgb, var(--color-primary) 65%, var(--color-text));
  }
  .seo-md :global(ul) {
    list-style: disc;
    margin-left: 1rem;
  }
  .seo-md :global(p) {
    margin-bottom: 0.75rem;
  }
  .seo-md :global(.seo-label) {
    text-shadow: 0 0 10px
      color-mix(in srgb, var(--color-primary) 70%, transparent);
    filter: brightness(1.2);
  }
  /* Rail stat block — compact heading scale, muted palette (#1276) */
  .seo-rail.seo-md :global(.seo-label) {
    color: color-mix(in srgb, var(--color-primary) 42%, var(--color-text));
    text-shadow: none;
    filter: none;
    font-size: 0.875rem;
  }
  .seo-rail.seo-md :global(h3) {
    font-size: 0.875rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: color-mix(in srgb, var(--color-text) 82%, transparent);
    margin: 0.875rem 0 0.375rem;
    border-bottom: none;
  }
  .seo-rail.seo-md :global(h2) {
    font-size: 1rem;
    border-bottom: 1px solid
      color-mix(in srgb, var(--color-border) 30%, transparent);
    margin: 1rem 0 0.5rem;
    color: color-mix(in srgb, var(--color-text) 88%, transparent);
  }
  .seo-rail.seo-md :global(strong) {
    color: color-mix(in srgb, var(--color-text) 92%, transparent);
  }
  /* Match the long-form reading size on phones, without enlarging the desktop rail. */
  @media (max-width: 1023px) {
    .seo-rail.seo-md :global(.seo-label) {
      font-size: 1rem;
    }
    .seo-rail.seo-md :global(h3) {
      font-size: 1.125rem;
    }
    .seo-rail.seo-md :global(h2) {
      font-size: 1.25rem;
    }
  }
</style>
