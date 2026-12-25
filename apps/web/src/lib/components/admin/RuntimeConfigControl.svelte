<script lang="ts">
  /** Edits one setting in one environment. The parent saves and passes the result back. */
  import type { RuntimeConfigSetting, RuntimeConfigValue } from "schema";
  import RuntimeConfigNameListControl from "./RuntimeConfigNameListControl.svelte";

  let {
    setting,
    label,
    value,
    overridden,
    disabled,
    onsave,
  }: {
    setting: RuntimeConfigSetting;
    label: string;
    value: RuntimeConfigValue;
    overridden: boolean;
    disabled: boolean;
    onsave: (value: RuntimeConfigValue | null) => void;
  } = $props();

  const fieldClass =
    "min-h-11 rounded border border-theme-text bg-theme-bg px-2 text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-dashed";
  const buttonClass =
    "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded border border-theme-text text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-dashed";

  function formatValue(val: RuntimeConfigValue): string {
    if (Array.isArray(val)) return val.length ? val.join(", ") : "none";
    return String(val);
  }

  function submitNumber(event: SubmitEvent) {
    event.preventDefault();
    const input = (event.currentTarget as HTMLFormElement).elements.namedItem(
      "value",
    ) as HTMLInputElement;
    if (input.value.trim()) onsave(Number(input.value));
  }
</script>

<div
  class="flex min-w-0 {setting.type === 'nameList'
    ? 'w-full items-start'
    : 'items-center'} gap-2"
>
  {#if setting.type === "boolean"}
    <label class="inline-flex min-h-11 items-center gap-2">
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        class="h-5 w-5 accent-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
        checked={value === true}
        {disabled}
        onchange={(event) => {
          const next = event.currentTarget.checked;
          // Show the saved value until the save succeeds.
          event.currentTarget.checked = value === true;
          onsave(next);
        }}
      />
      <span aria-hidden="true">{value === true ? "On" : "Off"}</span>
    </label>
  {:else if setting.type === "choice"}
    <select
      aria-label={label}
      class="{fieldClass} min-w-0 max-w-full flex-1 md:flex-initial"
      value={String(value)}
      {disabled}
      onchange={(event) => {
        const next = event.currentTarget.value;
        event.currentTarget.value = String(value);
        onsave(next);
      }}
    >
      {#each setting.options as option (option)}
        <option value={option}>{option}</option>
      {/each}
    </select>
  {:else if setting.type === "integer"}
    <form class="flex min-w-0 items-center gap-2" onsubmit={submitNumber}>
      <input
        type="number"
        name="value"
        aria-label={label}
        class="{fieldClass} w-20"
        min={setting.min}
        max={setting.max}
        step="1"
        required
        value={Number(value)}
        {disabled}
      />
      <button
        type="submit"
        class={buttonClass}
        aria-label="Save {label}"
        title="Save"
        {disabled}
      >
        <span class="icon-[lucide--check] h-4 w-4" aria-hidden="true"></span>
      </button>
    </form>
  {:else if setting.type === "nameList"}
    <RuntimeConfigNameListControl
      {setting}
      {label}
      value={Array.isArray(value) ? value : []}
      {disabled}
      {onsave}
    />
  {/if}
  {#if overridden}
    <button
      type="button"
      class={buttonClass}
      aria-label="Reset {label} to default"
      title="Reset to default ({formatValue(setting.default)})"
      {disabled}
      onclick={() => onsave(null)}
    >
      <span class="icon-[lucide--rotate-ccw] h-4 w-4" aria-hidden="true"></span>
    </button>
  {/if}
</div>
