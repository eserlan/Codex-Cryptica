<script lang="ts">
  /**
   * Metadata & cue inputs grid for ArtworkStudioView (#5977).
   */
  import {
    ARTWORK_GAP_TYPES,
    ARTWORK_GENRES,
    MAX_CATEGORY_CUES,
    type ArtworkCatalogueGenre,
    type ArtworkGapType,
  } from "@codex/adventure-artwork-engine/gaps-contract";
  import type { StudioCueInputs } from "#lib/services/admin/artwork-studio-flow.js";
  import { MAX_CATALOGUE_ID_LENGTH } from "#lib/services/admin/artwork-studio-seed.js";

  let {
    type = $bindable(),
    genre = $bindable(),
    id = $bindable(),
    alt = $bindable(),
    cueInputs = $bindable(),
    disabled = false,
    idLocked = false,
    idProblem = "",
    primaryProblem = "",
    onsync,
  }: {
    type: ArtworkGapType;
    genre: ArtworkCatalogueGenre;
    id: string;
    alt: string;
    cueInputs: StudioCueInputs;
    disabled?: boolean;
    idLocked?: boolean;
    idProblem?: string;
    primaryProblem?: string;
    onsync: () => void;
  } = $props();

  const cueFields: {
    key: keyof StudioCueInputs;
    label: string;
    placeholder: string;
    npcOnly?: boolean;
  }[] = [
    {
      key: "primary",
      label: "Primary cues",
      placeholder: "e.g. farmer, human",
    },
    {
      key: "demographic",
      label: "Demographics",
      placeholder: "female|male|androgynous, young|adult|aged",
      npcOnly: true,
    },
    {
      key: "feature",
      label: `Features (max ${MAX_CATEGORY_CUES})`,
      placeholder: "e.g. scarred, hooded",
      npcOnly: true,
    },
    {
      key: "culturalContext",
      label: "Cultural context",
      placeholder: "e.g. turkish, canadian",
      npcOnly: true,
    },
    {
      key: "setting",
      label: "Setting cues",
      placeholder: "e.g. tavern, interior",
    },
    { key: "mood", label: "Mood cues", placeholder: "e.g. ominous" },
    {
      key: "time",
      label: "Time / lighting / weather",
      placeholder: "e.g. night, candlelit, rain",
    },
    { key: "excludes", label: "Excludes", placeholder: "e.g. modern-gear" },
  ];
</script>

<div
  class="grid gap-2 rounded border border-theme-border bg-theme-surface p-3 text-xs sm:grid-cols-2"
>
  <label class="flex flex-col gap-1">
    <span>Type</span>
    <select
      bind:value={type}
      onchange={onsync}
      {disabled}
      class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
    >
      {#each ARTWORK_GAP_TYPES as t (t)}<option value={t}>{t}</option>{/each}
    </select>
  </label>
  <label class="flex flex-col gap-1">
    <span>Genre</span>
    <select
      bind:value={genre}
      onchange={onsync}
      {disabled}
      class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
    >
      {#each ARTWORK_GENRES as g (g)}<option value={g}>{g}</option>{/each}
    </select>
  </label>
  <label class="flex flex-col gap-1">
    <span>Catalogue ID</span>
    <input
      bind:value={id}
      maxlength={MAX_CATALOGUE_ID_LENGTH}
      disabled={disabled || idLocked}
      class="rounded border border-theme-text bg-theme-bg px-2 py-1 font-mono text-theme-text"
    />
    {#if idProblem}<span class="font-medium text-theme-text">{idProblem}</span
      >{/if}
  </label>
  <label class="flex flex-col gap-1">
    <span>Alt text</span>
    <input
      bind:value={alt}
      maxlength="240"
      {disabled}
      class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
    />
  </label>
  {#each cueFields as field (field.key)}
    {#if !field.npcOnly || type === "npc"}
      <div class="flex flex-col gap-1">
        <label class="flex flex-col gap-1">
          <span>{field.label}</span>
          <input
            bind:value={cueInputs[field.key]}
            oninput={onsync}
            placeholder={field.placeholder}
            {disabled}
            class="rounded border border-theme-text bg-theme-bg px-2 py-1 font-mono text-theme-text"
          />
        </label>
        {#if field.key === "primary" && primaryProblem}
          <span class="font-medium text-theme-text">{primaryProblem}</span>
        {/if}
      </div>
    {/if}
  {/each}
</div>
