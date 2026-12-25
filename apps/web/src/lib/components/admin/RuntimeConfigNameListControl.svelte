<script lang="ts">
  /** Editor for `nameList` runtime config variables in one environment. */
  import { validateNameList, type RuntimeConfigSetting } from "schema";

  let {
    setting,
    label,
    value,
    disabled,
    onsave,
  }: {
    setting: Extract<RuntimeConfigSetting, { type: "nameList" }>;
    label: string;
    value: readonly string[];
    disabled: boolean;
    onsave: (value: string[] | null) => void;
  } = $props();

  const errorId = $props.id();
  let draft = $state("");
  let validationError = $state("");
  let pendingAdd = $state<string | null>(null);
  let sawDisabled = $state(false);

  const fieldClass =
    "min-h-11 min-w-0 flex-1 rounded border border-theme-text bg-theme-bg px-2 text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-dashed";
  const buttonClass =
    "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded border border-theme-text text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-dashed";

  $effect(() => {
    if (disabled) {
      sawDisabled = true;
    }
    if (pendingAdd !== null) {
      if (value.includes(pendingAdd)) {
        draft = "";
        pendingAdd = null;
        sawDisabled = false;
      } else if (sawDisabled && !disabled) {
        pendingAdd = null;
        sawDisabled = false;
      }
    }
  });

  function submitAdd(event: SubmitEvent) {
    event.preventDefault();
    if (disabled) return;
    validationError = "";

    const trimmed = draft.trim();
    const next = [...value, trimmed];
    if (next.length > setting.maxItems) {
      validationError = `At most ${setting.maxItems} names are allowed.`;
      return;
    }
    if (trimmed.length > setting.maxLength) {
      validationError = `Each name must be at most ${setting.maxLength} characters.`;
      return;
    }
    const checked = validateNameList(next);
    if (!checked.ok) {
      validationError = checked.message;
      return;
    }

    pendingAdd = trimmed;
    onsave(checked.value);
  }

  function removeName(index: number) {
    if (disabled) return;
    validationError = "";
    const next = value.filter((_, i) => i !== index);
    onsave(next.length === 0 && setting.default.length === 0 ? null : next);
  }
</script>

<div class="flex min-w-0 flex-1 flex-col gap-2">
  <form class="flex items-center gap-2" onsubmit={submitAdd}>
    <input
      type="text"
      aria-label={label}
      aria-invalid={validationError ? "true" : undefined}
      aria-describedby={validationError ? errorId : undefined}
      class={fieldClass}
      placeholder="Add name…"
      bind:value={draft}
      oninput={() => {
        validationError = "";
      }}
      {disabled}
    />
    <button
      type="submit"
      class={buttonClass}
      aria-label="Add name to {label}"
      title="Add name"
      {disabled}
    >
      <span class="icon-[lucide--plus] h-4 w-4" aria-hidden="true"></span>
    </button>
  </form>

  {#if validationError}
    <p id={errorId} class="text-xs text-theme-text" role="alert">
      {validationError}
    </p>
  {/if}

  {#if value.length === 0}
    <p class="text-xs text-theme-text">None</p>
  {:else}
    <ul class="flex flex-wrap gap-1.5" aria-label="Names in {label}">
      {#each value as name, index (`${index}:${name}`)}
        <li
          class="inline-flex min-h-11 items-center gap-1 rounded border border-theme-border bg-theme-bg pl-2.5 pr-1 text-xs text-theme-text"
        >
          <span class="break-all">{name}</span>
          <button
            type="button"
            class="inline-flex min-h-11 min-w-11 items-center justify-center rounded text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
            aria-label="Remove {name} from {label}"
            title="Remove {name}"
            {disabled}
            onclick={() => removeName(index)}
          >
            <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>
