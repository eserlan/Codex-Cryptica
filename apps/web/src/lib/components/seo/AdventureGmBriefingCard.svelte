<script lang="ts">
  import { renderGeneratorMarkdown } from "./markdown-renderers.js";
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
    onToggle: () => void;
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
  const copyIcon = $derived(
    copied ? "icon-[lucide--check]" : "icon-[lucide--copy]",
  );
  const copyLabel = $derived(copied ? "Copied" : "Copy MD");
</script>

{#if entries.length > 0}
  <section
    aria-label="GM Briefing"
    data-testid="adventure-gm-briefing-card"
    class="rounded-2xl border border-theme-primary/40 bg-theme-primary/5 p-4 md:p-5"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3
        class="flex items-center gap-2 font-header text-base font-bold text-theme-text md:text-lg"
      >
        <span
          class="icon-[lucide--shield-alert] h-4 w-4 shrink-0 text-theme-text"
          aria-hidden="true"
        ></span>
        GM Briefing
      </h3>
      <div class="flex flex-wrap items-center gap-2">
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
        {#if canCopy}
          <button
            type="button"
            onclick={() => onCopySection?.(sectionId, markdownForCopy ?? "")}
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-theme-text/75 bg-theme-surface px-2.5 py-1 text-nano font-bold uppercase tracking-wider text-theme-text transition-colors hover:bg-theme-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
            aria-label="Copy GM Briefing as Markdown"
            title="Copy this section as Markdown"
          >
            <span class="{copyIcon} h-3.5 w-3.5" aria-hidden="true"></span>
            {copyLabel}
          </button>
        {/if}
      </div>
    </div>

    <p class="mt-2 text-xs leading-relaxed text-theme-text">
      {ADVENTURE_SPOILER_COPY.toggleHelp}
    </p>

    <div id={contentId}>
      {#if hidden}
        <p
          data-testid="gm-briefing-shielded"
          class="mt-3 rounded-xl border border-theme-border/60 bg-theme-surface/70 px-3 py-2 text-sm text-theme-text"
        >
          GM Briefing and NPC secrets are hidden from view. Select "{ADVENTURE_SPOILER_COPY.toggleShow}"
          to reveal them.
        </p>
      {:else}
        <div class="mt-4 space-y-3">
          {#each entries as entry (entry.label)}
            <div
              class="rounded-xl border border-theme-border/60 bg-theme-surface/70 p-3"
            >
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
