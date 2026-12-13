<script lang="ts">
  import type { StatSheetField } from "schema";
  import {
    ESSER_ATTRIBUTES,
    ESSER_ATTRIBUTE_LABELS,
    esserAttributeValue,
    type EsserAttribute,
    type EsserSkillOption,
  } from "@codex/stat-sheet-engine";
  import { ESSER_INPUT_CLASS, ESSER_LABEL_CLASS } from "./esser-styles.js";

  let {
    fields,
    skills,
    skillKey,
    attribute = $bindable(),
    onSelectSkill,
    testIdPrefix,
  }: {
    fields: StatSheetField[];
    skills: EsserSkillOption[];
    skillKey: string;
    attribute: EsserAttribute;
    onSelectSkill: (key: string) => void;
    testIdPrefix: string;
  } = $props();

  const uid = $props.id();
</script>

<label class={ESSER_LABEL_CLASS} for="{uid}-skill">
  Skill
  <select
    id="{uid}-skill"
    class={ESSER_INPUT_CLASS}
    value={skillKey}
    onchange={(e) => onSelectSkill(e.currentTarget.value)}
    data-testid="{testIdPrefix}-skill"
  >
    {#each skills as option (option.key)}
      <option value={option.key}>{option.label} (+{option.tier})</option>
    {/each}
  </select>
</label>
<label class={ESSER_LABEL_CLASS} for="{uid}-attribute">
  Attribute
  <select
    id="{uid}-attribute"
    class={ESSER_INPUT_CLASS}
    bind:value={attribute}
    data-testid="{testIdPrefix}-attribute"
  >
    {#each ESSER_ATTRIBUTES as attr (attr)}
      <option value={attr}
        >{ESSER_ATTRIBUTE_LABELS[attr]} (+{esserAttributeValue(
          fields,
          attr,
        )})</option
      >
    {/each}
  </select>
</label>
