<!-- fallow-ignore-file css-broken-reference -- overflow-y-auto is a valid Tailwind utility; the class check misreads it. -->
<script lang="ts">
  import { tick } from "svelte";
  import { MAX_TEXT_CHARS } from "@codex/adventure-engine";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import AdventureControlRetry from "./AdventureControlRetry.svelte";
  import AdventureInlineRecovery from "./AdventureInlineRecovery.svelte";
  import AdventureMobileModeMenu from "./AdventureMobileModeMenu.svelte";
  import AdventurePackageUnavailable from "./AdventurePackageUnavailable.svelte";
  import AdventurePendingGenerationRow from "./AdventurePendingGenerationRow.svelte";
  import AdventureSuggestedActions from "./AdventureSuggestedActions.svelte";
  import {
    buildAdventureRecoveryHandlers,
    defaultAdventureRecoveryPorts,
    deriveAdventureRecovery,
    type AdventureRecoveryPorts,
  } from "./adventure-composer-recovery.js";

  let {
    manager,
    phone = false,
    keyboardOpen = false,
    suggestionChips = false,
    overlayHost,
    recoveryPorts,
  }: {
    manager: AdventureManager;
    phone?: boolean;
    keyboardOpen?: boolean;
    suggestionChips?: boolean;
    overlayHost?: HTMLElement;
    recoveryPorts?: AdventureRecoveryPorts;
  } = $props();

  let isOocMode = $derived(manager.composerMode === "ooc");
  let activeDraft = $derived(
    isOocMode ? (manager.oocDraft ?? "") : (manager.draft ?? ""),
  );
  let inputPlaceholder = $derived(
    isOocMode
      ? phone
        ? "Ask the GM…"
        : "Ask the GM a question (out of character)…"
      : phone
        ? "Your action…"
        : "What do you do?",
  );
  let busy = $derived(
    manager.phase === "generating" ||
      Boolean(manager.oocGenerating) ||
      Boolean(manager.rollMutationPending),
  );
  let playBlockedByRoll = $derived(
    manager.phase === "awaiting-roll" || manager.phase === "ready-to-resolve",
  );
  let disabled = $derived(
    manager.readOnly ||
      (manager.session?.turns.length === 0 && !manager.session.pendingRoll) ||
      busy ||
      manager.phase === "package-unavailable" ||
      manager.phase === "offline" ||
      (!isOocMode && playBlockedByRoll),
  );
  let textarea = $state<HTMLTextAreaElement>();
  let cancelButton = $state<HTMLButtonElement>();
  let typing = $state(false);

  async function focusCancelAfterSuggestion(): Promise<void> {
    await tick();
    if (busy && !manager.rollMutationPending) {
      cancelButton?.focus();
    }
  }

  function selectMode(mode: "play" | "ooc") {
    if (manager.setComposerMode) {
      manager.setComposerMode(mode);
    } else {
      manager.composerMode = mode;
    }
    void tick().then(() => textarea?.focus());
  }

  function updateDraft(value: string) {
    if (isOocMode) {
      manager.oocDraft = value;
    } else {
      manager.draft = value;
    }
  }

  function submitDraft() {
    if (disabled || !activeDraft.trim()) return;
    if (isOocMode) {
      void manager.submitOocQuestion(activeDraft);
    } else {
      void manager.submitAction(activeDraft);
    }
  }

  // Keep the action field compact for one line, then grow as the player types.
  // Long prose scrolls inside the field so it never pushes the dock offscreen.
  $effect(() => {
    const content = activeDraft;
    const minHeight = phone ? 50 : 44;
    if (!textarea || typeof content !== "string") return;
    void tick().then(() => {
      if (!textarea) return;
      textarea.style.height = "auto";
      const visibleHeight = window.visualViewport?.height ?? window.innerHeight;
      const maxHeight = Math.max(minHeight, Math.min(192, visibleHeight * 0.3));
      textarea.style.height = `${Math.max(minHeight, Math.min(textarea.scrollHeight, maxHeight))}px`;
      textarea.style.overflowY =
        textarea.scrollHeight > maxHeight ? "auto" : "hidden";
    });
  });

  // Preserve controls in the DOM during phase transitions. Unmounting a
  // focused button can exit native fullscreen unexpectedly in Chrome.
  let actionControlsVisible = $derived(
    !busy && (isOocMode || !playBlockedByRoll),
  );
  let modeSwitchVisible = $derived(
    !busy &&
      !manager.readOnly &&
      manager.phase !== "package-unavailable" &&
      !(manager.session?.turns.length === 0 && !manager.session?.pendingRoll),
  );
  // Suggestions are optional while typing: the free-action row must remain
  // reachable when an on-screen keyboard reduces the available height.
  let suggestionsVisible = $derived(
    !isOocMode && actionControlsVisible && !(phone && (keyboardOpen || typing)),
  );
  let hasRecoveryTrigger = $derived(
    manager.phase !== "package-unavailable" &&
      (Boolean(manager.errorMessage) ||
        manager.phase === "offline" ||
        Boolean(manager.oocErrorMessage)),
  );
  let resolvedRecoveryPorts = $derived(
    hasRecoveryTrigger
      ? (recoveryPorts ?? defaultAdventureRecoveryPorts())
      : undefined,
  );
  let hasPersonalKey = $derived(
    Boolean(
      resolvedRecoveryPorts?.settings.effectiveApiKey?.trim() ||
      resolvedRecoveryPorts?.settings.apiKey?.trim(),
    ),
  );
  let playRecovery = $derived(
    resolvedRecoveryPorts
      ? deriveAdventureRecovery(manager, "play", resolvedRecoveryPorts)
      : null,
  );
  let oocRecovery = $derived(
    resolvedRecoveryPorts
      ? deriveAdventureRecovery(manager, "ooc", resolvedRecoveryPorts)
      : null,
  );
  let playRecoveryHandlers = $derived(
    resolvedRecoveryPorts && playRecovery
      ? buildAdventureRecoveryHandlers(
          manager,
          resolvedRecoveryPorts,
          playRecovery.target,
          playRecovery.kind,
        )
      : undefined,
  );
  let oocRecoveryHandlers = $derived(
    resolvedRecoveryPorts && oocRecovery
      ? buildAdventureRecoveryHandlers(
          manager,
          resolvedRecoveryPorts,
          oocRecovery.target,
          oocRecovery.kind,
        )
      : undefined,
  );
</script>

{#snippet desktopModeSwitch()}
  <div
    class={!phone && modeSwitchVisible
      ? "inline-flex shrink-0 items-center self-end rounded-lg border border-theme-text/75 bg-theme-bg p-0.5"
      : "hidden"}
    role="group"
    aria-label="Composer mode"
    data-testid="adventure-composer-mode-bar"
  >
    <button
      type="button"
      class={isOocMode
        ? "inline-flex min-h-10 items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-semibold text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        : "inline-flex min-h-10 items-center gap-1.5 rounded-md bg-theme-primary px-2.5 py-1 text-sm font-semibold text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"}
      aria-pressed={!isOocMode}
      data-testid="adventure-mode-play"
      onclick={() => selectMode("play")}
    >
      <span aria-hidden="true" class="icon-[lucide--swords] h-4 w-4"></span>
      <span>Play</span>
    </button>
    <button
      type="button"
      class={isOocMode
        ? "inline-flex min-h-10 items-center gap-1.5 rounded-md bg-theme-primary px-2.5 py-1 text-sm font-semibold text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        : "inline-flex min-h-10 items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-semibold text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"}
      aria-pressed={isOocMode}
      data-testid="adventure-mode-ooc"
      onclick={() => selectMode("ooc")}
    >
      <span
        aria-hidden="true"
        class="icon-[lucide--message-circle-question] h-4 w-4"
      ></span>
      <span>Ask GM</span>
    </button>
  </div>
{/snippet}

{#snippet desktopModeHint()}
  {#if !phone && isOocMode}
    <p class="text-xs text-theme-text" data-testid="adventure-ooc-mode-hint">
      Out of character · No game time elapsed · No story changes
    </p>
  {/if}
{/snippet}

{#snippet freeActionTextarea()}
  <label class="sr-only" for="adventure-action">
    {isOocMode
      ? "Ask the GM a question (out of character)…"
      : "What do you do?"}
  </label>
  <textarea
    maxlength={isOocMode ? MAX_TEXT_CHARS : undefined}
    bind:this={textarea}
    id="adventure-action"
    rows="1"
    class={`min-h-[50px] sm:min-h-11 min-w-0 flex-1 resize-none rounded-lg border bg-theme-bg px-3 py-2 text-base leading-relaxed text-theme-text placeholder:text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text ${isOocMode ? "border-theme-primary ring-1 ring-theme-primary/35" : "border-theme-text/75"}`}
    value={activeDraft}
    oninput={(event) => updateDraft(event.currentTarget.value)}
    onfocus={() => (typing = true)}
    onblur={() => (typing = false)}
    onkeydown={(event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        submitDraft();
      }
    }}
    {disabled}
    placeholder={inputPlaceholder}></textarea>
{/snippet}

{#snippet freeActionSubmit()}
  <button
    class="flex min-h-[50px] min-w-[50px] sm:min-h-11 sm:min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-theme-primary px-3 py-2 text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
    type="submit"
    aria-label={isOocMode ? "Submit question to GM" : "Submit action"}
    data-testid="adventure-submit-button"
    disabled={disabled || !activeDraft.trim()}
  >
    <span
      class={isOocMode
        ? "icon-[lucide--message-circle-question] h-4 w-4"
        : "icon-[lucide--send] h-4 w-4"}
      aria-hidden="true"
    ></span>
    <span class="hidden sm:inline">{isOocMode ? "Ask" : "Send"}</span>
  </button>
{/snippet}

{#snippet pendingGenerationRow()}
  <AdventurePendingGenerationRow
    active={busy}
    oocGenerating={Boolean(manager.oocGenerating)}
    rollMutationPending={Boolean(manager.rollMutationPending)}
    draft={manager.draft ?? ""}
    oocDraft={manager.oocDraft ?? ""}
    rowTestId="adventure-pending-generation-row"
    messageTestId="adventure-generating-message"
    bind:cancelButton
    onCancel={() =>
      manager.starting ? manager.cancelStart() : manager.cancel()}
  />
{/snippet}

{#snippet dockExtrasContent()}
  {#if manager.phase === "package-unavailable"}
    <AdventurePackageUnavailable {manager} />
  {:else if manager.readOnly && manager.session?.status === "active"}
    <AdventureControlRetry {manager} />
  {/if}
  <AdventureSuggestedActions
    {manager}
    {disabled}
    visible={suggestionsVisible}
    chips={suggestionChips}
    {overlayHost}
    onSubmitStart={focusCancelAfterSuggestion}
  />
  {#if playRecovery && playRecoveryHandlers}
    <AdventureInlineRecovery
      recovery={playRecovery}
      {hasPersonalKey}
      {busy}
      {...playRecoveryHandlers}
      rootTestId="adventure-recovery"
      testIdPrefix="adventure-recovery"
    />
  {/if}
  {#if oocRecovery && oocRecoveryHandlers && !playRecovery}
    <AdventureInlineRecovery
      recovery={oocRecovery}
      {hasPersonalKey}
      {busy}
      {...oocRecoveryHandlers}
      rootTestId="adventure-ooc-error"
      testIdPrefix="adventure-ooc-recovery"
    />
  {:else if oocRecovery && manager.oocErrorMessage}
    <p
      class="text-sm text-theme-text"
      role="alert"
      data-testid="adventure-ooc-error"
    >
      {manager.oocErrorMessage}
    </p>
  {/if}
  {#if !manager.readOnly && manager.session?.turns.length === 0 && !manager.session.pendingRoll}
    <button
      type="button"
      class="min-h-11 rounded-lg border border-theme-text/75 px-3 py-2 text-sm text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      disabled={busy}
      onclick={() => void manager.retryOpening()}>Retry opening</button
    >
  {/if}
{/snippet}

{#snippet freeActionInputRow()}
  <div
    class={actionControlsVisible || modeSwitchVisible
      ? "flex min-w-0 items-end gap-2"
      : "hidden"}
    data-testid="adventure-free-action"
  >
    {@render desktopModeSwitch()}
    <AdventureMobileModeMenu
      mode={isOocMode ? "ooc" : "play"}
      visible={phone && modeSwitchVisible}
      {overlayHost}
      onSelect={selectMode}
      onTabExit={() => void tick().then(() => textarea?.focus())}
    />
    <div
      class={actionControlsVisible || phone
        ? "flex min-w-0 flex-1 items-end gap-2"
        : "hidden"}
      data-testid="adventure-free-action-controls"
    >
      {@render freeActionTextarea()}
      {@render freeActionSubmit()}
    </div>
  </div>
{/snippet}

<div
  class="z-10 flex min-h-0 max-h-[55%] shrink-0 flex-col gap-1.5 sm:gap-2 overflow-hidden border-t border-theme-border bg-theme-surface px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:px-4 sm:pt-3"
  data-testid="adventure-action-dock"
>
  <!-- Only optional controls scroll, including all expanded suggested actions.
       Keep a single touch-scroll container so long choices remain reachable.
       The textarea/Send row stays fixed at the bottom when the keyboard opens. -->
  <div
    class={phone
      ? "mx-auto min-h-0 w-full max-w-3xl overflow-y-auto overscroll-contain"
      : "mx-auto min-h-0 w-full max-w-none overflow-y-auto overscroll-contain pb-2"}
    data-testid="adventure-dock-extras"
  >
    {@render dockExtrasContent()}
  </div>
  <form
    class="mx-auto w-full max-w-3xl shrink-0 space-y-2"
    onsubmit={(event) => {
      event.preventDefault();
      submitDraft();
    }}
  >
    {@render desktopModeHint()}
    {@render pendingGenerationRow()}
    {@render freeActionInputRow()}
  </form>
</div>
