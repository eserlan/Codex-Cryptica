<script lang="ts">
  import AdventureStructuredDocument from "#lib/components/seo/AdventureStructuredDocument.svelte";
  import {
    buildAdventureHandoffPath,
    type AdventureCardHandoffPayload,
    type AdventureHandoffSource,
  } from "#lib/components/seo/adventure-card-handoffs.js";
  import {
    ADVENTURE_SPOILER_COPY,
    parseAdventureModuleSections,
    stripRoutesFromObjectiveBody,
  } from "#lib/components/seo/adventure-module-sections.js";
  import { renderGeneratorMarkdown } from "#lib/components/seo/markdown-renderers.js";
  import { basePath } from "#lib/utils/base-path.js";

  let {
    shareId,
    title,
    theme,
    summary,
    content,
  }: {
    shareId: string;
    title?: string;
    theme?: string;
    summary?: string;
    content: string;
  } = $props();

  const cleanBase = basePath();
  let revealed = $state(false);

  $effect(() => {
    void shareId;
    revealed = false;
  });

  const parsed = $derived(parseAdventureModuleSections(content));
  const handoffSource = $derived<AdventureHandoffSource>({
    title: title ?? "",
    summary,
    genre: theme,
  });

  function buildCardHandoffHref(payload: AdventureCardHandoffPayload): string {
    return `${cleanBase}/${buildAdventureHandoffPath(payload)}`;
  }
</script>

<div data-testid="share-adventure-module">
  {#if !revealed}
    <div data-testid="share-adventure-pitch">
      {#if summary}
        <p class="mb-5 text-base italic leading-relaxed text-theme-text">
          {summary}
        </p>
      {/if}

      <div class="space-y-5">
        {#each parsed.setupSections as section (section.id)}
          <article data-testid="share-pitch-{section.id}">
            <h2>{section.heading}</h2>
            <div>
              {@html renderGeneratorMarkdown(
                section.key === "primary-objective"
                  ? stripRoutesFromObjectiveBody(section.body)
                  : section.body,
              )}
            </div>
          </article>
        {/each}
      </div>

      <div
        data-testid="share-spoiler-gate"
        class="mt-6 rounded-2xl border border-theme-primary/40 bg-theme-primary/5 p-5"
      >
        <p class="text-sm leading-relaxed text-theme-text">
          {ADVENTURE_SPOILER_COPY.shareNote}
        </p>
        <button
          type="button"
          onclick={() => (revealed = true)}
          class="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-theme-primary px-4 py-2.5 font-header text-xs font-bold uppercase tracking-wider text-theme-on-primary transition-all hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        >
          <span class="icon-[lucide--eye] h-4 w-4" aria-hidden="true"></span>
          {ADVENTURE_SPOILER_COPY.shareReveal}
        </button>
      </div>
    </div>
  {:else}
    <div data-testid="share-adventure-revealed">
      <div
        class="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-theme-border/60 bg-theme-bg/50 px-3.5 py-2.5"
      >
        <p class="text-xs leading-relaxed text-theme-text">
          {ADVENTURE_SPOILER_COPY.shareNote}
        </p>
        <button
          type="button"
          onclick={() => (revealed = false)}
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-1.5 font-header text-xs font-bold uppercase tracking-wider text-theme-text transition-colors hover:bg-theme-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        >
          <span class="icon-[lucide--eye-off] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          {ADVENTURE_SPOILER_COPY.shareHide}
        </button>
      </div>

      {#if summary}
        <p class="mb-5 text-base italic leading-relaxed text-theme-text">
          {summary}
        </p>
      {/if}

      <AdventureStructuredDocument
        markdown={content}
        resultKey={shareId}
        {handoffSource}
        {buildCardHandoffHref}
      />
    </div>
  {/if}
</div>
