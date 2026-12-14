<script lang="ts">
  /**
   * Pre-publish three-layer review panel for NPC portraits in ArtworkStudio:
   * separates requested identity context, generated prompt/visual description,
   * and editable observable review metadata (never ethnicity or nationality).
   */
  import {
    REVIEWED_IDENTITY_STATES,
    type ReviewedIdentityState,
    type ReviewedIdentityVisibleFeatures,
    type ReviewedPortraitIdentity,
  } from "@codex/adventure-artwork-engine";
  import type {
    ArtProposal,
    NpcVisualIdentity,
  } from "@codex/adventure-artwork-engine/curation";
  import type { StudioGeneratedMeta } from "#lib/services/admin/artwork-studio-actions.js";
  import ArtworkPortraitRequestedContext from "./ArtworkPortraitRequestedContext.svelte";

  const FEATURE_FIELDS: readonly {
    key: keyof ReviewedIdentityVisibleFeatures;
    label: string;
    placeholder?: string;
    wide?: boolean;
  }[] = [
    { key: "apparentAge", label: "Apparent age" },
    { key: "presentation", label: "Presentation" },
    {
      key: "complexion",
      label: "Observed complexion",
      placeholder: "optional cue",
    },
    {
      key: "hairColour",
      label: "Observed hair colour",
      placeholder: "optional cue",
    },
    {
      key: "hairTexture",
      label: "Observed hair texture",
      placeholder: "optional cue",
      wide: true,
    },
  ];

  let {
    proposal,
    generatedMeta,
    visualIdentity,
    identityReview = $bindable<ReviewedPortraitIdentity | null>(null),
    disabled = false,
  }: {
    proposal: ArtProposal;
    generatedMeta: StudioGeneratedMeta;
    visualIdentity: NpcVisualIdentity | null;
    identityReview?: ReviewedPortraitIdentity | null;
    disabled?: boolean;
  } = $props();

  const currentReview = $derived<ReviewedPortraitIdentity>(
    identityReview ?? {
      schemaVersion: 1,
      reviewState: "approved",
      visibleFeatures: {},
    },
  );

  function updateReview(next: ReviewedPortraitIdentity) {
    identityReview = next;
  }

  function updateFeature(
    key: keyof ReviewedIdentityVisibleFeatures,
    raw: string,
  ) {
    const trimmed = raw.trim().slice(0, 60);
    const nextFeatures: ReviewedIdentityVisibleFeatures = {
      ...currentReview.visibleFeatures,
    };
    if (trimmed) nextFeatures[key] = trimmed;
    else delete nextFeatures[key];
    updateReview({ ...currentReview, visibleFeatures: nextFeatures });
  }

  function updateNotes(raw: string) {
    const trimmed = raw.trim().slice(0, 200);
    updateReview({
      schemaVersion: 1,
      reviewState: currentReview.reviewState,
      visibleFeatures: { ...currentReview.visibleFeatures },
      ...(trimmed ? { notes: trimmed } : {}),
    });
  }
</script>

<div
  class="mt-3 rounded border border-theme-border p-2.5 text-xs"
  data-testid="portrait-metadata-review"
>
  <div class="flex flex-wrap items-center gap-2">
    <span class="inline-flex items-center gap-1 font-bold text-theme-text">
      <span class="icon-[lucide--shield-check] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Pre-publish identity &amp; metadata review
    </span>
    <span class="text-theme-text">
      Visual inspection records observable features only — never ethnicity or
      nationality.
    </span>
  </div>

  <div class="mt-2 grid gap-2 md:grid-cols-3">
    <ArtworkPortraitRequestedContext
      identityContext={proposal.identityContext}
      fallbackLine="Unspecified — creative choice (legacy proposal)"
      testid="metadata-review-intended"
      className="rounded border border-theme-border bg-theme-bg p-2"
    />

    <div
      class="rounded border border-theme-border bg-theme-bg p-2"
      data-testid="metadata-review-generated"
    >
      <p class="font-bold text-theme-text">Generated prompt &amp; traits</p>
      <p class="mt-1 break-words text-theme-text">{generatedMeta.prompt}</p>
      <p class="mt-1 text-theme-text">
        {visualIdentity
          ? `${visualIdentity.faceMorphology}; ${visualIdentity.hairAndGrooming}; ${visualIdentity.complexionAndMarks}`
          : "Procedural fallback (no LLM trait prose)."}
      </p>
    </div>

    <div
      class="rounded border border-theme-border bg-theme-bg p-2"
      data-testid="metadata-review-visible"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="inline-flex items-center gap-1 font-bold text-theme-text">
          <span class="icon-[lucide--eye] h-3.5 w-3.5" aria-hidden="true"
          ></span>
          Reviewed visible features
        </span>
        <label class="inline-flex items-center gap-1">
          <span class="sr-only">Identity review state</span>
          <select
            aria-label="Identity review state"
            value={currentReview.reviewState}
            {disabled}
            class="rounded border border-theme-text bg-theme-bg px-1.5 py-0.5 text-theme-text"
            onchange={(event) =>
              updateReview({
                ...currentReview,
                reviewState: event.currentTarget.value as ReviewedIdentityState,
              })}
          >
            {#each REVIEWED_IDENTITY_STATES as state (state)}
              <option value={state}>{state}</option>
            {/each}
          </select>
        </label>
      </div>

      <div class="mt-2 grid gap-1.5 sm:grid-cols-2">
        {#each FEATURE_FIELDS as field (field.key)}
          <label
            class={field.wide
              ? "flex flex-col gap-0.5 sm:col-span-2"
              : "flex flex-col gap-0.5"}
          >
            <span class="text-theme-text">{field.label}</span>
            <input
              type="text"
              maxlength="60"
              value={currentReview.visibleFeatures[field.key] ?? ""}
              {disabled}
              placeholder={field.placeholder}
              class="rounded border border-theme-text bg-theme-bg px-1.5 py-0.5 text-theme-text"
              oninput={(e) => updateFeature(field.key, e.currentTarget.value)}
            />
          </label>
        {/each}
        <label class="flex flex-col gap-0.5 sm:col-span-2">
          <span class="text-theme-text">Review notes</span>
          <input
            type="text"
            maxlength="200"
            value={currentReview.notes ?? ""}
            {disabled}
            placeholder="Optional visual review note"
            class="rounded border border-theme-text bg-theme-bg px-1.5 py-0.5 text-theme-text"
            oninput={(e) => updateNotes(e.currentTarget.value)}
          />
        </label>
      </div>
    </div>
  </div>
</div>
