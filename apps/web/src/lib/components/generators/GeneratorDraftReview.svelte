<script lang="ts">
  import VaultArt from "../ui/VaultArt.svelte";
  import { buildBusinessSavePlan } from "generator-engine/business-save";
  import { buildMagicSystemSavePlan } from "generator-engine/public-magic-system";
  import { renderBusinessContent } from "generator-engine/business-state";
  import type { BusinessDocument } from "generator-engine/business-state";
  import type { ExistingEntitySummary } from "@codex/adventure-engine/materialiser";
  import type { OneShotAdventure } from "generator-engine/one-shot-types";
  import type { GeneratedDraft } from "generator-engine/campaign-generator-types";
  import type { BusinessSaveChoices } from "#lib/services/generators/business-vault-save.js";
  import type { MagicSystemSaveChoices } from "#lib/services/generators/magic-system-vault-save.js";
  import type { OneShotParentCandidate } from "#lib/services/generators/one-shot-materialise-types.js";
  import {
    applyOneShotDraftUpdate,
    type OneShotSaveChoices,
  } from "#lib/services/generators/one-shot-vault-save.js";
  import type { OneShotRefineService } from "#lib/services/generators/one-shot-refine.js";
  import BusinessFallbackNote from "#lib/components/seo/BusinessFallbackNote.svelte";
  import BusinessRefinePanel from "#lib/components/seo/BusinessRefinePanel.svelte";
  import BusinessSaveStep from "./BusinessSaveStep.svelte";
  import MagicSystemSaveStep from "./MagicSystemSaveStep.svelte";
  import OneShotDraftReview from "./OneShotDraftReview.svelte";
  import DraftContextBanners from "./DraftContextBanners.svelte";
  import type { Category } from "schema";
  import { getDelveLocationTypeLabel } from "#lib/utils/delve-terminology.js";
  import DraftBody from "./DraftBody.svelte";
  import PointCrawlGraph from "#lib/components/seo/PointCrawlGraph.svelte";
  import MysteryClueGraph from "#lib/components/seo/MysteryClueGraph.svelte";
  import GeneratorMechanicsPreview from "./GeneratorMechanicsPreview.svelte";

  interface Props {
    draft: GeneratedDraft;
    categories: Category[];
    saving: boolean;
    onsave: (
      draft: GeneratedDraft,
      createRelationship: boolean,
      options?: {
        selectedNodeIds?: string[];
        openInGraph?: boolean;
        businessChoices?: BusinessSaveChoices;
        magicSystemChoices?: MagicSystemSaveChoices;
        oneShotChoices?: OneShotSaveChoices;
      },
    ) => void;
    onback: () => void;
    /** When true, show the relationship creation toggle (contextual launch). */
    showRelationshipToggle?: boolean;
    themeId?: string;
    /** Label for the back button — "Customize" when the draft was generated
     * immediately from a Guided Mode intent (#1909, FR-010). */
    backLabel?: string;
    /** Open Plot Twist seeded from a quest-hook draft. */
    onGeneratePlotTwist?: () => void;
    /** Open Boss / Key NPC generator seeded from a delve/dungeon draft (#1827). */
    onGenerateBoss?: () => void;
    /** Solo play: hide plot spoilers until the player chooses to reveal them. */
    spoilerShield?: boolean;
    spoilerRevealed?: boolean;
    /** Existing vault titles → entity id, for matching a business's parties and people. */
    businessExistingTitles?: ReadonlyMap<string, string>;
    oneShotExistingSummaries?: readonly ExistingEntitySummary[];
    oneShotPackageId?: string | null;
    oneShotParentCandidates?: readonly OneShotParentCandidate[];
    requestVaultId?: string | null;
    oneShotRefineService?: Pick<OneShotRefineService, "refinePart">;
    /** The entity the generator was opened from, if any. */
    businessSource?: {
      entityId: string;
      entityType: "location" | "character" | "faction";
    };
    /** Any entity the magic system generator was opened from contextually. */
    magicSystemSource?: {
      entityId: string;
      entityType: string;
    };
    /** Whether the refine panel may use AI (AI Disabled turns it off). */
    businessUseAI?: boolean;
    /** Structured visible generator option cues for local portrait preview. */
    portraitCues?: readonly string[];
  }

  let {
    draft = $bindable(),
    categories,
    saving,
    onsave,
    onback,
    showRelationshipToggle = false,
    themeId = "workspace",
    backLabel = "Back",
    onGeneratePlotTwist,
    onGenerateBoss,
    spoilerShield = false,
    spoilerRevealed = $bindable(false),
    businessExistingTitles = new Map(),
    oneShotExistingSummaries = [],
    oneShotPackageId = null,
    oneShotParentCandidates = undefined,
    requestVaultId = null,
    oneShotRefineService = undefined,
    businessSource = undefined,
    magicSystemSource = undefined,
    businessUseAI = false,
    portraitCues = [],
  }: Props = $props();

  const isOneShot = $derived(
    draft.sourceGeneratorId === "one-shot" && Boolean(draft.oneShot),
  );
  function onUpdateOneShot(next: OneShotAdventure) {
    title = next.title;
    draft = applyOneShotDraftUpdate(draft, next);
  }
  function handleOneShotSave(choices: OneShotSaveChoices) {
    onsave(buildUpdatedDraft(), createRelationship, {
      openInGraph: false,
      oneShotChoices: { ...choices, requestVaultId },
    });
  }

  const businessPlan = $derived(
    draft.business
      ? buildBusinessSavePlan(draft.business, {
          existingTitles: businessExistingTitles,
          source: businessSource,
        })
      : undefined,
  );

  function onBusinessReplace(next: BusinessDocument) {
    draft = { ...draft, business: next, content: renderBusinessContent(next) };
  }

  function handleBusinessSave(choices: BusinessSaveChoices) {
    onsave(buildUpdatedDraft(), createRelationship, {
      openInGraph: false,
      businessChoices: choices,
    });
  }

  let createRelationship = $state(false);
  $effect(() => {
    createRelationship = showRelationshipToggle;
  });

  let title = $state(draft.title);
  let entityType = $state(draft.entityType);
  let labelsRaw = $state(draft.labels?.join(", ") ?? "");

  const magicSystemPlan = $derived(
    draft.magicSystem
      ? buildMagicSystemSavePlan(
          {
            ...draft.magicSystem,
            title: title.trim() || draft.magicSystem.title,
            labels: labelsRaw
              .split(",")
              .map((l) => l.trim())
              .filter(Boolean),
          },
          {
            existingTitles: businessExistingTitles,
            source: magicSystemSource ?? businessSource,
          },
        )
      : undefined,
  );

  function handleMagicSystemSave(choices: MagicSystemSaveChoices) {
    onsave(buildUpdatedDraft(), createRelationship, {
      openInGraph: false,
      magicSystemChoices: choices,
    });
  }
  let selectedPointCrawlNodeIds = $state<string[]>(
    draft.pointCrawl ? draft.pointCrawl.nodes.map((n) => n.id) : [],
  );
  let pointCrawlGraphRef = $state<ReturnType<typeof PointCrawlGraph> | null>(
    null,
  );

  export async function exportPointCrawlPng(): Promise<Blob | null> {
    if (!pointCrawlGraphRef) return null;
    return pointCrawlGraphRef.exportPng();
  }

  const disabled = $derived(saving);
  const visibleProvenance = $derived(
    (draft.contextProvenance ?? []).filter(
      (item) =>
        !(spoilerShield && !spoilerRevealed) || item.visibility !== "hidden",
    ),
  );
  const showPrimaryLanguage = $derived(
    Boolean(draft.primaryLanguageTitle) &&
      !(
        spoilerShield &&
        !spoilerRevealed &&
        draft.primaryLanguageVisibility === "hidden"
      ),
  );

  export function buildUpdatedDraft(): GeneratedDraft {
    return {
      ...draft,
      title: (draft.business ? draft.business.identity.name : title).trim(),
      entityType,
      labels: labelsRaw
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean),
    };
  }

  function handleSave(e: SubmitEvent) {
    e.preventDefault();
    onsave(buildUpdatedDraft(), createRelationship, {
      selectedNodeIds: draft.pointCrawl ? selectedPointCrawlNodeIds : undefined,
      openInGraph: false,
    });
  }

  function handleSaveAndOpenGraph() {
    onsave(buildUpdatedDraft(), createRelationship, {
      selectedNodeIds: draft.pointCrawl ? selectedPointCrawlNodeIds : undefined,
      openInGraph: true,
    });
  }
</script>

<!-- fallow-ignore-next-line complexity -->
{#if isOneShot && draft.oneShot}
  <OneShotDraftReview
    adventure={draft.oneShot}
    meta={draft.oneShotMeta}
    labels={draft.labels}
    {saving}
    useAI={businessUseAI}
    {requestVaultId}
    packageId={oneShotPackageId}
    {spoilerShield}
    bind:spoilerRevealed
    {showPrimaryLanguage}
    primaryLanguageTitle={draft.primaryLanguageTitle}
    {visibleProvenance}
    existingSummaries={oneShotExistingSummaries}
    parentCandidates={oneShotParentCandidates}
    source={magicSystemSource ?? businessSource}
    refineService={oneShotRefineService}
    onUpdateAdventure={onUpdateOneShot}
    onSave={handleOneShotSave}
    onCancel={onback}
  />
{:else}
  <form onsubmit={handleSave} class="flex flex-col gap-4">
    <p class="text-xs text-chrome-muted">
      Review the draft below, then open in the editor to accept or discard.
    </p>

    <DraftContextBanners
      {showPrimaryLanguage}
      primaryLanguageTitle={draft.primaryLanguageTitle}
      {visibleProvenance}
    />

    <div class="flex flex-col gap-1">
      <label
        for="draft-title"
        class="text-micro font-bold uppercase tracking-wider text-chrome-muted"
      >
        Title
      </label>
      <input
        id="draft-title"
        type="text"
        bind:value={title}
        required
        {disabled}
        class="w-full rounded border border-chrome-border bg-chrome-bg/50 px-3 py-2 text-sm text-chrome-text outline-none transition focus:border-chrome-accent focus:ring-1 focus:ring-chrome-accent disabled:opacity-50"
      />
    </div>

    <div class="flex flex-col gap-1">
      <label
        for="draft-type"
        class="text-micro font-bold uppercase tracking-wider text-chrome-muted"
      >
        Type
      </label>
      <select
        id="draft-type"
        bind:value={entityType}
        {disabled}
        class="w-full rounded border border-chrome-border bg-chrome-bg/50 px-3 py-2 text-sm text-chrome-text outline-none transition focus:border-chrome-accent focus:ring-1 focus:ring-chrome-accent disabled:opacity-50"
      >
        {#each categories as cat (cat.id)}
          <option value={cat.id}>
            {draft.sourceGeneratorId === "dungeon" && cat.id === "location"
              ? getDelveLocationTypeLabel(themeId)
              : cat.label}
          </option>
        {/each}
      </select>
    </div>

    <div class="flex flex-col gap-1">
      <label
        for="draft-labels"
        class="text-micro font-bold uppercase tracking-wider text-chrome-muted"
      >
        Labels
      </label>
      <input
        id="draft-labels"
        type="text"
        bind:value={labelsRaw}
        placeholder="comma-separated"
        {disabled}
        class="w-full rounded border border-chrome-border bg-chrome-bg/50 px-3 py-2 text-sm text-chrome-text outline-none transition focus:border-chrome-accent focus:ring-1 focus:ring-chrome-accent disabled:opacity-50"
      />
    </div>

    {#if draft.business}
      <div class="flex flex-col gap-3" data-testid="business-review">
        <BusinessFallbackNote
          fallbackSections={draft.business.fallbackSections}
          warnings={draft.business.warnings}
        />
        <BusinessRefinePanel
          business={draft.business}
          useAI={businessUseAI}
          onReplace={onBusinessReplace}
        />
        {#if businessPlan}
          <BusinessSaveStep
            plan={businessPlan}
            busy={saving}
            onSave={handleBusinessSave}
            onCancel={onback}
          />
        {/if}
      </div>
    {/if}

    {#if magicSystemPlan}
      <MagicSystemSaveStep
        plan={magicSystemPlan}
        busy={saving}
        onSave={handleMagicSystemSave}
        onCancel={onback}
      />
    {/if}

    {#if draft.pointCrawl?.nodes?.length}
      <PointCrawlGraph
        bind:this={pointCrawlGraphRef}
        crawl={draft.pointCrawl}
        bind:selectedNodeIds={selectedPointCrawlNodeIds}
      />
    {/if}

    <MysteryClueGraph graph={spoilerShield ? undefined : draft.mysteryGraph} />

    <VaultArt
      large
      subject={{
        title,
        type: entityType,
        labels: labelsRaw.split(",").map((value) => value.trim()),
        ...(portraitCues.length ? { cues: portraitCues } : {}),
      }}
    />
    <DraftBody {draft} {spoilerShield} bind:revealed={spoilerRevealed} />

    {#if draft.mechanics}
      <div class="flex flex-col gap-1">
        <span
          class="text-micro font-bold uppercase tracking-wider text-chrome-muted"
        >
          Game Mechanics
        </span>
        <GeneratorMechanicsPreview mechanics={draft.mechanics} />
      </div>
    {/if}

    {#if draft.connections?.length}
      <div class="flex flex-col gap-1">
        <span
          class="text-micro font-bold uppercase tracking-wider text-chrome-muted"
        >
          Suggested Connections
        </span>
        <ul class="flex flex-col gap-1">
          {#each draft.connections as conn (conn.targetTitle + conn.relationship)}
            <li class="flex items-center gap-2 text-xs text-chrome-text">
              <span
                aria-hidden="true"
                class="icon-[lucide--link] h-3 w-3 text-chrome-muted"
              ></span>
              <span class="text-chrome-muted">{conn.relationship}</span>
              <span class="font-medium">{conn.targetTitle}</span>
            </li>
          {/each}
        </ul>
        <p class="text-micro text-chrome-muted">
          Links to entities that already exist will be created on save.
        </p>
      </div>
    {/if}

    {#if showRelationshipToggle && !draft.magicSystem}
      <label class="flex cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          bind:checked={createRelationship}
          {disabled}
          class="accent-chrome-accent"
        />
        <span class="text-sm text-chrome-text">Link to source entity</span>
      </label>
    {/if}

    <div
      class="flex flex-wrap justify-between gap-2 border-t border-chrome-border pt-4"
    >
      <button
        type="button"
        onclick={onback}
        {disabled}
        class="px-4 py-2 border border-chrome-border rounded-lg text-xs font-bold uppercase tracking-wider text-chrome-muted hover:text-chrome-text hover:border-chrome-accent transition-colors disabled:opacity-50"
      >
        {backLabel}
      </button>
      <div class="flex flex-wrap justify-end gap-2">
        {#if onGeneratePlotTwist}
          <button
            type="button"
            onclick={onGeneratePlotTwist}
            disabled={saving}
            class="inline-flex items-center gap-2 rounded-lg border border-chrome-accent/60 px-4 py-2 text-xs font-bold uppercase tracking-wider text-chrome-accent transition-colors hover:bg-chrome-accent/10 disabled:pointer-events-none disabled:opacity-50"
            data-testid="generate-plot-twist-from-quest"
          >
            <span aria-hidden="true" class="icon-[lucide--shuffle] h-3.5 w-3.5"
            ></span>
            Generate Plot Twist
          </button>
        {/if}
        {#if onGenerateBoss}
          <button
            type="button"
            onclick={onGenerateBoss}
            disabled={saving}
            class="inline-flex items-center gap-2 rounded-lg border border-chrome-accent/60 px-4 py-2 text-xs font-bold uppercase tracking-wider text-chrome-accent transition-colors hover:bg-chrome-accent/10 disabled:pointer-events-none disabled:opacity-50"
            data-testid="generate-boss-from-dungeon"
          >
            <span aria-hidden="true" class="icon-[lucide--crown] h-3.5 w-3.5"
            ></span>
            Generate Boss / Key NPC
          </button>
        {/if}
        {#if draft.pointCrawl}
          <button
            type="button"
            onclick={handleSaveAndOpenGraph}
            disabled={saving}
            class="inline-flex items-center gap-2 rounded-lg border border-chrome-accent/60 px-4 py-2 text-xs font-bold uppercase tracking-wider text-chrome-accent transition-colors hover:bg-chrome-accent/10 disabled:pointer-events-none disabled:opacity-50"
            data-testid="save-point-crawl-open-graph"
          >
            <span aria-hidden="true" class="icon-[lucide--network] h-3.5 w-3.5"
            ></span>
            Save & Open in Graph
          </button>
        {/if}
        {#if !draft.business && !draft.magicSystem}
          <button
            type="submit"
            disabled={saving}
            class="rounded-lg bg-chrome-accent px-5 py-2 text-xs font-bold uppercase tracking-wider text-chrome-surface transition-all hover:brightness-110 active:scale-95 disabled:pointer-events-none disabled:opacity-50"
          >
            {saving
              ? "Opening…"
              : draft.pointCrawl
                ? `Save ${selectedPointCrawlNodeIds.length} Locations + Overview`
                : "Open in Editor"}
          </button>
        {/if}
      </div>
    </div>
  </form>
{/if}
