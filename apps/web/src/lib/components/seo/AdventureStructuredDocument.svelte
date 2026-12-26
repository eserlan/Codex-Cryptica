<script lang="ts">
  import { renderGeneratorMarkdown } from "./markdown-renderers.js";
  import {
    hideNpcSecretsFromMarkdown,
    parseAdventureModuleSections,
    type ParsedAdventureSection,
  } from "./adventure-module-sections.js";
  import AdventureGmBriefingCard from "./AdventureGmBriefingCard.svelte";
  import AdventureCopyButton from "./AdventureCopyButton.svelte";
  import AdventureCollapsibleSection from "./AdventureCollapsibleSection.svelte";
  import AdventureCardList from "./AdventureCardList.svelte";
  import type {
    AdventureCardHandoffPayload,
    AdventureHandoffSource,
  } from "./adventure-card-handoffs.js";

  let {
    markdown,
    resultKey,
    variant = "default",
    copiedSectionId = null,
    onCopySection,
    stripRenderedTables,
    handoffSource = undefined,
    onCardHandoff = undefined,
    buildCardHandoffHref = undefined,
    showSpoilerToggle = true,
  }: {
    markdown: string;
    resultKey?: unknown;
    variant?: "default" | "names";
    copiedSectionId?: string | null;
    onCopySection?: (sectionId: string, markdown: string) => void;
    stripRenderedTables?: (body: string) => string;
    handoffSource?: AdventureHandoffSource;
    onCardHandoff?: (payload: AdventureCardHandoffPayload) => void;
    buildCardHandoffHref?: (payload: AdventureCardHandoffPayload) => string;
    /** Off where the page has its own control for all GM material. */
    showSpoilerToggle?: boolean;
  } = $props();

  const resetIdentity = $derived(resultKey ?? markdown);
  let hideGmSpoilers = $state(false);

  $effect(() => {
    void resetIdentity;
    hideGmSpoilers = false;
  });

  const parsed = $derived(parseAdventureModuleSections(markdown));

  function renderSectionHtml(section: ParsedAdventureSection): string {
    let body = section.body;
    if (section.key === "important-npcs" && hideGmSpoilers) {
      body = hideNpcSecretsFromMarkdown(body);
    }
    if (stripRenderedTables) {
      body = stripRenderedTables(body);
    }
    return renderGeneratorMarkdown(body, variant);
  }
</script>

{#snippet openSection(section: ParsedAdventureSection)}
  <article data-testid="adventure-section-{section.id}">
    <div
      class="mb-2 flex items-center justify-between gap-3 border-b border-theme-border/35 pb-2"
    >
      <h3
        class="font-header text-base font-bold text-[color:color-mix(in_srgb,var(--color-primary)_65%,var(--color-text))] md:text-lg"
      >
        {section.heading}
      </h3>
      {#if onCopySection}
        <AdventureCopyButton
          heading={section.heading}
          copied={copiedSectionId === section.id}
          onCopy={() => onCopySection(section.id, section.markdown)}
        />
      {/if}
    </div>
    <div>
      {#if (section.key === "key-locations" || section.key === "important-npcs") && (onCardHandoff || buildCardHandoffHref)}
        <AdventureCardList
          kind={section.key === "key-locations" ? "locations" : "npcs"}
          body={section.body}
          {variant}
          {hideGmSpoilers}
          {stripRenderedTables}
          {handoffSource}
          onHandoff={onCardHandoff}
          buildHandoffHref={buildCardHandoffHref}
        />
      {:else}
        {@html renderSectionHtml(section)}
      {/if}
    </div>
  </article>
{/snippet}

<div class="space-y-5" data-testid="adventure-structured-document">
  {#if parsed.preamble}
    <div>
      {@html renderGeneratorMarkdown(parsed.preamble, variant)}
    </div>
  {/if}

  {#each parsed.setupSections as section (section.id)}
    {@render openSection(section)}
  {/each}

  {#if parsed.gmBriefing}
    <AdventureGmBriefingCard
      body={parsed.gmBriefing.body}
      hidden={hideGmSpoilers}
      onToggle={showSpoilerToggle
        ? () => (hideGmSpoilers = !hideGmSpoilers)
        : undefined}
      sectionId={parsed.gmBriefing.id}
      markdownForCopy={parsed.gmBriefing.markdown}
      copied={copiedSectionId === parsed.gmBriefing.id}
      {onCopySection}
    />
  {/if}

  {#each parsed.bodySections as section (section.id)}
    {#if section.collapsible}
      <AdventureCollapsibleSection
        id={section.id}
        heading={section.heading}
        itemCount={section.itemCount}
        resetKey={resetIdentity}
        markdownForCopy={section.markdown}
        copied={copiedSectionId === section.id}
        {onCopySection}
      >
        <div>
          {@html renderSectionHtml(section)}
        </div>
      </AdventureCollapsibleSection>
    {:else}
      {@render openSection(section)}
    {/if}
  {/each}
</div>
