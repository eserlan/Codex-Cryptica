<script lang="ts">
  import { renderGeneratorMarkdown } from "./markdown-renderers.js";
  import AdventureCopyButton from "./AdventureCopyButton.svelte";
  import {
    ADVENTURE_SPOILER_COPY,
    splitGmBriefingForDisplay,
  } from "./adventure-module-sections.js";

  let {
    body,
    hidden,
    onToggle,
    sectionId = "gm-briefing",
    markdownForCopy,
    copied = false,
    onCopySection,
  }: {
    body: string;
    hidden: boolean;
    /** Left out where the page has its own control for all GM material. */
    onToggle?: () => void;
    sectionId?: string;
    markdownForCopy?: string;
    copied?: boolean;
    onCopySection?: (sectionId: string, markdown: string) => void;
  } = $props();

  const contentId = $derived(`adventure-${sectionId}-content`);
  const fields = $derived(splitGmBriefingForDisplay(body));
  const entries = $derived(
    [
      fields.gmNote ? { label: "GM Note", value: fields.gmNote } : null,
      fields.hiddenTruth
        ? { label: "Hidden Truth", value: fields.hiddenTruth }
        : null,
      fields.villainMotive
        ? { label: "Villain Motive", value: fields.villainMotive }
        : null,
      fields.midpointTurn
        ? { label: "Midpoint Turn", value: fields.midpointTurn }
        : null,
      fields.extraNotes
        ? { label: "GM Notes", value: fields.extraNotes }
        : null,
    ].filter((entry): entry is { label: string; value: string } =>
      Boolean(entry),
    ),
  );
  const toggleIcon = $derived(
    hidden ? "icon-[lucide--eye]" : "icon-[lucide--eye-off]",
  );
  const toggleLabel = $derived(
    hidden
      ? ADVENTURE_SPOILER_COPY.toggleShow
      : ADVENTURE_SPOILER_COPY.toggleHide,
  );
  const canCopy = $derived(Boolean(onCopySection && markdownForCopy));
</script>

{#if entries.length > 0}
  <section
    aria-label="GM Briefing"
    data-testid="adventure-gm-briefing-card"
    class="border-l-4 border-theme-primary/60 pl-4"
  >
    <div class="flex items-center justify-between gap-3">
      <h3
        class="flex items-center gap-2 font-header text-base font-bold text-theme-text md:text-lg"
      >
        <span
          class="icon-[lucide--shield-alert] h-4 w-4 shrink-0 text-theme-text"
          aria-hidden="true"
        ></span>
        GM Briefing
      </h3>
      {#if canCopy}
        <AdventureCopyButton
          heading="GM Briefing"
          {copied}
          onCopy={() => onCopySection?.(sectionId, markdownForCopy ?? "")}
        />
      {/if}
    </div>

    {#if onToggle}
      <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <button
          type="button"
          onclick={onToggle}
          aria-expanded={!hidden}
          aria-controls={contentId}
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-1.5 font-header text-xs font-bold uppercase tracking-wider text-theme-text transition-colors hover:bg-theme-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        >
          <span class="{toggleIcon} h-3.5 w-3.5" aria-hidden="true"></span>
          {toggleLabel}
        </button>
        <span class="text-xs leading-relaxed text-theme-text">
          {ADVENTURE_SPOILER_COPY.toggleHelp}
        </span>
      </div>
    {/if}

    <div id={contentId} class="mt-4">
      {#if hidden}
        <p data-testid="gm-briefing-shielded" class="text-sm text-theme-text">
          The briefing and NPC secrets are hidden.
        </p>
      {:else}
        <div class="space-y-4">
          {#each entries as entry (entry.label)}
            <div>
              <p
                class="mb-1 font-header text-xs font-bold uppercase tracking-widest text-theme-text"
              >
                {entry.label}
              </p>
              <div class="seo-md text-base leading-relaxed text-theme-text">
                {@html renderGeneratorMarkdown(entry.value)}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </section>
{/if}
