<script lang="ts">
  import type { GeneratorShareAdventureTopology } from "schema";
  import type {
    AdventureBadgeView,
    AdventureScenarioMapProjection,
  } from "generator-engine/adventure-scenario-map";
  import type { AdventureJsonV1 } from "@codex/adventure-engine";
  import type {
    AdventureExportCompileResult,
    TextDownloader,
  } from "#lib/services/adventure/compiled-adventure-package.js";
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
    type ParsedAdventureSection,
  } from "#lib/components/seo/adventure-module-sections.js";
  import { renderGeneratorMarkdown } from "#lib/components/seo/markdown-renderers.js";
  import { basePath } from "#lib/utils/base-path.js";
  import ShareAdventureActions, {
    type ShareCompileInput,
    type ShareCompileOptions,
  } from "./ShareAdventureActions.svelte";

  type MapComponent =
    (typeof import("#lib/components/seo/AdventureScenarioMap.svelte"))["default"];
  type BadgesComponent =
    (typeof import("#lib/components/seo/AdventureSummaryBadges.svelte"))["default"];
  type StripTablesFn =
    typeof import("generator-engine/adventure-share-topology").stripRenderedAdventureTables;
  type CompiledOk = Extract<AdventureExportCompileResult, { ok: true }>;

  let {
    shareId,
    title,
    theme,
    summary,
    content,
    labels,
    adventureTopology,
    onCompile,
    onExportFile,
    onStagePending,
    onClearOwnedPending,
    onNavigateSolo,
  }: {
    shareId: string;
    title?: string;
    theme?: string;
    summary?: string;
    content: string;
    labels?: readonly string[];
    adventureTopology?: GeneratorShareAdventureTopology;
    onCompile?: (
      item: ShareCompileInput,
      options: ShareCompileOptions,
    ) => Promise<AdventureExportCompileResult>;
    onExportFile?: (
      compiled: Pick<CompiledOk, "package">,
      downloader?: TextDownloader,
    ) => { filename: string } | Promise<{ filename: string }>;
    onStagePending?: (
      pkg: AdventureJsonV1,
      sourceSlug: string,
      ownerToken?: string,
      options?: { gmRevealed?: boolean },
    ) =>
      | ({ ok: true } | { ok: false; error: string })
      | Promise<{ ok: true } | { ok: false; error: string }>;
    onClearOwnedPending?: (ownerToken: string) => void | Promise<void>;
    onNavigateSolo?: () => unknown;
  } = $props();

  const cleanBase = basePath();
  let revealed = $state(false);
  let clockBundle = $state<{
    Badges: BadgesComponent;
    badges: AdventureBadgeView;
    strip: StripTablesFn;
  } | null>(null);
  let revealedBundle = $state<{
    Map: MapComponent;
    Badges: BadgesComponent;
    projection: AdventureScenarioMapProjection;
    badges: AdventureBadgeView;
    strip: StripTablesFn;
  } | null>(null);

  $effect(() => {
    void shareId;
    revealed = false;
  });

  $effect(() => {
    const clock = adventureTopology?.clock;
    void shareId;
    if (!clock) {
      clockBundle = null;
      return;
    }
    let active = true;
    clockBundle = null;
    void Promise.all([
      import("#lib/components/seo/AdventureSummaryBadges.svelte"),
      import("generator-engine/adventure-share-topology"),
    ])
      .then(([badgesMod, topoMod]) => {
        if (!active) return;
        const clockView = topoMod.buildShareClockBadgeView(clock);
        if (!clockView) {
          clockBundle = null;
          return;
        }
        clockBundle = {
          Badges: badgesMod.default,
          badges: {
            clock: clockView,
            locations: [],
            discoveries: [],
            replacedTables: { clock: true, routes: false, discoveries: false },
          },
          strip: topoMod.stripRenderedAdventureTables,
        };
      })
      .catch(() => {
        if (active) clockBundle = null;
      });
    return () => {
      active = false;
    };
  });

  $effect(() => {
    const topology = adventureTopology;
    void shareId;
    if (!revealed || !topology) {
      revealedBundle = null;
      return;
    }
    let active = true;
    revealedBundle = null;
    void Promise.all([
      import("#lib/components/seo/AdventureScenarioMap.svelte"),
      import("#lib/components/seo/AdventureSummaryBadges.svelte"),
      import("generator-engine/adventure-share-topology"),
    ])
      .then(([mapMod, badgesMod, topoMod]) => {
        if (!active) return;
        const hydrated = topoMod.fromShareAdventureTopology(topology);
        revealedBundle = {
          Map: mapMod.default,
          Badges: badgesMod.default,
          projection: hydrated.projection,
          badges: hydrated.badges,
          strip: topoMod.stripRenderedAdventureTables,
        };
      })
      .catch(() => {
        if (active) revealedBundle = null;
      });
    return () => {
      active = false;
    };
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

  function renderSetupSectionBody(section: ParsedAdventureSection): string {
    if (section.key !== "primary-objective") return section.body;
    const withoutRoutes = stripRoutesFromObjectiveBody(section.body);
    return clockBundle
      ? clockBundle.strip(withoutRoutes, { clock: true })
      : withoutRoutes;
  }
</script>

{#snippet pitchSection(section: ParsedAdventureSection)}
  <article data-testid="share-pitch-{section.id}">
    <h2>{section.heading}</h2>
    {#if section.key === "primary-objective" && clockBundle}
      {@const ClockBadges = clockBundle.Badges}
      <div class="mb-3">
        <ClockBadges badges={clockBundle.badges} groups={["clock"]} />
      </div>
    {/if}
    <div>
      {@html renderGeneratorMarkdown(renderSetupSectionBody(section))}
    </div>
  </article>
{/snippet}

{#snippet revealedTopology()}
  {#if revealedBundle}
    {@const ScenarioMap = revealedBundle.Map}
    {@const SummaryBadges = revealedBundle.Badges}
    <ScenarioMap projection={revealedBundle.projection} {title} />
    <SummaryBadges badges={revealedBundle.badges} />
  {/if}
{/snippet}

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
          {@render pitchSection(section)}
        {/each}
      </div>

      <div
        data-testid="share-spoiler-gate"
        class="mt-6 rounded-2xl border border-theme-primary/40 bg-theme-primary/5 p-5"
      >
        <p class="text-sm leading-relaxed text-theme-text">
          {ADVENTURE_SPOILER_COPY.shareNote}
        </p>
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onclick={() => (revealed = true)}
            class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-theme-primary px-4 py-2.5 font-header text-xs font-bold uppercase tracking-wider text-theme-on-primary transition-all hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
          >
            <span class="icon-[lucide--eye] h-4 w-4" aria-hidden="true"></span>
            {ADVENTURE_SPOILER_COPY.shareReveal}
          </button>
          <ShareAdventureActions
            {shareId}
            {title}
            {theme}
            {summary}
            {content}
            {labels}
            revealed={false}
            {onCompile}
            {onExportFile}
            {onStagePending}
            {onClearOwnedPending}
            {onNavigateSolo}
          />
        </div>
      </div>
    </div>
  {:else}
    <div data-testid="share-adventure-revealed">
      <div class="mb-5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onclick={() => (revealed = false)}
          class="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-1.5 font-header text-xs font-bold uppercase tracking-wider text-theme-text transition-colors hover:bg-theme-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        >
          <span class="icon-[lucide--eye-off] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          {ADVENTURE_SPOILER_COPY.shareHide}
        </button>
        <ShareAdventureActions
          {shareId}
          {title}
          {theme}
          {summary}
          {content}
          {labels}
          revealed={true}
          {onCompile}
          {onExportFile}
          {onStagePending}
          {onClearOwnedPending}
          {onNavigateSolo}
        />
      </div>

      {#if summary}
        <p class="mb-5 text-base italic leading-relaxed text-theme-text">
          {summary}
        </p>
      {/if}

      {@render revealedTopology()}

      <AdventureStructuredDocument
        markdown={content}
        resultKey={shareId}
        showSpoilerToggle={false}
        {handoffSource}
        {buildCardHandoffHref}
        stripRenderedTables={revealedBundle
          ? (body) =>
              revealedBundle!.strip(body, revealedBundle!.badges.replacedTables)
          : undefined}
      />
    </div>
  {/if}
</div>
