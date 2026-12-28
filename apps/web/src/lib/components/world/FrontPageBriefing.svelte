<script lang="ts">
  import { onDestroy } from "svelte";
  import ArticleRenderer from "#lib/components/blog/ArticleRenderer.svelte";
  import FrontPageBriefingPrompt from "./FrontPageBriefingPrompt.svelte";

  let {
    draftDescription = $bindable(),
    isEditingBriefing,
    isDraftDirty,
    hasBriefing,
    isSaving = false,
    isRevising = false,
    isReadOnly = false,
    aiDisabled = false,
    onSave,
    onCancel,
    onGenerate,
    onEdit,
    onDraftChange,
  }: {
    draftDescription: string;
    isEditingBriefing: boolean;
    isDraftDirty: boolean;
    hasBriefing: boolean;
    isSaving?: boolean;
    isRevising?: boolean;
    isReadOnly?: boolean;
    aiDisabled?: boolean;
    onSave: () => Promise<void>;
    onCancel: () => void;
    onGenerate: () => Promise<void>;
    onEdit: () => void;
    onDraftChange: (value: string) => void;
  } = $props();

  let briefingTextarea = $state<HTMLTextAreaElement | null>(null);
  let isBriefingExpanded = $state(false);
  let briefingHoverTimer: ReturnType<typeof setTimeout> | null = null;

  const previewMaxHeightClass = $derived(
    isBriefingExpanded ? "max-h-[48rem]" : "max-h-[14rem]",
  );
  const showGenerateAction = $derived(!isReadOnly && !aiDisabled);
  const showGradientFade = $derived(hasBriefing && !isBriefingExpanded);
  const showEditFooter = $derived(isEditingBriefing && !isReadOnly);
  const showCompactPrompt = $derived(
    !hasBriefing && !isEditingBriefing && !isReadOnly,
  );
  const showBriefingCard = $derived(hasBriefing || isEditingBriefing);
  const generateIconClass = $derived(
    isRevising
      ? "icon-[lucide--loader-2] h-4 w-4 animate-spin"
      : "icon-[lucide--sparkles] h-4 w-4",
  );

  const clearBriefingHoverTimer = () => {
    if (briefingHoverTimer) {
      clearTimeout(briefingHoverTimer);
      briefingHoverTimer = null;
    }
  };

  const beginBriefingPreviewHover = () => {
    if (!hasBriefing || isEditingBriefing) return;
    clearBriefingHoverTimer();
    briefingHoverTimer = setTimeout(() => {
      isBriefingExpanded = true;
      briefingHoverTimer = null;
    }, 800);
  };

  const endBriefingPreviewHover = () => {
    clearBriefingHoverTimer();
    isBriefingExpanded = false;
  };

  onDestroy(clearBriefingHoverTimer);

  $effect(() => {
    if (!hasBriefing || isEditingBriefing) {
      isBriefingExpanded = false;
    }
  });

  $effect(() => {
    if (!briefingTextarea || (!isEditingBriefing && hasBriefing)) return;

    briefingTextarea.style.height = "auto";
    briefingTextarea.style.height = `${briefingTextarea.scrollHeight}px`;
  });
</script>

{#if showCompactPrompt}
  <FrontPageBriefingPrompt
    {showGenerateAction}
    {isSaving}
    {isRevising}
    {onEdit}
    {onGenerate}
  />
{:else if showBriefingCard}
  <section
    data-testid="briefing-content-section"
    class="flex flex-col overflow-hidden rounded-3xl border border-theme-border bg-theme-surface/80 max-md:panel-flat"
  >
    <div
      class={[
        "relative overflow-hidden md:bg-theme-bg/80",
        isEditingBriefing &&
          "max-md:rounded-2xl max-md:border max-md:border-theme-border max-md:bg-theme-bg/80",
      ]}
    >
      {#if isEditingBriefing}
        <textarea
          bind:this={briefingTextarea}
          bind:value={draftDescription}
          oninput={() => onDraftChange(draftDescription)}
          rows="1"
          class="min-h-[12rem] w-full resize-none border-0 bg-transparent px-5 py-5 pb-16 text-sm leading-relaxed text-theme-text placeholder:text-theme-muted/60 focus:outline-none sm:px-6 sm:py-6 sm:text-base overflow-hidden"
          placeholder="Write a short world briefing…"></textarea>
      {:else}
        <div class="relative w-full md:px-6 md:py-6">
          <div
            data-testid="briefing-preview"
            role="region"
            aria-label="World briefing preview"
            class={`relative flex-1 overflow-hidden prose prose-invert max-w-none prose-p:my-0 prose-p:leading-relaxed prose-ul:my-4 prose-ul:list-disc prose-ul:pl-5 prose-li:my-1 prose-li:marker:text-theme-primary prose-strong:text-theme-primary prose-a:text-theme-primary transition-[max-height] duration-300 ease-out ${previewMaxHeightClass} ${showGradientFade ? "max-md:[mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)] max-md:pb-6" : ""}`}
            onmouseenter={beginBriefingPreviewHover}
            onmouseleave={endBriefingPreviewHover}
            onfocusin={beginBriefingPreviewHover}
            onfocusout={endBriefingPreviewHover}
          >
            <ArticleRenderer content={draftDescription} />
            {#if showGradientFade}
              <div
                class="pointer-events-none max-md:hidden absolute inset-x-0 bottom-0 h-20 bg-gradient-to-b from-transparent to-theme-bg/95"
              ></div>
            {/if}
          </div>
          {#if !isReadOnly}
            <div
              class="flex flex-wrap gap-2 max-md:mt-2 md:absolute md:right-3 md:top-3 md:z-20 md:justify-end md:gap-1"
            >
              <button
                type="button"
                class="touch-target group inline-flex h-8 w-8 items-center justify-center rounded-full border border-theme-text/75 bg-theme-bg/85 text-theme-text backdrop-blur-sm transition-colors hover:border-theme-primary/70 hover:bg-theme-surface"
                onclick={onEdit}
                disabled={isSaving}
                title="Edit briefing"
                aria-label="Edit briefing"
              >
                <span aria-hidden="true" class="icon-[lucide--pencil] h-4 w-4"
                ></span>
              </button>
              {#if showGenerateAction}
                <button
                  type="button"
                  class="touch-target group inline-flex h-8 w-8 items-center justify-center rounded-full border border-theme-text/75 bg-theme-bg text-theme-text backdrop-blur-sm transition-colors hover:bg-theme-surface disabled:cursor-not-allowed"
                  onclick={onGenerate}
                  disabled={isSaving || isRevising}
                  title="Generate briefing"
                  aria-label="Generate briefing"
                  aria-busy={isRevising}
                >
                  <span aria-hidden="true" class={generateIconClass}></span>
                </button>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>

    {#if showEditFooter}
      <div
        class="flex flex-wrap gap-2 py-4 md:border-t md:border-theme-border/60 md:px-6"
      >
        <button
          type="button"
          class="touch-target rounded-lg bg-theme-primary px-4 py-2 text-xs font-bold uppercase tracking-[0.15em] text-theme-on-primary disabled:cursor-not-allowed"
          onclick={onSave}
          disabled={isSaving || !isDraftDirty}
        >
          Save Briefing
        </button>
        <button
          type="button"
          class="touch-target rounded-lg px-4 py-2 text-xs font-bold uppercase tracking-[0.15em] text-theme-text hover:bg-theme-surface disabled:cursor-not-allowed"
          onclick={onCancel}
          disabled={isSaving}
        >
          Cancel
        </button>
      </div>
    {/if}
  </section>
{/if}
