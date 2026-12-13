<script lang="ts">
  import type { FieldReferenceNode as FieldReferenceNodeType } from "@codex/stat-sheet-engine";
  import type { PresentationRenderContext } from "../types";
  import { resolveSheetFieldControl } from "../../field-controls.js";
  import EsserSkillRollButton from "../../esser/EsserSkillRollButton.svelte";
  import FieldReferenceNode from "./FieldReferenceNode.svelte";
  import ItemTableNode from "./ItemTableNode.svelte";

  /**
   * A layout's field reference, with game-system behaviour (#5848): system
   * counters render through the same control as the default view, and a
   * system's skills table gets roll shortcuts. Everything else is the
   * ordinary FieldReferenceNode.
   */
  let {
    node,
    context,
  }: { node: FieldReferenceNodeType; context: PresentationRenderContext } =
    $props();

  const field = $derived(context.fields.find((f) => f.id === node.fieldId));
  const control = $derived(
    field && context.templateId
      ? resolveSheetFieldControl(context.templateId, field, "presentation")
      : null,
  );
  const skillAction = $derived(
    field &&
      context.mode === "view" &&
      context.skillRowAction?.isSkillsField(field)
      ? context.skillRowAction
      : null,
  );
</script>

{#snippet skillRoll(row: Record<string, unknown>, rowIndex: number)}
  <EsserSkillRollButton
    {row}
    onRoll={() => skillAction?.onRoll(rowIndex)}
    testId="presentation-esser-skill-roll"
  />
{/snippet}

{#if field && control}
  <control.component
    {field}
    readOnly={context.readOnly || context.mode === "preview"}
    onChange={(value: number) => context.onUpdateFieldValue(field.id, value)}
    testIdPrefix={control.testIdPrefix}
  />
{:else if field && skillAction}
  <ItemTableNode
    {field}
    {context}
    rowAction={skillRoll}
    rowActionLabel="Roll"
  />
{:else}
  <FieldReferenceNode {node} {context} />
{/if}
