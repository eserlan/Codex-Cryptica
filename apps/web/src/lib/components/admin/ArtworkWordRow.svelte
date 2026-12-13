<script lang="ts">
  /** One row of the words table, with the actions that fit its status. */
  import {
    facetLabel,
    wordStatusText,
    type WordLine,
  } from "#lib/services/admin/artwork-vocabulary-labels.js";

  let {
    line,
    disabled,
    canTag,
    onaction,
  }: {
    line: WordLine;
    disabled: boolean;
    canTag: boolean;
    onaction: (
      action: "synonyms" | "rename" | "retire" | "reinstate" | "tag",
    ) => void;
  } = $props();

  const ACTION_LABELS = {
    synonyms: "Edit synonyms",
    rename: "Rename",
    retire: "Retire",
    reinstate: "Reinstate",
  } as const;
  const buttonClass =
    "rounded border border-theme-text px-2 py-1 hover:underline disabled:opacity-50";
  const live = $derived(line.status === "active");
  const actions = $derived(
    live
      ? (["synonyms", "rename", "retire"] as const)
      : (["reinstate"] as const),
  );
</script>

<tr class="border-b border-theme-border align-top" data-testid="word-row">
  <td class="py-1 font-semibold">{line.entry.word}</td>
  <td>{line.entry.facets.map(facetLabel).join(", ")}</td>
  <td>{line.entry.synonyms.join(", ")}</td>
  <td>{line.entry.origin === "admin" ? "Added in Admin" : "Built in"}</td>
  <td>
    {wordStatusText(line)}
    {#if line.row}
      <span class="block text-theme-text"
        >{line.row.updatedBy}, {line.row.updatedAt
          .slice(0, 16)
          .replace("T", " ")}</span
      >
    {/if}
  </td>
  <td>{live ? `${line.entry.usage} assets` : ""}</td>
  <td class="flex flex-wrap gap-1 py-1">
    {#each actions as action (action)}
      <button
        type="button"
        class={buttonClass}
        {disabled}
        onclick={() => onaction(action)}>{ACTION_LABELS[action]}</button
      >
    {/each}
    {#if live && canTag}
      <button type="button" class={buttonClass} onclick={() => onaction("tag")}
        >Tag assets</button
      >
    {/if}
  </td>
</tr>
