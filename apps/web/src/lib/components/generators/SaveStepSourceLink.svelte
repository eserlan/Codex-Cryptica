<script lang="ts">
  let {
    ticked = $bindable(false),
    label = $bindable(""),
    options,
    checkboxText,
    selectLabel = "Relationship label",
    selectClass = "w-full bg-theme-bg border border-theme-border-interactive rounded-lg px-3 py-2 text-xs text-theme-text",
    labelClass = "flex flex-col gap-1 text-xs text-theme-text",
  }: {
    ticked: boolean;
    label: string;
    options: readonly string[];
    checkboxText: string;
    selectLabel?: string;
    selectClass?: string;
    labelClass?: string;
  } = $props();
</script>

<div class="flex flex-col gap-2">
  <label class="flex items-center gap-2 text-xs text-theme-text">
    <input type="checkbox" bind:checked={ticked} />
    {checkboxText}
  </label>
  <label class={labelClass}>
    <span>{selectLabel}</span>
    <select class={selectClass} bind:value={label}>
      {#each options as option (option)}
        <option value={option}>{option}</option>
      {/each}
    </select>
  </label>
</div>
