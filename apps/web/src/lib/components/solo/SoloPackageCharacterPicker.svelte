<script lang="ts">
  import type { AdventureJsonV1 } from "@codex/adventure-engine";
  import {
    matchPackageCharacterPresets,
    type SoloPackageCharacterChoice,
  } from "./solo-package-character.js";

  let {
    pkg,
    vaultCharacters = [],
    choice,
    disabled = false,
    onchange,
  }: {
    pkg: AdventureJsonV1;
    vaultCharacters?: ReadonlyArray<{ id: string; name: string }>;
    choice: SoloPackageCharacterChoice;
    disabled?: boolean;
    onchange: (next: SoloPackageCharacterChoice) => void;
  } = $props();

  const rankedPresets = $derived(matchPackageCharacterPresets(pkg));
  const topPresetId = $derived(rankedPresets[0]?.id ?? "");

  let customName = $state("");
  let customDescription = $state("");

  $effect(() => {
    if (choice.kind === "custom") {
      customName = choice.name;
      customDescription = choice.description;
    }
  });

  const selectedPreset = $derived(
    choice.kind === "preset"
      ? rankedPresets.find((item) => item.id === choice.presetId)
      : undefined,
  );
  const customMissingName = $derived(
    choice.kind === "custom" && choice.name.trim().length === 0,
  );

  function cardBtnClass(selected: boolean): string {
    return selected
      ? "inline-flex min-h-11 flex-col items-start rounded-lg bg-theme-primary px-3 py-2 text-left text-theme-on-primary transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
      : "inline-flex min-h-11 flex-col items-start rounded-lg border border-theme-text/75 bg-theme-bg px-3 py-2 text-left text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed";
  }

  function selectCustom(): void {
    onchange({
      kind: "custom",
      name: customName,
      description: customDescription,
    });
  }
</script>

{#snippet presetButtons()}
  <div
    class="grid grid-cols-1 gap-2 sm:grid-cols-2"
    role="group"
    aria-label="Ready-made protagonists"
  >
    {#each rankedPresets as preset (preset.id)}
      {@const selected =
        choice.kind === "preset" && choice.presetId === preset.id}
      <button
        type="button"
        data-testid={`solo-pkg-preset-${preset.id}`}
        aria-pressed={selected}
        {disabled}
        class={cardBtnClass(selected)}
        onclick={() => onchange({ kind: "preset", presetId: preset.id })}
      >
        <span class="flex w-full items-center justify-between gap-2">
          <span class="text-sm font-bold leading-snug">{preset.name}</span>
          {#if preset.id === topPresetId}
            <span
              class={selected
                ? "rounded-full border border-theme-on-primary/50 px-2 py-0.5 text-xs font-semibold"
                : "rounded-full border border-theme-border bg-theme-surface px-2 py-0.5 text-xs font-semibold text-theme-text"}
            >
              Suggested
            </span>
          {/if}
        </span>
        <span class="text-xs leading-snug opacity-90">{preset.tagline}</span>
      </button>
    {/each}
  </div>

  {#if selectedPreset}
    <p
      class="text-xs leading-relaxed text-theme-text"
      data-testid="solo-pkg-preset-description"
    >
      {selectedPreset.description}
    </p>
  {/if}
{/snippet}

{#snippet customFields()}
  <div
    class="space-y-2.5 rounded-lg border border-theme-border bg-theme-surface p-3"
    data-testid="solo-pkg-custom-fields"
  >
    <div class="space-y-1">
      <label
        class="block text-xs font-semibold text-theme-text"
        for="solo-pkg-custom-name"
      >
        Character name
      </label>
      <input
        id="solo-pkg-custom-name"
        type="text"
        data-testid="solo-pkg-custom-name"
        {disabled}
        aria-invalid={customMissingName}
        class="min-h-11 w-full rounded-md border border-theme-text/75 bg-theme-bg px-3 py-2 text-sm text-theme-text placeholder:text-theme-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        placeholder="e.g. Astrid Thorne"
        value={choice.kind === "custom" ? choice.name : customName}
        oninput={(event) => {
          const nextName = event.currentTarget.value;
          customName = nextName;
          onchange({
            kind: "custom",
            name: nextName,
            description: customDescription,
          });
        }}
      />
      {#if customMissingName}
        <p
          class="rounded-md border border-theme-danger bg-theme-bg px-2.5 py-1 text-xs font-medium text-theme-text"
          role="status"
          data-testid="solo-pkg-custom-error"
        >
          Enter a character name before starting.
        </p>
      {/if}
    </div>
    <div class="space-y-1">
      <label
        class="block text-xs font-semibold text-theme-text"
        for="solo-pkg-custom-description"
      >
        Concept &amp; traits (optional)
      </label>
      <textarea
        id="solo-pkg-custom-description"
        rows="2"
        data-testid="solo-pkg-custom-description"
        {disabled}
        class="min-h-16 w-full resize-y rounded-md border border-theme-text/75 bg-theme-bg px-3 py-2 text-sm text-theme-text placeholder:text-theme-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        placeholder="Role, instincts, or notable gear"
        value={choice.kind === "custom"
          ? choice.description
          : customDescription}
        oninput={(event) => {
          const nextDesc = event.currentTarget.value;
          customDescription = nextDesc;
          onchange({
            kind: "custom",
            name: customName,
            description: nextDesc,
          });
        }}></textarea>
    </div>
  </div>
{/snippet}

{#snippet vaultButtons()}
  <div class="space-y-2" data-testid="solo-pkg-vault-characters">
    <p class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      From your Vault
    </p>
    <div
      class="flex flex-wrap gap-2"
      role="group"
      aria-label="Vault characters"
    >
      {#each vaultCharacters as vc (vc.id)}
        {@const selected = choice.kind === "vault" && choice.recordId === vc.id}
        <button
          type="button"
          data-testid={`solo-pkg-vault-${vc.id}`}
          aria-pressed={selected}
          {disabled}
          class={selected
            ? "inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-theme-primary px-3 py-2 text-xs font-bold text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
            : "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-2 text-xs font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"}
          onclick={() =>
            onchange({ kind: "vault", recordId: vc.id, name: vc.name })}
        >
          <span aria-hidden="true" class="icon-[lucide--user] h-3.5 w-3.5"
          ></span>
          <span>{vc.name}</span>
        </button>
      {/each}
    </div>
  </div>
{/snippet}

<div
  class="space-y-3 rounded-lg border border-theme-border bg-theme-bg p-3 text-theme-text"
  data-testid="solo-package-character-picker"
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h3 class="text-sm font-semibold text-theme-text">
      Choose your protagonist
    </h3>
    <button
      type="button"
      data-testid="solo-pkg-custom-toggle"
      aria-pressed={choice.kind === "custom"}
      {disabled}
      class={choice.kind === "custom"
        ? "inline-flex min-h-9 items-center gap-1.5 rounded-md bg-theme-primary px-2.5 py-1 text-xs font-bold text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
        : "inline-flex min-h-9 items-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-surface px-2.5 py-1 text-xs font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"}
      onclick={selectCustom}
    >
      <span aria-hidden="true" class="icon-[lucide--user] h-3.5 w-3.5"></span>
      <span>Create custom</span>
    </button>
  </div>

  {@render presetButtons()}

  {#if choice.kind === "custom"}
    {@render customFields()}
  {/if}

  {#if vaultCharacters.length > 0}
    {@render vaultButtons()}
  {/if}
</div>
