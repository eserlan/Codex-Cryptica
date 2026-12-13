<script lang="ts">
  import { untrack } from "svelte";
  import type { StatSheetField } from "schema";
  import {
    ESSER_ATTRIBUTE_LABELS,
    ESSER_INTERFACE_SKILL,
    esserAttributeValue,
    esserSkillOptions,
    isEsserCharacterTemplate,
    readEsserAdversary,
    type EsserAttribute,
    type EsserStrikeChange,
  } from "@codex/stat-sheet-engine";
  import {
    ESSER_ROLL_FAILED,
    type EsserCheckOutcome,
    type EsserCheckService,
  } from "#lib/services/esser/esser-check-service.js";
  import { esserCheckService } from "#lib/services/esser/esser-check-service.default.js";
  import EsserCheckResult from "./EsserCheckResult.svelte";
  import EsserCharacterPicks from "./EsserCharacterPicks.svelte";
  import EsserOpponentFields from "./EsserOpponentFields.svelte";
  import EsserModeToggle from "./EsserModeToggle.svelte";
  import { buildEsserCheckRequest } from "./esser-check-request.js";
  import { ESSER_INPUT_CLASS, ESSER_LABEL_CLASS } from "./esser-styles.js";

  let {
    fields,
    templateId,
    title = "",
    compact = false,
    prefill = null,
    onApplyStrike,
    service = esserCheckService,
    testIdPrefix = "esser-check",
  }: {
    fields: StatSheetField[];
    templateId: string | null | undefined;
    /** Entity name, used to label NPC rolls. */
    title?: string;
    compact?: boolean;
    /** Set by a skill row's roll icon; a new nonce re-applies it. */
    prefill?: { skillKey: string; nonce: number } | null;
    /** Absent for read-only viewers. */
    onApplyStrike?: () => EsserStrikeChange | null;
    service?: Pick<EsserCheckService, "run">;
    testIdPrefix?: string;
  } = $props();

  const uid = $props.id();
  const isCharacter = $derived(isEsserCharacterTemplate(templateId));
  const skills = $derived(esserSkillOptions(fields));
  const adversary = $derived(readEsserAdversary(fields).adversary);

  let mode = $state<"standard" | "opposed">("standard");
  let skillKey = $state("untrained");
  let attribute = $state<EsserAttribute>("might");
  let typedRoll = $state("");
  let opponentKind = $state<"roll" | "total">("roll");
  let opponentBonus = $state("");
  let opponentTyped = $state("");
  let opponentTotal = $state("");
  let running = $state(false);
  // One message at a time: an error (no result) or a warning (with one).
  let message = $state<{ kind: "error" | "warning"; text: string } | null>(
    null,
  );
  let result = $state<EsserCheckOutcome | null>(null);

  const skill = $derived(
    skills.find((s) => s.key === skillKey) ?? skills[skills.length - 1],
  );
  const isInterface = $derived(
    skill.name.toLowerCase() === ESSER_INTERFACE_SKILL,
  );
  const bonus = $derived(
    isCharacter
      ? esserAttributeValue(fields, attribute) + skill.tier
      : adversary.bonus,
  );
  const label = $derived(
    isCharacter
      ? `${skill.label} + ${ESSER_ATTRIBUTE_LABELS[attribute]}`
      : `${title || "NPC"} (+${adversary.bonus})`,
  );

  function selectSkill(key: string) {
    skillKey = key;
    const picked = skills.find((s) => s.key === key);
    if (picked?.attribute) attribute = picked.attribute;
  }

  // Apply each prefill once, by nonce, and untracked: a sheet save rebuilds
  // `skills` and props, and must not reset an attribute the user picked.
  let appliedPrefillNonce: number | null = null;
  $effect(() => {
    const next = prefill;
    if (!next || next.nonce === appliedPrefillNonce) return;
    appliedPrefillNonce = next.nonce;
    untrack(() => selectSkill(next.skillKey));
  });

  async function roll() {
    if (running) return;
    running = true;
    message = null;
    // A new check replaces the old one, so a rejected entry never sits
    // beside an earlier result (or its Apply 1 Strike button).
    result = null;
    try {
      const outcome = await service.run(
        buildEsserCheckRequest({
          mode,
          label,
          bonus,
          typedRoll,
          opponentKind,
          opponentBonus,
          opponentTyped,
          opponentTotal,
        }),
      );
      if (outcome.ok) {
        result = outcome;
        if (outcome.warning) {
          message = { kind: "warning", text: outcome.warning };
        }
      } else {
        message = { kind: "error", text: outcome.reason };
      }
    } catch {
      message = { kind: "error", text: ESSER_ROLL_FAILED };
    } finally {
      running = false;
    }
  }
</script>

<div
  class="flex flex-col gap-2 rounded border border-theme-border p-2"
  data-testid={testIdPrefix}
>
  {#if !compact}
    <h3 class="text-micro font-bold uppercase tracking-wider text-theme-text">
      Make a check
    </h3>
  {/if}

  <EsserModeToggle bind:mode {testIdPrefix} />

  <div class="grid grid-cols-2 gap-2 {compact ? '' : 'sm:grid-cols-3'}">
    {#if isCharacter}
      <EsserCharacterPicks
        {fields}
        {skills}
        skillKey={skill.key}
        bind:attribute
        onSelectSkill={selectSkill}
        {testIdPrefix}
      />
    {:else}
      <p
        class="col-span-2 text-xs text-theme-text"
        data-testid="{testIdPrefix}-npc-bonus"
      >
        Bonus +{adversary.bonus}
      </p>
    {/if}
    <label class={ESSER_LABEL_CLASS} for="{uid}-typed">
      I rolled (optional)
      <input
        id="{uid}-typed"
        class={ESSER_INPUT_CLASS}
        inputmode="numeric"
        placeholder="1-20"
        bind:value={typedRoll}
        data-testid="{testIdPrefix}-typed"
      />
    </label>
  </div>

  {#if isCharacter && isInterface && attribute !== "mind"}
    <p
      class="text-micro text-theme-text"
      data-testid="{testIdPrefix}-interface-note"
    >
      Interface is rolled with Mind.
    </p>
  {/if}

  {#if mode === "opposed"}
    <EsserOpponentFields
      bind:kind={opponentKind}
      bind:bonus={opponentBonus}
      bind:typed={opponentTyped}
      bind:total={opponentTotal}
      {testIdPrefix}
    />
  {/if}

  <button
    type="button"
    class="flex h-8 items-center justify-center gap-1 self-start rounded border border-theme-text/70 px-3 text-xs font-bold text-theme-text hover:border-theme-primary hover:text-theme-text disabled:cursor-not-allowed disabled:border-dashed"
    onclick={roll}
    disabled={running}
    data-testid="{testIdPrefix}-roll"
  >
    <span class="icon-[lucide--dices] h-3.5 w-3.5" aria-hidden="true"></span>
    Roll {label} ({bonus >= 0 ? `+${bonus}` : bonus})
  </button>

  {#if message}
    <p
      class="text-xs text-theme-text"
      role="alert"
      data-testid="{testIdPrefix}-{message.kind}"
    >
      {message.text}
    </p>
  {/if}

  {#if result}
    {#key result}
      <EsserCheckResult
        {result}
        trait={isCharacter ? "" : adversary.trait}
        {onApplyStrike}
        {testIdPrefix}
      />
    {/key}
  {/if}
</div>
