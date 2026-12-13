<script lang="ts">
  let {
    id,
    label,
    value = $bindable(""),
    hint,
    placeholder = "",
    multiline = false,
    rows = 2,
    labelClass = "block font-header text-base font-bold text-theme-text print:text-black",
    onChange,
  }: {
    id: string;
    label: string;
    value: string;
    hint?: string;
    placeholder?: string;
    multiline?: boolean;
    rows?: number;
    labelClass?: string;
    onChange?: () => void;
  } = $props();

  const controlClass =
    "mt-1.5 w-full rounded-lg border border-theme-text/75 bg-theme-bg px-3.5 py-2.5 text-base text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text print:hidden";
</script>

<div>
  <label for={id} class={labelClass}>
    {label}
  </label>
  {#if hint}
    <p class="mt-0.5 text-sm text-theme-text print:text-black">{hint}</p>
  {/if}
  {#if multiline}
    <textarea
      {id}
      {rows}
      bind:value
      oninput={() => onChange?.()}
      {placeholder}
      class={controlClass}></textarea>
    <div
      class="mt-1 hidden min-h-[3.25rem] whitespace-pre-wrap rounded border border-neutral-400 p-2 text-sm text-black print:block"
    >
      {value.trim() || " "}
    </div>
  {:else}
    <input
      {id}
      type="text"
      bind:value
      oninput={() => onChange?.()}
      {placeholder}
      class={controlClass}
    />
    <div
      class="mt-1 hidden whitespace-pre-wrap border-b border-neutral-400 pb-1 text-sm text-black print:block"
    >
      {value.trim() || " "}
    </div>
  {/if}
</div>
