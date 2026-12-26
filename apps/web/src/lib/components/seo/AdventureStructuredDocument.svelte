<script lang="ts">
  import { renderGeneratorMarkdown } from "./markdown-renderers.js";
  import {
    hideNpcSecretsFromMarkdown,
    parseAdventureModuleSections,
    type ParsedAdventureSection,
  } from "./adventure-module-sections.js";
  import AdventureGmBriefingCard from "./AdventureGmBriefingCard.svelte";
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
  <article
    data-testid="adventure-section-{section.id}"
    class="group/section rounded-xl border border-transparent transition-colors hover:border-theme-border/35 hover:bg-theme-surface/10"
  >
    <div
      class="mb-2 flex items-center justify-between gap-3 border-b border-theme-border/35 pb-2"
    >
      <h3
        class="font-header text-base font-bold text-[color:color-mix(in_srgb,var(--color-primary)_65%,var(--color-text))] md:text-lg"
      >
        {section.heading}
      </h3>
      {#if onCopySection}
        <button
          type="button"
          onclick={() => onCopySection(section.id, section.markdown)}
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-theme-text/75 bg-theme-surface px-2.5 py-1 text-nano font-bold uppercase tracking-wider text-theme-text opacity-100 transition-all hover:bg-theme-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text md:opacity-0 md:group-hover/section:opacity-100 md:focus-visible:opacity-100"
          aria-label="Copy {section.heading} as Markdown"
          title="Copy this section as Markdown"
        >
          <span
            class={copiedSectionId === section.id
              ? "icon-[lucide--check] h-3.5 w-3.5"
              : "icon-[lucide--copy] h-3.5 w-3.5"}
            aria-hidden="true"
          ></span>
          {copiedSectionId === section.id ? "Copied" : "Copy MD"}
        </button>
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
      onToggle={() => (hideGmSpoilers = !hideGmSpoilers)}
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
