<script lang="ts">
  import type { Entity, StatSheetField } from "schema";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { statSheetTemplates } from "#lib/stores/stat-sheet-templates.svelte.js";
  import {
    applyDerivedModifiers,
    computeAdjustedCounterValue,
    rollStatSheetDiceField,
    rollStatSheetDicePoolField,
    type DiceRollDisplay,
  } from "#lib/utils/stat-sheet-field-actions.js";
  import DiceBreakdownDisclosure from "#lib/components/dice/DiceBreakdownDisclosure.svelte";
  import {
    type IdGenerator,
    systemIdGenerator,
  } from "#lib/utils/runtime-deps.js";
  import ItemTableNode from "./presentation/nodes/ItemTableNode.svelte";
  import { computeEffectiveValues } from "@codex/stat-sheet-engine";
  import { resolveSheetFieldControls } from "./field-controls.js";
  import EsserCheckPanel from "./esser/EsserCheckPanel.svelte";
  import { esserSheetActions } from "./esser/esser-sheet-actions.js";
  import EffectiveValueNote from "./EffectiveValueNote.svelte";

  let {
    entity,
    onOpenEditor = () => {},
    idGenerator = systemIdGenerator,
  }: {
    entity: Entity;
    onOpenEditor?: () => void;
    idGenerator?: IdGenerator;
  } = $props();

  const readOnly = $derived(vault.isGuest);
  const fields = $derived(entity.statSheet?.fields ?? []);
  // #5839: system counters (ToV Luck/Doom, ESSER Strikes) get their own control.
  const fieldControls = $derived(
    resolveSheetFieldControls(
      entity.statSheet?.templateId,
      fields,
      "stat-sheet",
    ),
  );
  // #5839: ESSER sheets get a check panel and skill-row roll shortcuts.
  const esser = $derived(
    esserSheetActions(entity.statSheet?.templateId, fields, (fieldId, value) =>
      updateFieldValue(fieldId, value),
    ),
  );
  let esserPrefill = $state<{ skillKey: string; nonce: number } | null>(null);
  const effectiveValues = $derived(
    computeEffectiveValues(fields, entity.traitSelections ?? []),
  );

  // Surfaced in the empty state so entities created *before* a category
  // default was configured (or that just never got one applied) still have
  // a one-click path to it, instead of requiring a trip to Settings.
  const categoryDefaultTemplate = $derived.by(() => {
    const templateId = statSheetTemplates.categoryDefaults[entity.type];
    if (!templateId) return null;
    return (
      statSheetTemplates.allTemplates.find((t) => t.id === templateId) ?? null
    );
  });

  function applyDefaultTemplate() {
    if (!categoryDefaultTemplate) return;
    vault.updateEntity(entity.id, {
      statSheet: {
        templateId: categoryDefaultTemplate.id,
        fields: statSheetTemplates.cloneTemplateFields(categoryDefaultTemplate),
      },
    });
  }

  // Self-heals data saved before templates were guaranteed to produce
  // globally-unique field ids (e.g. appending two built-in templates that
  // both used "hp"). Duplicate ids break `field.id`-keyed mutations — every
  // field sharing an id would update together — so any duplicate found on
  // load is silently regenerated and persisted once.
  $effect(() => {
    if (readOnly) return;
    const seen = new Set<string>();
    let hasDuplicates = false;
    for (const field of fields) {
      if (seen.has(field.id)) {
        hasDuplicates = true;
        break;
      }
      seen.add(field.id);
    }
    if (!hasDuplicates) return;

    const usedIds = new Set<string>();
    const deduped = fields.map((field: StatSheetField) => {
      if (!usedIds.has(field.id)) {
        usedIds.add(field.id);
        return field;
      }
      let newId = `field-${idGenerator.uuid()}`;
      while (usedIds.has(newId)) {
        newId = `field-${idGenerator.uuid()}`;
      }
      usedIds.add(newId);
      return { ...field, id: newId };
    });
    persistFields(deduped);
  });

  function persistFields(nextFields: StatSheetField[]) {
    if (readOnly) return;
    vault.updateEntity(entity.id, {
      statSheet: {
        templateId: entity.statSheet?.templateId ?? null,
        fields: applyDerivedModifiers(nextFields),
      },
    });
  }

  function updateFieldValue(
    fieldId: string,
    value: number | string | boolean | undefined,
  ) {
    persistFields(
      fields.map((f: StatSheetField) =>
        f.id === fieldId ? { ...f, value } : f,
      ),
    );
  }

  function updateField(fieldId: string, updates: Partial<StatSheetField>) {
    persistFields(
      fields.map((field: StatSheetField) =>
        field.id === fieldId ? { ...field, ...updates } : field,
      ),
    );
  }

  function adjustCounter(field: StatSheetField, direction: 1 | -1) {
    if (readOnly) return;
    updateFieldValue(field.id, computeAdjustedCounterValue(field, direction));
  }

  function toggleHeading(field: StatSheetField) {
    if (readOnly) return;
    persistFields(
      fields.map((f: StatSheetField) =>
        f.id === field.id ? { ...f, collapsed: !f.collapsed } : f,
      ),
    );
  }

  function toggleFavorite(field: StatSheetField) {
    if (readOnly) return;
    persistFields(
      fields.map((f: StatSheetField) =>
        f.id === field.id ? { ...f, favorite: !f.favorite } : f,
      ),
    );
  }

  // Only one field can be the token's health bar at a time, so setting it
  // on one field clears it from every other field in the same pass.
  function setBarField(field: StatSheetField) {
    if (readOnly) return;
    const next = field.barField ? null : field.id;
    persistFields(
      fields.map((f: StatSheetField) =>
        f.type === "counter" ? { ...f, barField: f.id === next } : f,
      ),
    );
  }

  // A field is hidden when it falls under a collapsed heading, i.e. any
  // heading preceding it (before the next heading) is collapsed.
  const visibleFieldIds = $derived.by(() => {
    const visible = new Set<string>();
    let collapsed = false;
    for (const field of fields as StatSheetField[]) {
      if (field.type === "heading") {
        collapsed = !!field.collapsed;
        visible.add(field.id);
        continue;
      }
      if (!collapsed) visible.add(field.id);
    }
    return visible;
  });

  let poolRollResults = $state<Record<string, DiceRollDisplay>>({});

  function rollDice(field: StatSheetField) {
    if (!field.formula) return;
    void rollStatSheetDiceField(field);
  }

  async function rollDicePool(field: StatSheetField) {
    const res = await rollStatSheetDicePoolField(field);
    poolRollResults = { ...poolRollResults, [field.id]: res };
  }
</script>

{#snippet skillRollShortcut(row: Record<string, unknown>, rIdx: number)}
  <button
    type="button"
    class="inline-flex h-8 w-8 items-center justify-center rounded border border-transparent text-theme-text hover:border-theme-primary"
    onclick={() =>
      (esserPrefill = {
        skillKey: String(rIdx),
        nonce: (esserPrefill?.nonce ?? 0) + 1,
      })}
    aria-label={`Set up a check with ${String(row.alias || row.skill || "this skill")}`}
    data-testid="stat-sheet-esser-skill-roll"
  >
    <span class="icon-[lucide--dices] h-3.5 w-3.5" aria-hidden="true"></span>
  </button>
{/snippet}

<!-- fallow-ignore-next-line complexity -->
{#if fields.length === 0}
  <div
    class="flex flex-col items-center gap-3 py-8 text-center"
    data-testid="stat-sheet-empty"
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--list-checks] h-8 w-8 text-theme-muted"
    ></span>
    <p class="max-w-xs text-xs text-theme-muted">
      No stats added yet. Add fields manually or apply a template to get
      started.
    </p>
    {#if !readOnly}
      <div class="flex items-center gap-2">
        {#if categoryDefaultTemplate}
          <button
            type="button"
            class="rounded border border-theme-primary px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-theme-primary hover:bg-theme-primary/10"
            onclick={applyDefaultTemplate}
            data-testid="stat-sheet-apply-default"
          >
            Apply Default: {categoryDefaultTemplate.name}
          </button>
        {/if}
        <button
          type="button"
          class="rounded border border-theme-border px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-theme-muted hover:border-theme-primary hover:text-theme-primary"
          onclick={onOpenEditor}
          data-testid="stat-sheet-add-fields"
        >
          Add Fields
        </button>
      </div>
    {/if}
  </div>
{:else}
  <div class="flex flex-col gap-2" data-testid="stat-sheet-view">
    {#if esser}
      <EsserCheckPanel
        {fields}
        templateId={entity.statSheet?.templateId}
        title={entity.title}
        prefill={esserPrefill}
        onApplyStrike={readOnly ? undefined : esser.applyStrike}
        testIdPrefix="stat-sheet-esser-check"
      />
    {/if}
    {#each fields as field, index (`${field.id}-${index}`)}
      {#if visibleFieldIds.has(field.id)}
        {#if field.type === "heading"}
          <button
            type="button"
            class="mt-2 flex w-full items-center gap-2 border-b border-theme-border pb-1 text-left text-micro font-bold uppercase tracking-widest text-theme-muted hover:text-theme-primary"
            onclick={() => toggleHeading(field)}
            data-testid="stat-sheet-heading"
            aria-expanded={!field.collapsed}
          >
            <span
              class="icon-[lucide--chevron-right] h-3.5 w-3.5 transition-transform {field.collapsed
                ? ''
                : 'rotate-90'}"
              aria-hidden="true"
            ></span>
            {field.label}
          </button>
        {:else if fieldControls.get(field.id)}
          {@const control = fieldControls.get(field.id)!}
          <control.component
            {field}
            {readOnly}
            onChange={(value: number) => updateFieldValue(field.id, value)}
            testIdPrefix={control.testIdPrefix}
          />
        {:else if field.type === "counter"}
          <div
            class="flex flex-wrap items-center justify-between gap-2 rounded border border-theme-border px-2 py-1.5"
            data-testid="stat-sheet-counter"
          >
            <span class="text-xs text-theme-text">{field.label}</span>
            <div class="ml-auto flex items-center gap-2">
              {#if !readOnly}
                <button
                  type="button"
                  class="flex h-6 w-6 items-center justify-center rounded border transition-colors {field.favorite
                    ? 'border-theme-primary/30 bg-theme-primary/10 text-theme-primary'
                    : 'border-transparent text-theme-muted hover:border-theme-primary/40 hover:text-theme-primary'}"
                  onclick={() => toggleFavorite(field)}
                  aria-label={field.favorite
                    ? `Unpin ${field.label} from token quick stats`
                    : `Pin ${field.label} to token quick stats`}
                  aria-pressed={!!field.favorite}
                  data-testid="stat-sheet-favorite-toggle"
                >
                  <span
                    class="icon-[lucide--star] h-3.5 w-3.5"
                    class:fill-theme-primary={field.favorite}
                    aria-hidden="true"
                  ></span>
                </button>
                <button
                  type="button"
                  class="flex h-6 w-6 items-center justify-center rounded border transition-colors {field.barField
                    ? 'border-theme-primary/30 bg-theme-primary/10 text-theme-primary'
                    : 'border-transparent text-theme-muted hover:border-theme-primary/40 hover:text-theme-primary'}"
                  onclick={() => setBarField(field)}
                  aria-label={field.barField
                    ? `Stop showing ${field.label} as the token health bar`
                    : `Show ${field.label} as the token health bar`}
                  aria-pressed={!!field.barField}
                  data-testid="stat-sheet-bar-toggle"
                >
                  <span
                    class="icon-[lucide--heart] h-3.5 w-3.5"
                    class:fill-theme-primary={field.barField}
                    aria-hidden="true"
                  ></span>
                </button>
              {/if}
              <button
                type="button"
                class="flex h-6 w-6 items-center justify-center rounded border border-theme-border text-theme-muted hover:border-theme-primary hover:text-theme-primary disabled:opacity-40"
                onclick={() => adjustCounter(field, -1)}
                disabled={readOnly}
                aria-label={`Decrease ${field.label}`}
              >
                <span class="icon-[lucide--minus] h-3 w-3" aria-hidden="true"
                ></span>
              </button>
              <span
                class="min-w-[2.5rem] text-center text-sm font-bold text-theme-text"
                data-testid="stat-sheet-counter-value"
              >
                {typeof field.value === "number" ? field.value : 0}
              </span>
              <button
                type="button"
                class="flex h-6 w-6 items-center justify-center rounded border border-theme-border text-theme-muted hover:border-theme-primary hover:text-theme-primary disabled:opacity-40"
                onclick={() => adjustCounter(field, 1)}
                disabled={readOnly}
                aria-label={`Increase ${field.label}`}
              >
                <span class="icon-[lucide--plus] h-3 w-3" aria-hidden="true"
                ></span>
              </button>
            </div>
          </div>
        {:else if field.type === "number"}
          <div
            class="flex items-center justify-between gap-2 rounded border border-theme-border px-2 py-1.5"
          >
            <span class="text-xs text-theme-text">{field.label}</span>
            <div class="flex items-center gap-2">
              {#if !readOnly}
                <button
                  type="button"
                  class="flex h-6 w-6 items-center justify-center rounded border transition-colors {field.favorite
                    ? 'border-theme-primary/30 bg-theme-primary/10 text-theme-primary'
                    : 'border-transparent text-theme-muted hover:border-theme-primary/40 hover:text-theme-primary'}"
                  onclick={() => toggleFavorite(field)}
                  aria-label={field.favorite
                    ? `Unpin ${field.label} from token quick stats`
                    : `Pin ${field.label} to token quick stats`}
                  aria-pressed={!!field.favorite}
                  data-testid="stat-sheet-favorite-toggle"
                >
                  <span
                    class="icon-[lucide--star] h-3.5 w-3.5"
                    class:fill-theme-primary={field.favorite}
                    aria-hidden="true"
                  ></span>
                </button>
              {/if}
              <input
                type="number"
                aria-label={field.label}
                class="w-20 rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-right text-xs text-theme-text disabled:opacity-40"
                value={typeof field.value === "number" ? field.value : ""}
                disabled={readOnly}
                oninput={(e) =>
                  updateFieldValue(
                    field.id,
                    Number((e.target as HTMLInputElement).value) || 0,
                  )}
              />
            </div>
            {#if effectiveValues.get(field.id)}
              <EffectiveValueNote effective={effectiveValues.get(field.id)!} />
            {/if}
          </div>
        {:else if field.type === "text"}
          <div
            class="flex items-center justify-between gap-2 rounded border border-theme-border px-2 py-1.5"
          >
            <span class="text-xs text-theme-text">{field.label}</span>
            <div class="flex items-center gap-2">
              {#if !readOnly}
                <button
                  type="button"
                  class="flex h-6 w-6 items-center justify-center rounded border transition-colors {field.favorite
                    ? 'border-theme-primary/30 bg-theme-primary/10 text-theme-primary'
                    : 'border-transparent text-theme-muted hover:border-theme-primary/40 hover:text-theme-primary'}"
                  onclick={() => toggleFavorite(field)}
                  aria-label={field.favorite
                    ? `Unpin ${field.label} from token quick stats`
                    : `Pin ${field.label} to token quick stats`}
                  aria-pressed={!!field.favorite}
                  data-testid="stat-sheet-favorite-toggle"
                >
                  <span
                    class="icon-[lucide--star] h-3.5 w-3.5"
                    class:fill-theme-primary={field.favorite}
                    aria-hidden="true"
                  ></span>
                </button>
              {/if}
              <input
                type="text"
                aria-label={field.label}
                class="w-40 rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-right text-xs text-theme-text disabled:opacity-40"
                value={typeof field.value === "string" ? field.value : ""}
                disabled={readOnly}
                oninput={(e) =>
                  updateFieldValue(
                    field.id,
                    (e.target as HTMLInputElement).value,
                  )}
              />
            </div>
          </div>
        {:else if field.type === "longtext"}
          <div
            class="flex flex-col gap-1 rounded border border-theme-border px-2 py-1.5"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs text-theme-text">{field.label}</span>
              {#if !readOnly}
                <button
                  type="button"
                  class="flex h-6 w-6 items-center justify-center rounded border transition-colors {field.favorite
                    ? 'border-theme-primary/30 bg-theme-primary/10 text-theme-primary'
                    : 'border-transparent text-theme-muted hover:border-theme-primary/40 hover:text-theme-primary'}"
                  onclick={() => toggleFavorite(field)}
                  aria-label={field.favorite
                    ? `Unpin ${field.label} from token quick stats`
                    : `Pin ${field.label} to token quick stats`}
                  aria-pressed={!!field.favorite}
                  data-testid="stat-sheet-favorite-toggle"
                >
                  <span
                    class="icon-[lucide--star] h-3.5 w-3.5"
                    class:fill-theme-primary={field.favorite}
                    aria-hidden="true"
                  ></span>
                </button>
              {/if}
            </div>
            <textarea
              aria-label={field.label}
              class="w-full resize-y rounded border border-theme-border bg-theme-bg px-1.5 py-1 text-xs text-theme-text disabled:opacity-40"
              rows="3"
              disabled={readOnly}
              value={typeof field.value === "string" ? field.value : ""}
              oninput={(e) =>
                updateFieldValue(
                  field.id,
                  (e.target as HTMLTextAreaElement).value,
                )}></textarea>
          </div>
        {:else if field.type === "dice"}
          <div
            class="flex flex-col gap-1 rounded border border-theme-border px-2 py-1.5"
            data-testid="stat-sheet-dice"
          >
            <span class="text-xs text-theme-text font-medium truncate"
              >{field.label}</span
            >
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 min-w-0">
                <input
                  type="number"
                  class="w-16 rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-center text-xs font-bold text-theme-text disabled:opacity-40"
                  value={typeof field.value === "number" ? field.value : ""}
                  disabled={readOnly}
                  placeholder="Target"
                  aria-label={`Target number for ${field.label}`}
                  oninput={(e) =>
                    updateFieldValue(
                      field.id,
                      (e.target as HTMLInputElement).value === ""
                        ? undefined
                        : Number((e.target as HTMLInputElement).value),
                    )}
                />
                <span class="text-xs text-theme-muted font-mono shrink-0"
                  >- {field.formula || "1d100"}</span
                >
              </div>
              <div class="flex items-center gap-2 shrink-0">
                {#if !readOnly}
                  <button
                    type="button"
                    class="flex h-6 w-6 items-center justify-center rounded border transition-colors {field.favorite
                      ? 'border-theme-primary/30 bg-theme-primary/10 text-theme-primary'
                      : 'border-transparent text-theme-muted hover:border-theme-primary/40 hover:text-theme-primary'}"
                    onclick={() => toggleFavorite(field)}
                    aria-label={field.favorite
                      ? `Unpin ${field.label} from token quick stats`
                      : `Pin ${field.label} to token quick stats`}
                    aria-pressed={!!field.favorite}
                    data-testid="stat-sheet-favorite-toggle"
                  >
                    <span
                      class="icon-[lucide--star] h-3.5 w-3.5"
                      class:fill-theme-primary={field.favorite}
                      aria-hidden="true"
                    ></span>
                  </button>
                {/if}
                <button
                  type="button"
                  class="flex h-7 w-7 items-center justify-center rounded border border-theme-border text-theme-muted hover:border-theme-primary hover:text-theme-primary"
                  onclick={() => rollDice(field)}
                  aria-label={`Roll ${field.label}`}
                  data-testid="stat-sheet-dice-roll"
                >
                  <span class="icon-[lucide--dices] h-4 w-4" aria-hidden="true"
                  ></span>
                </button>
              </div>
            </div>
          </div>
        {:else if field.type === "dice-pool"}
          <div
            class="flex flex-col gap-1.5 rounded border border-theme-border px-2 py-1.5"
            data-testid="stat-sheet-dice-pool"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-medium text-theme-text truncate"
                >{field.label}</span
              >
              {#if !readOnly}
                <button
                  type="button"
                  class="flex h-6 w-6 items-center justify-center rounded border transition-colors {field.favorite
                    ? 'border-theme-primary/30 bg-theme-primary/10 text-theme-text'
                    : 'border-transparent text-theme-text hover:border-theme-primary/40 hover:text-theme-primary'}"
                  onclick={() => toggleFavorite(field)}
                  aria-label={field.favorite
                    ? `Unpin ${field.label} from token quick stats`
                    : `Pin ${field.label} to token quick stats`}
                  aria-pressed={!!field.favorite}
                  data-testid="stat-sheet-favorite-toggle"
                >
                  <span
                    class="icon-[lucide--star] h-3.5 w-3.5"
                    class:fill-theme-primary={field.favorite}
                    aria-hidden="true"
                  ></span>
                </button>
              {/if}
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  class="flex h-6 w-6 items-center justify-center rounded border border-theme-border text-theme-text hover:border-theme-primary hover:text-theme-primary disabled:opacity-40"
                  onclick={() => adjustCounter(field, -1)}
                  disabled={readOnly ||
                    (field.min !== undefined &&
                      (typeof field.value === "number" ? field.value : 0) <=
                        field.min)}
                  aria-label={`Decrease ${field.label} pool size`}
                  data-testid="stat-sheet-dice-pool-decrease"
                >
                  <span class="icon-[lucide--minus] h-3 w-3" aria-hidden="true"
                  ></span>
                </button>
                <span
                  class="min-w-[1.75rem] text-center text-sm font-bold text-theme-text"
                  data-testid="stat-sheet-dice-pool-count"
                >
                  {typeof field.value === "number" ? field.value : 0}
                </span>
                <button
                  type="button"
                  class="flex h-6 w-6 items-center justify-center rounded border border-theme-border text-theme-text hover:border-theme-primary hover:text-theme-primary disabled:opacity-40"
                  onclick={() => adjustCounter(field, 1)}
                  disabled={readOnly ||
                    (field.max !== undefined &&
                      (typeof field.value === "number" ? field.value : 0) >=
                        field.max)}
                  aria-label={`Increase ${field.label} pool size`}
                  data-testid="stat-sheet-dice-pool-increase"
                >
                  <span class="icon-[lucide--plus] h-3 w-3" aria-hidden="true"
                  ></span>
                </button>

                {#if field.allowDieChange !== false}
                  <select
                    aria-label={`Die type for ${field.label}`}
                    class="rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-xs font-mono text-theme-text disabled:opacity-40"
                    disabled={readOnly}
                    value={field.formula || "d6"}
                    onchange={(e) =>
                      updateField(field.id, {
                        formula: (e.target as HTMLSelectElement).value,
                      })}
                    data-testid="stat-sheet-dice-pool-die-select"
                  >
                    {#each ["d4", "d6", "d8", "d10", "d12", "d20", "d100"] as d}
                      <option value={d}>{d}</option>
                    {/each}
                  </select>
                {:else}
                  <span
                    class="rounded border border-theme-border/60 bg-theme-bg px-1.5 py-0.5 font-mono text-xs text-theme-text"
                    data-testid="stat-sheet-dice-pool-die-badge"
                  >
                    {field.formula || "d6"}
                  </span>
                {/if}
              </div>

              <div class="flex items-center gap-2">
                {#if poolRollResults[field.id]}
                  <span
                    class="text-xs font-bold {poolRollResults[field.id].isError
                      ? 'text-theme-danger'
                      : 'text-theme-text'}"
                    data-testid="stat-sheet-dice-pool-result-text"
                  >
                    {poolRollResults[field.id].text}
                  </span>
                {/if}
                <button
                  type="button"
                  class="flex h-7 items-center gap-1.5 rounded border border-theme-border px-2 text-xs text-theme-text hover:border-theme-primary hover:text-theme-primary disabled:opacity-40"
                  onclick={() => rollDicePool(field)}
                  disabled={(typeof field.value === "number"
                    ? field.value
                    : 0) <= 0}
                  aria-label={(typeof field.value === "number"
                    ? field.value
                    : 0) <= 0
                    ? `Cannot roll ${field.label}: pool count is 0`
                    : `Roll ${field.label} dice pool`}
                  title={(typeof field.value === "number" ? field.value : 0) <=
                  0
                    ? "Dice pool count must be greater than zero to roll"
                    : undefined}
                  data-testid="stat-sheet-dice-pool-roll"
                >
                  <span class="icon-[lucide--dices] h-4 w-4" aria-hidden="true"
                  ></span>
                  <span class="font-medium">Roll</span>
                </button>
              </div>
            </div>

            {#if poolRollResults[field.id]?.roll?.parts}
              <DiceBreakdownDisclosure
                parts={poolRollResults[field.id].roll?.parts}
                total={poolRollResults[field.id].roll?.total ?? 0}
                formula={poolRollResults[field.id].roll?.formula}
              />
            {/if}
          </div>
        {:else if field.type === "item-table"}
          <ItemTableNode
            {field}
            rowAction={esser?.isSkillsField(field)
              ? skillRollShortcut
              : undefined}
            rowActionLabel="Roll"
            catalogue={readOnly && field.stockLedger === true}
            context={{
              fields,
              readOnly,
              entityId: entity.id,
              mode: "view",
              sectionKeys: new Map(),
              isSectionCollapsed: () => false,
              onToggleSection: () => {},
              onUpdateFieldValue: (fId, val) => updateFieldValue(fId, val),
              onUpdateField: (fId, updates) => updateField(fId, updates),
              onAdjustCounter: () => {},
            }}
          />
        {/if}
      {/if}
    {/each}
    {#if !readOnly}
      <button
        type="button"
        class="mt-2 self-start text-micro font-bold uppercase tracking-wide text-theme-muted hover:text-theme-primary"
        onclick={onOpenEditor}
        data-testid="stat-sheet-edit-layout"
      >
        Edit Layout
      </button>
    {/if}
  </div>
{/if}
