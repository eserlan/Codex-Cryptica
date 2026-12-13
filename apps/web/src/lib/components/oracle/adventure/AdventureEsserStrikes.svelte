<script lang="ts">
  import { esserEntriesNeedingConfirmation } from "@codex/adventure-engine";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";

  let { manager }: { manager: AdventureManager } = $props();
  let waiting = $derived(
    manager.session ? esserEntriesNeedingConfirmation(manager.session) : [],
  );
  let busy = $state(false);

  async function run(action: () => Promise<void>) {
    busy = true;
    try {
      await action();
    } finally {
      busy = false;
    }
  }
</script>

{#if manager.esserActive && manager.session}
  <section
    class="space-y-2 rounded-lg border border-theme-border p-3"
    aria-label="Strikes"
    data-testid="adventure-esser-strikes"
  >
    {#each waiting as entry (entry.id)}
      <div class="space-y-1" data-testid="adventure-esser-confirm">
        <p class="text-sm text-theme-text">
          The GM suggests {entry.action === "strike"
            ? "a Strike on"
            : "recovering a Strike for"}
          {entry.target === "player"
            ? "your character"
            : (entry.npcName ?? "an NPC")}: {entry.reason}
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="min-h-10 rounded-md bg-theme-primary px-3 py-1 text-sm text-theme-on-primary"
            disabled={busy || manager.readOnly}
            onclick={() => void run(() => manager.confirmEsserStrike(entry.id))}
            >Apply to sheet</button
          >
          <button
            type="button"
            class="min-h-10 rounded-md border border-theme-text/70 px-3 py-1 text-sm text-theme-text"
            disabled={busy || manager.readOnly}
            onclick={() => void run(() => manager.dismissEsserStrike(entry.id))}
            >Dismiss</button
          >
        </div>
      </div>
    {/each}
    <button
      type="button"
      class="min-h-10 rounded-md border border-theme-text/70 px-3 py-1 text-sm text-theme-text"
      disabled={busy || manager.readOnly}
      onclick={() => void run(() => manager.takeEsserRest())}
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--bed] mr-1 h-4 w-4 align-text-bottom"
      ></span>Rest: recover 1 Strike
    </button>
  </section>
{/if}
