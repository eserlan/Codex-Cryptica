<script lang="ts">
  import { onlineStatus } from "#lib/stores/online.svelte.js";
  import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
  import { focusTrap } from "#lib/actions/focusTrap.js";
  import AdventurePlayBriefField from "./AdventurePlayBriefField.svelte";

  /**
   * Prep Next Act popover (#6028): an editable, pre-filled party-choices brief
   * and the Expand actions for every Horizon node in the next Act. Failures
   * stay inline and keep the popover (and the GM's text) open.
   */
  let {
    act,
    brief = "",
    isExpanding = false,
    error = null,
    returnFocusTarget = null,
    onExpand,
    onClose,
  }: {
    act: 2 | 3 | 4;
    brief?: string;
    isExpanding?: boolean;
    error?: string | null;
    returnFocusTarget?: HTMLElement | null;
    onExpand: (partyChoices: string, useAI: boolean) => Promise<boolean>;
    onClose: () => void;
  } = $props();

  let partyChoices = $state("");

  const canUseAI = $derived(
    onlineStatus.current &&
      (typeof navigator === "undefined" || navigator.onLine) &&
      !discoveryPolicyStore.aiDisabled,
  );

  async function expand(useAI: boolean) {
    if (isExpanding) return;
    const ok = await onExpand(partyChoices, useAI);
    if (ok) onClose();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    // A modal on top owns Escape; closing here too would cancel the
    // expansion and drop the GM's typed brief.
    // ui-check-ignore: selector query for another open modal, not dialog markup
    if (document.querySelector('[aria-modal="true"]')) return;
    event.stopPropagation();
    onClose();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  role="dialog"
  aria-label={`Prep Act ${act}`}
  tabindex="-1"
  use:focusTrap={returnFocusTarget}
  class="w-80 max-w-[calc(100vw-2rem)] space-y-2.5 rounded-xl border border-theme-text/75 bg-theme-surface p-3 shadow-xl"
  data-testid="adventure-next-act-popover"
>
  <p class="text-xs font-semibold text-theme-text">
    Prep Act {act}: expand every remaining Horizon node in this Act.
  </p>
  <AdventurePlayBriefField
    id="adv-next-act-party-choices"
    bind:value={partyChoices}
    {brief}
    disabled={isExpanding}
    rows={4}
  />
  <p class="text-helper text-theme-text leading-relaxed">
    <strong>What leaves your device:</strong> AI expansion sends this scenario's
    canon (including GM secrets) and the text above to the configured AI model.
    <strong>Expand Locally</strong> keeps everything on-device.
  </p>
  {#if error}
    <p
      role="alert"
      class="rounded border border-theme-danger bg-theme-surface px-2.5 py-1.5 text-helper text-theme-text"
    >
      {error}
    </p>
  {/if}
  <div class="flex flex-wrap gap-2">
    <button
      type="button"
      onclick={() => expand(true)}
      disabled={isExpanding || !canUseAI}
      title={canUseAI
        ? undefined
        : "AI expansion is unavailable while offline or when AI is disabled"}
      class="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md bg-theme-primary px-3 text-xs font-semibold text-theme-on-primary disabled:cursor-not-allowed md:min-h-8"
    >
      <span
        class={isExpanding
          ? "icon-[lucide--refresh-cw] h-3.5 w-3.5 animate-spin"
          : "icon-[lucide--sparkles] h-3.5 w-3.5"}
        aria-hidden="true"
      ></span>
      {isExpanding ? "Expanding..." : `Expand Act ${act} with AI`}
    </button>
    <button
      type="button"
      onclick={() => expand(false)}
      disabled={isExpanding}
      class="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-surface px-3 text-xs font-semibold text-theme-text hover:bg-theme-primary hover:text-theme-on-primary disabled:cursor-not-allowed md:min-h-8"
    >
      <span class="icon-[lucide--book-open] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Expand Locally
    </button>
    <button
      type="button"
      onclick={onClose}
      class="inline-flex min-h-11 items-center justify-center rounded-md px-3 text-xs font-semibold text-theme-text hover:underline md:min-h-8"
    >
      Cancel
    </button>
  </div>
</div>
