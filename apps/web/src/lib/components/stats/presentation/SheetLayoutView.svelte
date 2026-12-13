<script lang="ts">
  import type { Entity } from "schema";
  import type { BlockNode } from "@codex/stat-sheet-engine";
  import type { PresentationRenderContext } from "./types";
  import PresentationRenderer from "./PresentationRenderer.svelte";
  import EsserCheckPanel from "../esser/EsserCheckPanel.svelte";
  import { esserSheetActions } from "../esser/esser-sheet-actions.js";

  /**
   * A sheet shown through a layout, with its game system's tools (#5848).
   * On an ESSER sheet the check panel sits above any layout, built-in or
   * user-made, and the skills table's roll icons fill it in. System fields
   * get their own controls through the context's template id.
   */
  let {
    nodes,
    context,
    entity,
  }: {
    nodes: BlockNode[];
    context: PresentationRenderContext;
    entity: Pick<Entity, "title" | "statSheet">;
  } = $props();

  const templateId = $derived(entity.statSheet?.templateId);

  const esser = $derived(
    esserSheetActions(templateId, context.fields, (fieldId, value) =>
      context.onUpdateFieldValue(fieldId, value),
    ),
  );
  let prefill = $state<{ skillKey: string; nonce: number } | null>(null);

  const layoutContext = $derived<PresentationRenderContext>({
    ...context,
    templateId,
    skillRowAction: esser
      ? {
          isSkillsField: esser.isSkillsField,
          onRoll: (rowIndex) =>
            (prefill = {
              skillKey: String(rowIndex),
              nonce: (prefill?.nonce ?? 0) + 1,
            }),
        }
      : undefined,
  });
</script>

{#if esser}
  <EsserCheckPanel
    fields={context.fields}
    {templateId}
    title={entity.title}
    {prefill}
    onApplyStrike={context.readOnly ? undefined : esser.applyStrike}
    testIdPrefix="presentation-esser-check"
  />
{/if}
<PresentationRenderer {nodes} context={layoutContext} />
