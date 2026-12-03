<script lang="ts">
  import { rollDice } from "#lib/services/roll-dice.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";

  let {
    roll = rollDice,
    openTools = (tab: "dice" | "decks") => modalUIStore.openDiceModal(tab),
  }: {
    roll?: (formula: string) => { total: number };
    openTools?: (tab: "dice" | "decks") => void;
  } = $props();

  const dice = [4, 6, 8, 10, 12, 20, 100];

  let result = $state<string | null>(null);
  let error = $state<string | null>(null);
  // Rolling the same number twice must still look (and be announced) as new.
  let rolls = $state(0);

  function rollDie(sides: number) {
    error = null;
    try {
      result = `d${sides} → ${roll(`1d${sides}`).total}`;
      rolls += 1;
    } catch {
      error = `Could not roll d${sides}. Try again.`;
    }
  }

  const buttonClass =
    "min-h-11 min-w-11 rounded-md border border-theme-muted px-3 text-sm font-bold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-theme-primary";
</script>

<section
  class="rounded-lg border border-theme-border bg-theme-surface p-4"
  aria-labelledby="play-dice-heading"
>
  <h2 id="play-dice-heading" class="font-header text-base text-theme-text">
    Dice and decks
  </h2>
  <div class="mt-3 flex flex-wrap gap-2">
    {#each dice as sides (sides)}
      <button
        type="button"
        class={buttonClass}
        aria-label="Roll d{sides}"
        data-testid="play-die-{sides}"
        onclick={() => rollDie(sides)}>d{sides}</button
      >
    {/each}
  </div>
  <p
    class="mt-3 min-h-7 text-lg font-bold text-theme-text"
    aria-live="polite"
    data-testid="play-dice-result"
  >
    {#key rolls}<span>{result ?? ""}</span>{/key}
  </p>
  {#if error}
    <p class="text-sm font-bold text-theme-text" role="alert">{error}</p>
  {/if}
  <div class="mt-2 flex flex-wrap gap-2">
    <button
      type="button"
      class={buttonClass}
      data-testid="play-more-dice"
      onclick={() => openTools("dice")}>More dice</button
    >
    <button
      type="button"
      class={buttonClass}
      data-testid="play-draw-decks"
      onclick={() => openTools("decks")}>Draw from decks and tables</button
    >
  </div>
</section>
