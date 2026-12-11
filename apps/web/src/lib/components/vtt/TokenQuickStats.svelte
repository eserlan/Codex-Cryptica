<script lang="ts">
  import type { Entity, StatSheetField } from "schema";
  import { vault } from "#lib/stores/vault.svelte.js";
  import {
    computeAdjustedCounterValue,
    rollStatSheetDiceField,
    rollStatSheetDicePoolField,
  } from "#lib/utils/stat-sheet-field-actions.js";
  import { resolveSheetFieldControls } from "../stats/field-controls.js";
  import EsserCheckPanel from "../stats/esser/EsserCheckPanel.svelte";
  import { esserSheetActions } from "../stats/esser/esser-sheet-actions.js";

  let { entity }: { entity: Entity } = $props();

  const readOnly = $derived(vault.isGuest);
  const fields = $derived(entity.statSheet?.fields ?? []);
  // System counters (ToV Luck/Doom, ESSER Strikes) are always shown so the
  // token and the sheet never diverge (#5839).
  const fieldControls = $derived(
    resolveSheetFieldControls(entity.statSheet?.templateId, fields, "token"),
  );
  const favorited = $derived(
    fields.filter(
      (f: StatSheetField) =>
        (f.favorite && f.type !== "heading") ||
        fieldControls.get(f.id)?.pinOnToken === true,
    ),
  );

  function setCounterValue(field: StatSheetField, value: number) {
    persistFields(
      fields.map((f: StatSheetField) =>
        f.id === field.id ? { ...f, value } : f,
      ),
    );
  }

  // #5839: ESSER tokens can open a compact check panel.
  const esser = $derived(
    esserSheetActions(entity.statSheet?.templateId, fields, (fieldId, value) =>
      persistFields(
        fields.map((f: StatSheetField) =>
          f.id === fieldId ? { ...f, value } : f,
        ),
      ),
    ),
  );
  let checkOpen = $state(false);

  function persistFields(nextFields: StatSheetField[]) {
    if (readOnly) return;
    vault.updateEntity(entity.id, {
      statSheet: {
        templateId: entity.statSheet?.templateId ?? null,
        fields: nextFields,
      },
    });
  }

  function adjustCounter(field: StatSheetField, direction: 1 | -1) {
    if (readOnly) return;
    const next = computeAdjustedCounterValue(field, direction);
    persistFields(
      fields.map((f: StatSheetField) =>
        f.id === field.id ? { ...f, value: next } : f,
      ),
    );
  }

  function rollDice(field: StatSheetField) {
    void rollStatSheetDiceField(field);
  }
</script>

<!-- fallow-ignore-next-line complexity -->
{#if favorited.length > 0}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="flex flex-col gap-1.5 rounded-lg border border-theme-border bg-theme-bg/50 p-2"
    ondblclick={(e) => e.stopPropagation()}
    onclick={(e) => e.stopPropagation()}
    data-testid="token-quick-stats"
  >
    {#each favorited as field (field.id)}
      {#if fieldControls.get(field.id)}
        {@const control = fieldControls.get(field.id)!}
        <control.component
          {field}
          {readOnly}
          onChange={(value: number) => setCounterValue(field, value)}
          testIdPrefix={control.testIdPrefix}
        />
      {:else if field.type === "counter"}
        <div
          class="flex items-center justify-between gap-2 text-xs"
          data-testid="token-quick-stats-counter"
        >
          <span class="text-theme-text">{field.label}</span>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="flex h-5 w-5 items-center justify-center rounded border border-theme-border text-theme-muted hover:border-theme-primary hover:text-theme-primary disabled:opacity-40"
              onclick={() => adjustCounter(field, -1)}
              disabled={readOnly}
              aria-label={`Decrease ${field.label}`}
            >
              <span class="icon-[lucide--minus] h-3 w-3" aria-hidden="true"
              ></span>
            </button>
            <span
              class="min-w-[2rem] text-center font-bold text-theme-text"
              data-testid="token-quick-stats-counter-value"
            >
              {typeof field.value === "number" ? field.value : 0}
            </span>
            <button
              type="button"
              class="flex h-5 w-5 items-center justify-center rounded border border-theme-border text-theme-muted hover:border-theme-primary hover:text-theme-primary disabled:opacity-40"
              onclick={() => adjustCounter(field, 1)}
              disabled={readOnly}
              aria-label={`Increase ${field.label}`}
            >
              <span class="icon-[lucide--plus] h-3 w-3" aria-hidden="true"
              ></span>
            </button>
          </div>
        </div>
      {:else if field.type === "dice"}
        <div
          class="flex items-center justify-between gap-2 text-xs"
          data-testid="token-quick-stats-dice"
        >
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-theme-text font-medium truncate"
              >{field.label}</span
            >
            <input
              type="number"
              class="w-14 rounded border border-theme-border bg-theme-bg px-1 py-0.5 text-center text-xs font-bold text-theme-text disabled:opacity-40"
              value={typeof field.value === "number" ? field.value : ""}
              disabled={readOnly}
              placeholder="Tgt"
              aria-label={`Target number for ${field.label}`}
              oninput={(e) => {
                if (readOnly) return;
                const val =
                  (e.target as HTMLInputElement).value === ""
                    ? undefined
                    : Number((e.target as HTMLInputElement).value);
                persistFields(
                  fields.map((f: StatSheetField) =>
                    f.id === field.id ? { ...f, value: val } : f,
                  ),
                );
              }}
            />
            <span class="text-micro text-theme-muted font-mono shrink-0"
              >- {field.formula || "1d100"}</span
            >
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              class="flex h-6 w-6 items-center justify-center rounded border border-theme-border text-theme-muted hover:border-theme-primary hover:text-theme-primary"
              onclick={() => rollDice(field)}
              aria-label={`Roll ${field.label}`}
              data-testid="token-quick-stats-dice-roll"
            >
              <span class="icon-[lucide--dices] h-3.5 w-3.5" aria-hidden="true"
              ></span>
            </button>
          </div>
        </div>
      {:else if field.type === "dice-pool"}
        <div
          class="flex items-center justify-between gap-2 text-xs"
          data-testid="token-quick-stats-dice-pool"
        >
          <div class="flex items-center gap-1 min-w-0">
            <span class="text-theme-text font-medium truncate"
              >{field.label}</span
            >
            <button
              type="button"
              class="flex h-4 w-4 items-center justify-center rounded border border-theme-border text-theme-text hover:border-theme-primary hover:text-theme-primary disabled:opacity-40"
              onclick={() => adjustCounter(field, -1)}
              disabled={readOnly ||
                (field.min !== undefined &&
                  (typeof field.value === "number" ? field.value : 0) <=
                    field.min)}
              aria-label={`Decrease ${field.label}`}
            >
              <span class="icon-[lucide--minus] h-2.5 w-2.5" aria-hidden="true"
              ></span>
            </button>
            <span
              class="min-w-[1.25rem] text-center font-bold text-theme-text"
              data-testid="token-quick-stats-pool-count"
            >
              {typeof field.value === "number" ? field.value : 0}
            </span>
            <button
              type="button"
              class="flex h-4 w-4 items-center justify-center rounded border border-theme-border text-theme-text hover:border-theme-primary hover:text-theme-primary disabled:opacity-40"
              onclick={() => adjustCounter(field, 1)}
              disabled={readOnly ||
                (field.max !== undefined &&
                  (typeof field.value === "number" ? field.value : 0) >=
                    field.max)}
              aria-label={`Increase ${field.label}`}
            >
              <span class="icon-[lucide--plus] h-2.5 w-2.5" aria-hidden="true"
              ></span>
            </button>
            <span class="text-micro font-mono text-theme-text">
              {field.formula || "d6"}
            </span>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              class="flex h-6 w-6 items-center justify-center rounded border border-theme-border text-theme-text hover:border-theme-primary hover:text-theme-primary disabled:opacity-40"
              onclick={() => rollStatSheetDicePoolField(field)}
              disabled={(typeof field.value === "number" ? field.value : 0) <=
                0}
              aria-label={(typeof field.value === "number" ? field.value : 0) <=
              0
                ? `Cannot roll ${field.label}: pool count is 0`
                : `Roll ${field.label}`}
              title={(typeof field.value === "number" ? field.value : 0) <= 0
                ? "Dice pool count must be greater than zero to roll"
                : undefined}
              data-testid="token-quick-stats-pool-roll"
            >
              <span class="icon-[lucide--dices] h-3.5 w-3.5" aria-hidden="true"
              ></span>
            </button>
          </div>
        </div>
      {:else if field.type === "number"}
        <div
          class="flex items-center justify-between gap-2 text-xs"
          data-testid="token-quick-stats-number"
        >
          <span class="text-theme-text">{field.label}</span>
          <input
            type="number"
            aria-label={field.label}
            class="w-16 rounded border border-theme-border bg-theme-bg px-1 py-0.5 text-right font-mono text-xs text-theme-text disabled:opacity-40"
            value={typeof field.value === "number" ? field.value : 0}
            disabled={readOnly}
            oninput={(e) => {
              if (readOnly) return;
              const val = Number((e.target as HTMLInputElement).value) || 0;
              persistFields(
                fields.map((f: StatSheetField) =>
                  f.id === field.id ? { ...f, value: val } : f,
                ),
              );
            }}
          />
        </div>
      {:else if field.type === "text" || field.type === "longtext"}
        <div
          class="flex items-center justify-between gap-2 text-xs"
          data-testid="token-quick-stats-text"
        >
          <span class="text-theme-text">{field.label}</span>
          <span class="font-medium text-theme-text">{field.value ?? "—"}</span>
        </div>
      {/if}
    {/each}
    {#if esser}
      <button
        type="button"
        class="flex h-8 items-center gap-1 self-start rounded border border-theme-text/70 px-2 text-xs text-theme-text hover:border-theme-primary"
        aria-expanded={checkOpen}
        onclick={() => (checkOpen = !checkOpen)}
        data-testid="token-esser-check-toggle"
      >
        <span class="icon-[lucide--dices] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Check
      </button>
      {#if checkOpen}
        <EsserCheckPanel
          {fields}
          templateId={entity.statSheet?.templateId}
          title={entity.title}
          compact
          onApplyStrike={readOnly ? undefined : esser.applyStrike}
          testIdPrefix="token-esser-check"
        />
      {/if}
    {/if}
  </div>
{:else}
  <p class="text-micro text-theme-muted" data-testid="token-quick-stats-empty">
    Star HP or a skill on the stat sheet to pin it here.
  </p>
{/if}
