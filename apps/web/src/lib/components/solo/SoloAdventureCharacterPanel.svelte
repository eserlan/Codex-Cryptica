<script lang="ts">
  import {
    formatSoloNumericValue,
    type SoloPlayerCharacterSheet,
  } from "./solo-player-journal.js";

  let { character }: { character: SoloPlayerCharacterSheet } = $props();
</script>

{#snippet numericSection(
  title: string,
  testId: string,
  items: SoloPlayerCharacterSheet["abilities"],
)}
  <section class="space-y-2" data-testid={testId}>
    <h4 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      {title}
    </h4>
    <dl class="grid grid-cols-2 gap-2">
      {#each items as item (item.id)}
        <div
          class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-theme-text"
          data-testid={`${testId}-item-${item.id}`}
        >
          <dt class="text-xs font-medium text-theme-text">{item.label}</dt>
          <dd class="mt-0.5 text-base font-bold text-theme-text tabular-nums">
            {formatSoloNumericValue(item.value)}
          </dd>
          {#if item.detail}
            <p class="mt-0.5 text-xs text-theme-text">{item.detail}</p>
          {/if}
        </div>
      {/each}
    </dl>
  </section>
{/snippet}

{#snippet inventorySection()}
  <section class="space-y-2" data-testid="solo-character-inventory">
    <h4 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      Inventory
    </h4>
    {#if character.inventory.length === 0}
      <p class="text-sm text-theme-text">No carried items recorded yet.</p>
    {:else}
      <ul class="space-y-2">
        {#each character.inventory as item (item.id)}
          <li
            class="flex items-start justify-between gap-2 rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
          >
            <div class="min-w-0">
              <p class="font-medium text-theme-text">{item.name}</p>
              {#if item.note}
                <p class="mt-0.5 text-xs text-theme-text">{item.note}</p>
              {/if}
            </div>
            {#if item.quantity !== undefined}
              <span class="shrink-0 font-semibold tabular-nums">
                {formatSoloNumericValue(item.quantity)}
              </span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/snippet}

{#snippet conditionsSection()}
  <section class="space-y-2" data-testid="solo-character-conditions">
    <h4 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      Conditions
    </h4>
    <ul class="space-y-2">
      {#each character.conditions as cond (cond.id)}
        <li
          class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
        >
          <p class="font-medium text-theme-text">{cond.label}</p>
          {#if cond.detail}
            <p class="mt-0.5 text-xs text-theme-text">{cond.detail}</p>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/snippet}

{#snippet dicePresetsSection()}
  <section class="space-y-2" data-testid="solo-character-dice-presets">
    <h4 class="text-xs font-semibold tracking-wide text-theme-text uppercase">
      Dice Presets
    </h4>
    <ul class="flex flex-wrap gap-2">
      {#each character.dicePresets as preset (preset.id)}
        <li
          class="rounded-md border border-theme-border bg-theme-bg px-2.5 py-1 text-xs font-medium text-theme-text"
        >
          <span>{preset.label}</span>
          <span class="ml-1 font-mono">{preset.expression}</span>
        </li>
      {/each}
    </ul>
  </section>
{/snippet}

<div class="space-y-5 text-theme-text" data-testid="solo-character-panel">
  <section class="space-y-1">
    <h4 class="font-header text-base font-bold text-theme-text">
      {character.name}
    </h4>
    {#if character.description}
      <p class="text-sm leading-relaxed text-theme-text">
        {character.description}
      </p>
    {/if}
  </section>

  {#if !character.hasStructuredSheet && character.inventory.length === 0 && character.dicePresets.length === 0}
    <p
      class="rounded-lg border border-dashed border-theme-border bg-theme-bg px-3 py-2.5 text-sm text-theme-text"
      data-testid="solo-character-unstructured-note"
    >
      Narrative character — items, resources, and strikes earned in play appear
      below.
    </p>
  {/if}

  {#if character.abilities.length > 0}
    {@render numericSection(
      "Abilities",
      "solo-character-abilities",
      character.abilities,
    )}
  {/if}

  {@render inventorySection()}

  {#if character.conditions.length > 0}
    {@render conditionsSection()}
  {/if}

  {#if character.resources.length > 0}
    {@render numericSection(
      "Resources",
      "solo-character-resources",
      character.resources,
    )}
  {/if}

  {#if character.dicePresets.length > 0}
    {@render dicePresetsSection()}
  {/if}
</div>
