<script lang="ts">
  /** A labelled select for the admin filters. */
  let {
    label,
    value = $bindable(""),
    options,
    placeholder,
    onchange,
  }: {
    label: string;
    value?: string;
    options: readonly (string | { value: string; label: string })[];
    /** Text of the empty first option, when the field can be left unset. */
    placeholder?: string;
    onchange?: () => void;
  } = $props();
</script>

<label class="flex flex-col gap-1"
  >{label}
  <select
    bind:value
    {onchange}
    class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
  >
    {#if placeholder !== undefined}<option value="">{placeholder}</option>{/if}
    {#each options as option (typeof option === "string" ? option : option.value)}
      {#if typeof option === "string"}
        <option value={option}>{option}</option>
      {:else}
        <option value={option.value}>{option.label}</option>
      {/if}
    {/each}
  </select>
</label>
