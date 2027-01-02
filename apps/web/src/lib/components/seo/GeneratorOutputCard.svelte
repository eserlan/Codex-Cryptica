<script lang="ts">
  import { fade } from "svelte/transition";
  import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
  import { renderGeneratorMarkdown } from "#lib/components/seo/markdown-renderers.js";
  import type { MarkdownSectionForCopy } from "#lib/components/seo/markdown-sections.js";
  import type {
    AdventureCardHandoffPayload,
    AdventureHandoffSource,
  } from "./adventure-card-handoffs.js";
  import type { OneShotProgressStep } from "generator-engine/one-shot-staged";
  import type { SessionEntity } from "generator-engine/session-hub-helpers";
  import { resolveGeneratorEmptyState } from "./generator-empty-state.js";
  import SessionHubWidget from "./SessionHubWidget.svelte";
  import GeneratorAiNotice, { hasAiNotice } from "./GeneratorAiNotice.svelte";
  import GenerationProgressList from "./GenerationProgressList.svelte";
  import GeneratorMechanicsPreview from "#lib/components/generators/GeneratorMechanicsPreview.svelte";
  import {
    isFactionDraft,
    isFactionRosterDraft,
  } from "#lib/services/seo/generator-handoffs.js";
  import {
    isMonsterLabsHandoffEligibleType,
    isMonsterLabsItemEligibleType,
  } from "#lib/services/seo/monsterlabs-handoff.js";
  import ShareButton from "#lib/components/ShareButton.svelte";
  import { buildMysteryPlayerHandout } from "./generator-copy";
  import { pointCrawlHeading } from "./point-crawl-heading.js";
  import GeneratorContinuationCallout from "./GeneratorContinuationCallout.svelte";
  import "./seo-markdown.css";
  import {
    getGeneratorContinuationConfig,
    shouldShowGeneratorContinuation,
  } from "./generator-continuation";
  import { createCtaImpressionGuard } from "#lib/actions/observeCtaImpression.js";
  import {
    trackPublicGeneratorCtaImpression,
    type PublicGeneratorCtaImpressionInput,
    type PublicGeneratorCtaMetadata,
  } from "#lib/services/analytics/zaraz-analytics.js";

  const HIDDEN_TAGS = new Set([
    "imported-draft",
    "faction-generator",
    "rpg-faction",
    "rpg-npc",
    "npc-generator",
    "rpg-settlement",
    "settlement-generator",
    "rpg-item",
    "item-generator",
    "rpg-quest",
    "quest-generator",
    "rpg-names",
    "fantasy-name",
    "name-generator",
  ]);

  let {
    generatedData,
    aiFallbackDismissed,
    isBusy,
    isGenerationInProgress = isBusy,
    isExampleDraft,
    generatorType = undefined,
    canFollowUp = false,
    resultVersion = undefined,
    saveError = null,
    isSaving = false,
    generatedSingular,
    variant,
    worldTheme,
    documentContent,
    documentSections,
    copied,
    copiedSectionId,
    contextTrimmed,
    onDismissAiFallback,
    onRetryAi,
    progressSteps = null,
    onSaveToCodex,
    onCtaImpression = trackPublicGeneratorCtaImpression,
    onRefine,
    onCopyMarkdown,
    onCopySection,
    onPrepareShare,
    onShareClicked,
    onShareCompleted,
    onShareLinkCopied,
    onContainerClick,
    onContainerKeydown,
    onSelectHubEntity,
    onSaveHubToCodex,
    onBuildDelveCanvas,
    onBuildAdventureCanvas,
    onGeneratePlotTwist,
    onGenerateRoster,
    onOpenMemberAsCharacter,
    onAdventureCardHandoff,
    onSendToMonsterLabs,
    isSendingToMonsterLabs = false,
  }: {
    generatedData: GeneratorOutput | null;
    aiFallbackDismissed: boolean;
    isBusy: boolean;
    isGenerationInProgress?: boolean;
    isExampleDraft: boolean;
    generatorType?: string;
    canFollowUp?: boolean;
    resultVersion?: number;
    saveError?: string | null;
    isSaving?: boolean;
    generatedSingular: string;
    variant: "default" | "names";
    worldTheme: string;
    documentContent: string;
    documentSections: MarkdownSectionForCopy[];
    copied: boolean;
    copiedSectionId: string | null;
    contextTrimmed: boolean;
    onDismissAiFallback: () => void;
    /** Run the same generation again with AI, from a fallback notice. */
    onRetryAi?: () => void;
    /** Live steps for a staged generation, shown while busy. */
    progressSteps?: OneShotProgressStep[] | null;
    onSaveToCodex: (cta?: PublicGeneratorCtaMetadata) => void;
    onCtaImpression?: (input: PublicGeneratorCtaImpressionInput) => void;
    onRefine?: (data: GeneratorOutput) => void;
    onCopyMarkdown: () => void;
    onCopySection: (sectionId: string, markdown: string) => void;
    onPrepareShare?: (options?: { isPublic?: boolean }) => Promise<{
      url: string;
      title?: string;
      text?: string;
      cleanup?: () => Promise<void>;
    }>;
    onShareClicked?: () => void;
    onShareCompleted?: () => void;
    onShareLinkCopied?: () => void;
    onContainerClick: (event: MouseEvent) => void;
    onContainerKeydown: (event: KeyboardEvent) => void;
    onSelectHubEntity: (entity: SessionEntity) => void;
    onSaveHubToCodex: (entities: SessionEntity[]) => void;
    onBuildDelveCanvas?: (data: GeneratorOutput) => void;
    onBuildAdventureCanvas?: (data: GeneratorOutput) => void;
    onGeneratePlotTwist?: (data: GeneratorOutput) => void;
    onGenerateRoster?: (data: GeneratorOutput) => void;
    onOpenMemberAsCharacter?: (
      section: MarkdownSectionForCopy,
      data: GeneratorOutput,
    ) => void;
    onAdventureCardHandoff?: (payload: AdventureCardHandoffPayload) => void;
    onSendToMonsterLabs?: (data: GeneratorOutput) => void;
    isSendingToMonsterLabs?: boolean;
  } = $props();

  const emptyState = $derived(resolveGeneratorEmptyState(generatorType));

  import type {
    AdventureBadgeView,
    AdventureReplacedTables,
  } from "generator-engine/adventure-scenario-map";
  import { getThemeLoadingMessages } from "generator-engine/loading-messages";

  const ctaImpressionGuard = createCtaImpressionGuard();
  let loadingIndex = $state(0);
  let activeMessages = $derived(getThemeLoadingMessages(worldTheme));
  let isMysteryDraft = $derived(
    generatedData?.labels?.includes("mystery-generator") ?? false,
  );
  let adventureBadgeBundle = $state<{
    Component: (typeof import("./AdventureSummaryBadges.svelte"))["default"];
    badges: AdventureBadgeView;
    strip: (
      markdown: string,
      replaced: Partial<AdventureReplacedTables>,
    ) => string;
  } | null>(null);

  $effect(() => {
    const data = generatedData;
    if (!data?.adventureScenario) {
      adventureBadgeBundle = null;
      return;
    }
    let active = true;
    void Promise.all([
      import("./AdventureSummaryBadges.svelte"),
      import("generator-engine/adventure-scenario-map"),
    ]).then(([comp, mod]) => {
      if (!active) return;
      const badges = mod.buildAdventureBadgeView(data);
      adventureBadgeBundle = badges
        ? {
            Component: comp.default,
            badges,
            strip: mod.stripRenderedAdventureTables,
          }
        : null;
    });
    return () => {
      active = false;
    };
  });
  let continuationConfig = $derived(
    getGeneratorContinuationConfig(generatorType),
  );
  let showContinuationCallout = $derived(
    shouldShowGeneratorContinuation({
      generatorType,
      userGenerationSucceeded: canFollowUp,
      isExampleDraft,
      isBusy: isBusy || isGenerationInProgress,
      variant,
    }),
  );
  let impressionResultIdentity = $derived(resultVersion ?? generatedData);
  let isEligibleAdventureSlug = $derived(
    variant !== "names" &&
      (generatorType === "adventure-generator" ||
        generatorType === "adventure-idea-generator"),
  );
  type AdventureStructuredBundle = {
    Component: (typeof import("./AdventureStructuredDocument.svelte"))["default"];
    isStructured: (markdown: string) => boolean;
    extractHandoffSource: (typeof import("./adventure-card-handoffs.js"))["extractAdventureHandoffSource"];
  };
  let adventureStructuredBundle = $state<AdventureStructuredBundle | null>(
    null,
  );

  $effect(() => {
    if (!isEligibleAdventureSlug) {
      adventureStructuredBundle = null;
      return;
    }
    if (adventureStructuredBundle) return;
    let active = true;
    void Promise.all([
      import("./AdventureStructuredDocument.svelte"),
      import("./adventure-module-sections.js"),
      import("./adventure-card-handoffs.js"),
    ])
      .then(([compMod, secMod, handoffMod]) => {
        if (active) {
          adventureStructuredBundle = {
            Component: compMod.default,
            isStructured: secMod.isStructuredAdventureMarkdown,
            extractHandoffSource: handoffMod.extractAdventureHandoffSource,
          };
        }
      })
      .catch(() => {
        if (active) adventureStructuredBundle = null;
      });
    return () => {
      active = false;
    };
  });

  let isStructuredAdventure = $derived(
    Boolean(
      isEligibleAdventureSlug &&
      adventureStructuredBundle?.isStructured(documentContent),
    ),
  );

  let adventureHandoffSource = $derived<AdventureHandoffSource | undefined>(
    adventureStructuredBundle && onAdventureCardHandoff
      ? adventureStructuredBundle.extractHandoffSource(
          generatedData,
          worldTheme,
        )
      : undefined,
  );

  let stripAdventureTables = $derived(
    adventureBadgeBundle
      ? (body: string) =>
          adventureBadgeBundle!.strip(
            body,
            adventureBadgeBundle!.badges.replacedTables,
          )
      : undefined,
  );

  $effect(() => {
    if (!isBusy) {
      loadingIndex = 0;
      return;
    }
    const interval = setInterval(() => {
      loadingIndex = (loadingIndex + 1) % activeMessages.length;
    }, 4200);
    return () => clearInterval(interval);
  });
</script>

<!-- fallow-ignore-next-line complexity -->
{#if !aiFallbackDismissed && hasAiNotice(generatedData)}
  <div transition:fade={{ duration: 150 }}>
    <GeneratorAiNotice
      data={generatedData!}
      {isBusy}
      onDismiss={onDismissAiFallback}
      onRetry={onRetryAi}
    />
  </div>
{/if}
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  onclick={onContainerClick}
  onkeydown={onContainerKeydown}
  tabindex="-1"
  role="region"
  aria-label="Generated Output Workspace"
  class="relative flex-grow min-w-0 p-4 md:p-8 bg-theme-surface/30 border border-theme-border/60 rounded-2xl shadow-sm flex flex-col min-h-[400px] {isEligibleAdventureSlug
    ? 'max-sm:-mx-4 max-sm:rounded-none max-sm:border-x-0 max-sm:bg-theme-bg/85'
    : ''}"
>
  {#if isBusy}
    <div
      in:fade={{ duration: 150 }}
      class="absolute inset-0 z-10 flex flex-col items-center justify-start pt-12 sm:pt-16 gap-3 bg-theme-bg/70 backdrop-blur-[2px] rounded-2xl"
      role="status"
      aria-live="polite"
    >
      <span
        class="icon-[lucide--loader-2] animate-spin w-10 h-10 text-theme-primary"
        aria-hidden="true"
      ></span>
      {#if progressSteps?.length}
        <p
          class="font-header font-bold uppercase tracking-widest text-xs text-theme-text text-center px-6"
        >
          Building your {generatedSingular.toLowerCase()}
        </p>
        <GenerationProgressList steps={progressSteps} />
      {:else}
        <p
          class="font-header font-bold uppercase tracking-widest text-xs text-theme-text animate-pulse transition-all duration-300 text-center px-6 max-w-md"
        >
          {activeMessages[loadingIndex] ?? `Forging ${generatedSingular}...`}
        </p>
      {/if}
    </div>
  {/if}
  {#if generatedData}
    <div
      in:fade={{ duration: 250 }}
      class="flex flex-col flex-grow transition-opacity duration-300 {isBusy
        ? 'opacity-40'
        : ''}"
    >
      <div class="border-b border-theme-border/60 pb-4 mb-6">
        <div class="flex items-start gap-3 flex-wrap">
          <h2
            class="font-display font-bold text-xl md:text-2xl tracking-wide text-theme-text/95"
          >
            {generatedData.title}
          </h2>
          {#if isExampleDraft}
            <span
              class="mt-1.5 px-2 py-0.5 rounded-full border border-theme-border/70 text-theme-text text-nano font-mono uppercase tracking-wider flex-shrink-0"
            >
              Example
            </span>
          {/if}
        </div>
        {#if generatedData.summary}
          <p class="text-base text-theme-text leading-relaxed mt-2 italic">
            {generatedData.summary}
          </p>
        {/if}
        <div class="flex flex-wrap items-center justify-between gap-2 mt-3">
          {#snippet generatedLabels()}
            <div class="flex flex-wrap gap-1.5">
              {#each (generatedData.labels ?? []).filter((l) => !HIDDEN_TAGS.has(l)) as label (label)}
                <span
                  class="rounded-full border border-theme-border/60 bg-theme-surface/20 px-2.5 py-1 text-sm uppercase tracking-wider font-mono font-bold text-theme-text"
                >
                  {label}
                </span>
              {/each}
            </div>
          {/snippet}
          {@render generatedLabels()}
          {#snippet draftActions()}
            <div
              class="flex flex-wrap items-center overflow-hidden rounded-lg border border-theme-primary/25 bg-theme-bg/35 shadow-sm"
              aria-label="Draft actions"
            >
              {#if variant !== "names" && !showContinuationCallout}
                <button
                  type="button"
                  onclick={() =>
                    onSaveToCodex({
                      placement: "draft_actions",
                      variant: "inline_save",
                    })}
                  disabled={isGenerationInProgress || isSaving}
                  aria-busy={isSaving}
                  class="px-4 py-2 bg-theme-primary text-theme-on-primary font-bold uppercase font-header tracking-wider text-micro hover:brightness-110 transition-all"
                  id="save-to-codex-btn"
                  title="Import this draft into your local Codex Cryptica vault"
                >
                  Save to Codex
                </button>
              {/if}
              {#if onRefine && generatedData}
                <button
                  type="button"
                  onclick={() => onRefine(generatedData!)}
                  class="border-l border-theme-primary/25 bg-theme-primary/10 px-4 py-2 text-micro font-bold uppercase font-header tracking-wider text-theme-text transition-all hover:bg-theme-primary/20 flex items-center gap-1.5"
                  id="refine-draft-btn"
                  title="Refine this draft with an instruction"
                >
                  <span
                    class="icon-[lucide--wand-sparkles] h-3.5 w-3.5"
                    aria-hidden="true"
                  ></span>
                  Refine
                </button>
              {/if}
              {#if ((generatedData?.kind as string) === "dungeon" || generatedData?.labels?.includes("dungeon")) && onBuildDelveCanvas}
                <button
                  type="button"
                  onclick={() => onBuildDelveCanvas(generatedData!)}
                  class="px-4 py-2 border-l border-theme-primary/25 bg-theme-primary/10 text-theme-text font-bold uppercase font-header tracking-wider text-micro hover:bg-theme-primary/20 transition-all flex items-center gap-1.5"
                  id="build-delve-canvas-btn"
                  title="Build and open an interactive Delve Canvas for this dungeon"
                >
                  <span
                    class="icon-[lucide--map] w-3.5 h-3.5"
                    aria-hidden="true"
                  ></span>
                  Build Delve Canvas
                </button>
              {/if}
              {#if ((generatedData?.kind as string) === "adventure" || (generatedData?.kind as string) === "event" || generatedData?.labels?.includes("adventure")) && onBuildAdventureCanvas}
                <button
                  type="button"
                  onclick={() => onBuildAdventureCanvas(generatedData!)}
                  class="px-4 py-2 border-l border-theme-primary/25 bg-theme-primary/10 text-theme-text font-bold uppercase font-header tracking-wider text-micro hover:bg-theme-primary/20 transition-all flex items-center gap-1.5"
                  id="build-adventure-canvas-btn"
                  title="Build and open an interactive Adventure Canvas for this scenario"
                >
                  <span
                    class="icon-[lucide--map] w-3.5 h-3.5"
                    aria-hidden="true"
                  ></span>
                  Open Adventure Canvas
                </button>
              {/if}
              {#if onGeneratePlotTwist}
                <button
                  type="button"
                  onclick={() => onGeneratePlotTwist(generatedData!)}
                  class="border-l border-theme-primary/25 bg-theme-primary/10 px-4 py-2 text-micro font-bold uppercase tracking-wider text-theme-text transition-all hover:bg-theme-primary/20"
                  id="generate-plot-twist-btn"
                  title="Generate a Plot Twist from this draft"
                >
                  <span
                    aria-hidden="true"
                    class="icon-[lucide--shuffle] mr-1.5 inline-block h-3.5 w-3.5 align-[-0.15em]"
                  ></span>
                  Generate Plot Twist
                </button>
              {/if}
              {#if onGenerateRoster && isFactionDraft(generatedData?.labels)}
                <button
                  type="button"
                  onclick={() => onGenerateRoster(generatedData!)}
                  class="border-l border-theme-primary/25 bg-theme-primary/10 px-4 py-2 text-micro font-bold uppercase tracking-wider text-theme-text transition-all hover:bg-theme-primary/20 flex items-center gap-1.5"
                  id="generate-roster-btn"
                  title="Generate notable members of this faction"
                >
                  <span
                    class="icon-[lucide--users-round] w-3.5 h-3.5"
                    aria-hidden="true"
                  ></span>
                  Generate Roster
                </button>
              {/if}
              {#if onSendToMonsterLabs && isMonsterLabsHandoffEligibleType(generatedData?.type)}
                {@const isItem = isMonsterLabsItemEligibleType(
                  generatedData?.type,
                )}
                <button
                  type="button"
                  onclick={() => onSendToMonsterLabs(generatedData!)}
                  disabled={isSendingToMonsterLabs}
                  aria-busy={isSendingToMonsterLabs}
                  class="px-4 py-2 border-l border-theme-primary/25 bg-theme-primary/10 text-theme-text font-bold uppercase font-header tracking-wider text-micro hover:bg-theme-primary/20 transition-all flex items-center gap-1.5 disabled:opacity-50"
                  id="send-to-monsterlabs-btn"
                  title="Create a D&D {isItem
                    ? 'magic item'
                    : 'monster'} from this draft in MonsterLabs (opens in a new tab)"
                >
                  <span
                    class="{isSendingToMonsterLabs
                      ? 'icon-[lucide--loader-2] animate-spin'
                      : 'icon-[lucide--external-link]'} w-3.5 h-3.5"
                    aria-hidden="true"
                  ></span>
                  {isSendingToMonsterLabs
                    ? "Sending…"
                    : `Create D&D ${isItem ? "Magic Item" : "Monster"}`}
                </button>
              {/if}
              <button
                type="button"
                onclick={onCopyMarkdown}
                class="px-4 py-2 border-l border-theme-primary/25 bg-theme-surface/35 text-theme-text/85 font-bold uppercase font-header tracking-wider text-micro hover:bg-theme-surface/70 hover:text-theme-primary transition-all flex items-center gap-1.5"
                id="copy-markdown-btn"
                title={isMysteryDraft
                  ? "Copy the complete GM case file as markdown"
                  : "Copy this draft as markdown to your clipboard"}
              >
                <span class="icon-[lucide--copy] w-3.5 h-3.5" aria-hidden="true"
                ></span>
                {copied
                  ? "Copied!"
                  : isMysteryDraft
                    ? "Copy GM Case File"
                    : "Copy"}
              </button>
              {#if isMysteryDraft && generatedData}
                <button
                  type="button"
                  onclick={() =>
                    onCopySection(
                      "player-handout",
                      buildMysteryPlayerHandout({
                        title: generatedData!.title,
                        summary: generatedData!.summary,
                        content: generatedData!.content ?? "",
                      }),
                    )}
                  class="px-4 py-2 border-l border-theme-primary/25 bg-theme-surface/35 text-theme-text/85 font-bold uppercase font-header tracking-wider text-micro hover:bg-theme-surface/70 hover:text-theme-primary transition-all"
                  id="copy-player-handout-btn"
                  title="Copy only the spoiler-safe player-facing handout"
                >
                  Copy Player Handout
                </button>
              {/if}
              {#if onPrepareShare}
                <ShareButton
                  url="https://codexcryptica.com/generators"
                  title={generatedData.title}
                  subjectLabel="this result"
                  prepareShare={onPrepareShare}
                  {onShareClicked}
                  {onShareCompleted}
                  onLinkCopied={onShareLinkCopied}
                />
              {/if}
            </div>
          {/snippet}
          {@render draftActions()}
        </div>
      </div>

      {#snippet continuationCallout()}
        {#if continuationConfig}
          <GeneratorContinuationCallout
            config={continuationConfig}
            {generatorType}
            ctaImpressionEnabled={showContinuationCallout}
            resultIdentity={impressionResultIdentity}
            impressionGuard={ctaImpressionGuard}
            onImpression={onCtaImpression}
            disabled={isGenerationInProgress}
            {isSaving}
            {saveError}
            {onSaveToCodex}
          />
        {/if}
      {/snippet}
      {#if showContinuationCallout && continuationConfig?.placement === "near-result"}
        {@render continuationCallout()}
      {/if}

      {#snippet mechanicsPreview()}
        {#if generatedData.mechanics}
          <div class="mb-6">
            <GeneratorMechanicsPreview mechanics={generatedData.mechanics} />
          </div>
        {/if}
      {/snippet}
      {@render mechanicsPreview()}

      {#if adventureBadgeBundle}
        {@const BadgesComponent = adventureBadgeBundle.Component}
        <BadgesComponent badges={adventureBadgeBundle.badges} />
      {/if}

      {#snippet generatedDocument()}
        <div
          role="none"
          class="seo-md min-w-0 break-words text-lg leading-relaxed text-theme-text/90 flex-grow [&_pre]:overflow-x-auto [&_pre]:max-w-full {variant ===
          'names'
            ? 'md:columns-2 md:gap-x-8 [&_div]:break-inside-avoid [&_div]:mb-4'
            : 'space-y-4'}"
          data-theme={worldTheme}
          onclick={onContainerClick}
          onkeydown={onContainerKeydown}
        >
          {#if variant === "names"}
            {@html renderGeneratorMarkdown(documentContent, variant)}
          {:else if isStructuredAdventure && adventureStructuredBundle}
            {@const AdventureStructuredDocument =
              adventureStructuredBundle.Component}
            <AdventureStructuredDocument
              markdown={documentContent}
              resultKey={impressionResultIdentity}
              {variant}
              {copiedSectionId}
              {onCopySection}
              stripRenderedTables={stripAdventureTables}
              handoffSource={adventureHandoffSource}
              onCardHandoff={onAdventureCardHandoff}
            />
          {:else}
            {#each documentSections as section (section.id)}
              <article
                class="group/section rounded-xl border border-transparent transition-colors hover:border-theme-border/35 hover:bg-theme-surface/10"
              >
                {#if section.heading}
                  {@const pointHeading = pointCrawlHeading(
                    section.heading,
                    generatedData?.pointCrawl,
                  )}
                  <div
                    class="mb-2 flex items-center justify-between gap-3 border-b border-theme-border/35 pb-2"
                  >
                    <h3
                      class="font-header text-base md:text-lg font-bold text-[color:color-mix(in_srgb,var(--color-primary)_65%,var(--color-text))]"
                    >
                      {#if pointHeading}
                        <span>{pointHeading.title}</span>
                        <span
                          class="ml-2 inline-flex items-center gap-1.5 rounded-full border border-theme-border bg-theme-surface px-3 py-1 align-middle font-sans text-sm font-semibold text-theme-text"
                        >
                          <span
                            class="{pointHeading.icon} h-4 w-4"
                            aria-hidden="true"
                          ></span>
                          {pointHeading.label}
                        </span>
                      {:else}
                        {section.heading}
                      {/if}
                    </h3>
                    <div class="flex items-center gap-1.5">
                      {#if onOpenMemberAsCharacter && isFactionRosterDraft(generatedData?.labels)}
                        <button
                          type="button"
                          onclick={() =>
                            onOpenMemberAsCharacter(section, generatedData!)}
                          class="inline-flex items-center gap-1.5 rounded-full border border-theme-primary/50 bg-theme-primary/10 px-2.5 py-1 text-nano font-bold uppercase tracking-wider text-theme-text opacity-100 transition-all hover:bg-theme-primary/20 md:opacity-0 md:group-hover/section:opacity-100 md:focus-visible:opacity-100"
                          aria-label="Open {section.heading} as a Character"
                          title="Continue this member in the NPC generator"
                        >
                          <span
                            class="icon-[lucide--user-round-plus] h-3.5 w-3.5"
                            aria-hidden="true"
                          ></span>
                          Open as Character
                        </button>
                      {/if}
                      <button
                        type="button"
                        onclick={() =>
                          onCopySection(section.id, section.markdown)}
                        class="inline-flex items-center gap-1.5 rounded-full border border-theme-border/60 bg-theme-surface/45 px-2.5 py-1 text-nano font-bold uppercase tracking-wider text-theme-text opacity-100 transition-all hover:border-theme-primary/60 hover:text-theme-primary md:opacity-0 md:group-hover/section:opacity-100 md:focus-visible:opacity-100"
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
                    </div>
                  </div>
                {/if}
                <div>
                  {@html renderGeneratorMarkdown(
                    adventureBadgeBundle
                      ? adventureBadgeBundle.strip(
                          section.body,
                          adventureBadgeBundle.badges.replacedTables,
                        )
                      : section.body,
                    variant,
                  )}
                </div>
              </article>
            {/each}
          {/if}
        </div>
      {/snippet}
      {@render generatedDocument()}
      {#if showContinuationCallout}
        {#if continuationConfig?.placement !== "near-result"}
          {@render continuationCallout()}
        {/if}
      {:else if saveError}
        <div
          role="alert"
          class="mt-6 flex items-start gap-2 rounded-xl border border-theme-danger/40 bg-theme-danger/10 p-3 text-xs text-theme-text"
        >
          <span
            class="icon-[lucide--alert-circle] mt-0.5 h-4 w-4 shrink-0 text-theme-text"
            aria-hidden="true"
          ></span>
          <span>{saveError}</span>
        </div>
      {/if}
    </div>
  {:else}
    <div
      in:fade={{ duration: 150 }}
      class="flex flex-col items-center justify-center flex-grow text-center text-theme-text max-w-sm mx-auto"
      data-testid="generator-empty-state"
    >
      <span
        aria-hidden="true"
        class="{emptyState.icon} text-theme-text w-10 h-10 mb-3"
      ></span>
      <h2 class="font-header font-bold text-base text-theme-text mb-2">
        {emptyState.heading}
      </h2>
      <p class="text-helper leading-relaxed">{emptyState.description}</p>
    </div>
  {/if}
</div>

<!-- Session Hub Widget — full center-column width so titles aren't cramped -->
{#if variant !== "names"}
  <div class="mt-6">
    <SessionHubWidget onSelect={onSelectHubEntity} onSave={onSaveHubToCodex} />
    {#if contextTrimmed}
      <div
        class="mt-2 text-micro text-amber-500 bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl flex items-start gap-2 leading-relaxed animate-in fade-in slide-in-from-top-2 duration-300"
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--alert-triangle] w-4 h-4 shrink-0 mt-0.5"
        ></span>
        <p>
          Some older unpinned context is omitted from prompts to manage AI
          limits. Pin items to prioritize them.
        </p>
      </div>
    {/if}
  </div>
{/if}
