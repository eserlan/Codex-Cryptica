<script lang="ts">
  import { ESSER_INPUT_CLASS, ESSER_LABEL_CLASS } from "./esser-styles.js";

  let {
    kind = $bindable("roll"),
    bonus = $bindable(""),
    typed = $bindable(""),
    total = $bindable(""),
    testIdPrefix,
  }: {
    kind?: "roll" | "total";
    bonus?: string;
    typed?: string;
    total?: string;
    testIdPrefix: string;
  } = $props();

  const uid = $props.id();
</script>

<fieldset class="flex flex-col gap-1">
  <legend class="text-micro text-theme-text">Opponent</legend>
  <div class="flex flex-wrap gap-3 text-xs text-theme-text">
    <label class="flex items-center gap-1">
      <input type="radio" value="roll" bind:group={kind} />
      Rolls
    </label>
    <label class="flex items-center gap-1">
      <input
        type="radio"
        value="total"
        bind:group={kind}
        data-testid="{testIdPrefix}-opponent-total-mode"
      />
      Total only
    </label>
  </div>
  <div class="grid grid-cols-2 gap-2">
    {#if kind === "roll"}
      <label class={ESSER_LABEL_CLASS} for="{uid}-bonus">
        Opponent bonus
        <input
          id="{uid}-bonus"
          class={ESSER_INPUT_CLASS}
          inputmode="numeric"
          placeholder="0"
          bind:value={bonus}
          data-testid="{testIdPrefix}-opponent-bonus"
        />
      </label>
      <label class={ESSER_LABEL_CLASS} for="{uid}-typed">
        Opponent rolled (optional)
        <input
          id="{uid}-typed"
          class={ESSER_INPUT_CLASS}
          inputmode="numeric"
          placeholder="1-20"
          bind:value={typed}
          data-testid="{testIdPrefix}-opponent-typed"
        />
      </label>
    {:else}
      <label class={ESSER_LABEL_CLASS} for="{uid}-total">
        Opponent total
        <input
          id="{uid}-total"
          class={ESSER_INPUT_CLASS}
          inputmode="numeric"
          bind:value={total}
          data-testid="{testIdPrefix}-opponent-total"
        />
      </label>
    {/if}
  </div>
</fieldset>
