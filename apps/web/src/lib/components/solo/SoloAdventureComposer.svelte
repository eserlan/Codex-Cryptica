<script lang="ts">
  import { tick } from "svelte";
  import { MAX_TEXT_CHARS } from "@codex/adventure-engine";
  import AdventureMobileModeMenu from "#lib/components/oracle/adventure/AdventureMobileModeMenu.svelte";
  import AdventurePendingGenerationRow from "#lib/components/oracle/adventure/AdventurePendingGenerationRow.svelte";
  import {
    buildSoloRecoveryHandlers,
    type SoloAdventureSessionController,
  } from "./solo-adventure-session.svelte.js";
  import SoloAdventureRecovery from "./SoloAdventureRecovery.svelte";
  import SoloAdventureSuggestions from "./SoloAdventureSuggestions.svelte";

  let {
    controller,
    phone,
    keyboardOpen,
    suggestions,
    overlayHost,
    status = "active",
  }: {
    controller: SoloAdventureSessionController;
    phone: boolean;
    keyboardOpen: boolean;
    suggestions: readonly string[];
    overlayHost?: HTMLElement;
    status?: string;
  } = $props();

  let composerRoot = $state<HTMLDivElement>();
  let textarea = $state<HTMLTextAreaElement>();
  let cancelButton = $state<HTMLButtonElement>();
  let playModeButton = $state<HTMLButtonElement>();
  let typing = $state(false);
  let retryingControl = $state(false);
  let controlMessage = $state<string | null>(null);
  let wasGenerating = false;

  $effect(() => {
    const active = generating;
    if (active && !wasGenerating) {
      wasGenerating = true;
      void tick().then(() => {
        if (generating && cancelButton?.isConnected) {
          cancelButton.focus();
        }
      });
    } else if (!active && wasGenerating) {
      wasGenerating = false;
      void tick().then(() => {
        restoreComposerFocusAfterSuggestion();
      });
    }
  });

  const manager = $derived(controller.manager);
  const isOocMode = $derived(manager.composerMode === "ooc");
  const activeDraft = $derived(isOocMode ? manager.oocDraft : manager.draft);
  const generating = $derived(
    manager.phase === "generating" || Boolean(manager.oocGenerating),
  );
  const busy = $derived(
    controller.reloading ||
      controller.completionMutationPending ||
      generating ||
      Boolean(manager.rollMutationPending),
  );
  const awaitingOpening = $derived(
    Boolean(
      manager.session &&
      manager.session.turns.length === 0 &&
      !manager.session.pendingRoll,
    ),
  );
  const playBlockedByRoll = $derived(
    manager.phase === "awaiting-roll" || manager.phase === "ready-to-resolve",
  );
  const inputDisabled = $derived(
    manager.readOnly ||
      busy ||
      awaitingOpening ||
      (!isOocMode && playBlockedByRoll),
  );
  // On phones, suggestions make way for the keyboard or a draft being typed.
  // Focus alone must not hide them: the field can keep focus with no keyboard.
  const suggestionsVisible = $derived(
    !isOocMode &&
      !busy &&
      !awaitingOpening &&
      !playBlockedByRoll &&
      !manager.readOnly &&
      !(phone && (keyboardOpen || (typing && activeDraft.trim()))),
  );
  const recovery = $derived(controller.effectiveRecovery);
  const recoveryHandlers = $derived(buildSoloRecoveryHandlers(controller));
  const inputLabel = $derived(
    isOocMode ? "Ask the GM a question (out of character)" : "What do you do?",
  );
  const inputPlaceholder = $derived(
    isOocMode
      ? phone
        ? "Ask the GM…"
        : "Ask the GM a question…"
      : phone
        ? "Your action…"
        : "What do you do?",
  );
  const submitLabel = $derived(
    isOocMode ? "Submit question to GM" : "Submit action",
  );
  const submitText = $derived(isOocMode ? "Ask" : "Send");
  const submitIconClass = $derived(
    isOocMode
      ? "icon-[lucide--message-circle-question] h-4 w-4"
      : "icon-[lucide--send] h-4 w-4",
  );

  function resizeTextarea(el: HTMLTextAreaElement, minHeight: number): void {
    el.style.height = "auto";
    const limit = Math.max(
      minHeight,
      Math.min(
        192,
        (window.visualViewport?.height ?? window.innerHeight ?? 800) * 0.3,
      ),
    );
    const nextHeight = Math.min(el.scrollHeight, limit);
    el.style.height = `${Math.max(minHeight, nextHeight)}px`;
    el.style.overflowY = el.scrollHeight > limit ? "auto" : "hidden";
  }

  $effect(() => {
    const _content = activeDraft;
    const minHeight = phone ? 50 : 44;
    if (!textarea) return;
    void tick().then(() => {
      if (textarea) resizeTextarea(textarea, minHeight);
    });
  });

  function selectMode(mode: "play" | "ooc"): void {
    manager.setComposerMode(mode);
    void tick().then(() => textarea?.focus());
  }

  function updateDraft(value: string): void {
    if (isOocMode) {
      manager.oocDraft = value;
    } else {
      manager.draft = value;
    }
  }

  function submitActiveDraft(): void {
    if (inputDisabled || !activeDraft.trim()) return;
    if (isOocMode) {
      void controller.submitAskGm(activeDraft);
    } else {
      void controller.submitPlayAction(activeDraft);
    }
  }

  /** Returns false when the composer has nothing to take focus right now. */
  function focusComposer(): boolean {
    // On phones, focusing the field would open the keyboard over the story.
    const target = phone ? composerRoot : textarea;
    if (!target || (!phone && inputDisabled)) return false;
    target.focus({ preventScroll: phone });
    return true;
  }

  function focusAfterSuggestionStart(): void {
    if (generating && cancelButton?.isConnected) {
      cancelButton.focus();
    } else if (!focusComposer()) {
      playModeButton?.focus();
    }
  }

  function restoreComposerFocusAfterSuggestion(): void {
    const focusLost =
      document.activeElement === document.body ||
      document.activeElement === cancelButton;
    if (!busy && focusLost) focusComposer();
  }

  async function handleSuggestionSelect(suggestion: string): Promise<void> {
    const pending = controller.submitPlayAction(suggestion);
    await tick();
    focusAfterSuggestionStart();
    await pending;
    await tick();
    restoreComposerFocusAfterSuggestion();
  }

  function handleSubmit(event: SubmitEvent): void {
    event.preventDefault();
    submitActiveDraft();
  }

  async function handleTakeControl(): Promise<void> {
    if (retryingControl) return;
    retryingControl = true;
    controlMessage = null;
    try {
      const took = await controller.tryTakeControl();
      if (!took) {
        controlMessage =
          "This adventure is still open in another tab. Leave it there and try again.";
      }
    } catch {
      controlMessage =
        "Unable to take control right now. Your progress is saved.";
    } finally {
      retryingControl = false;
    }
  }

  function modeButtonClass(selected: boolean): string {
    return selected
      ? "inline-flex min-h-11 items-center gap-1.5 rounded-md bg-theme-primary px-3 py-2 text-sm font-bold text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      : "inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary";
  }
</script>

{#snippet concurrentControlBanner()}
  <section
    class="space-y-2 rounded-xl border border-theme-border bg-theme-bg p-3 text-sm text-theme-text"
    role="status"
    data-testid="solo-concurrent-control"
  >
    <p>
      Another tab is controlling this adventure. Leave it there or close that
      tab, then try again here. Your progress is saved.
    </p>
    <button
      type="button"
      class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
      data-testid="solo-take-control"
      disabled={retryingControl}
      onclick={() => void handleTakeControl()}
    >
      {retryingControl ? "Checking…" : "Try to take control"}
    </button>
    {#if controlMessage}
      <p class="text-sm text-theme-text">{controlMessage}</p>
    {/if}
  </section>
{/snippet}

{#snippet modeRow()}
  <div
    class={phone
      ? "hidden"
      : "flex flex-wrap items-center justify-between gap-2"}
  >
    <div
      class="inline-flex items-center gap-1 rounded-lg border border-theme-text/75 bg-theme-bg p-0.5"
      role="group"
      aria-label="Composer mode"
    >
      <button
        bind:this={playModeButton}
        type="button"
        class={modeButtonClass(!isOocMode)}
        aria-pressed={!isOocMode}
        data-testid="solo-mode-play"
        disabled={busy}
        onclick={() => selectMode("play")}
      >
        <span aria-hidden="true" class="icon-[lucide--swords] h-4 w-4"></span>
        <span>Play</span>
      </button>
      <button
        type="button"
        class={modeButtonClass(isOocMode)}
        aria-pressed={isOocMode}
        data-testid="solo-mode-ooc"
        disabled={busy}
        onclick={() => selectMode("ooc")}
      >
        <span
          aria-hidden="true"
          class="icon-[lucide--message-circle-question] h-4 w-4"
        ></span>
        <span>Ask GM</span>
      </button>
    </div>
  </div>
{/snippet}

{#snippet pendingGenerationRow()}
  <AdventurePendingGenerationRow
    active={generating}
    oocGenerating={Boolean(manager.oocGenerating)}
    draft={manager.draft ?? ""}
    oocDraft={manager.oocDraft ?? ""}
    rowTestId="solo-generating-status"
    cancelTestId="solo-composer-cancel"
    bind:cancelButton
    onCancel={() => controller.cancel()}
  />
{/snippet}

{#snippet composerInputRow()}
  <div class="flex min-w-0 items-end gap-2">
    <AdventureMobileModeMenu
      mode={isOocMode ? "ooc" : "play"}
      visible={phone && !busy && !manager.readOnly && !awaitingOpening}
      {overlayHost}
      onSelect={selectMode}
      onTabExit={() => void tick().then(() => textarea?.focus())}
    />
    <label class="sr-only" for="solo-composer-input">
      {inputLabel}
    </label>
    <textarea
      bind:this={textarea}
      id="solo-composer-input"
      rows={phone ? 1 : 2}
      maxlength={MAX_TEXT_CHARS}
      data-testid="solo-composer-input"
      class="min-h-[50px] min-w-0 flex-1 resize-none rounded-lg border border-theme-text/75 bg-theme-bg px-3 py-2 text-base leading-relaxed text-theme-text placeholder:text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:bg-theme-surface sm:min-h-11"
      placeholder={inputPlaceholder}
      value={activeDraft}
      disabled={inputDisabled}
      onfocus={() => (typing = true)}
      onblur={() => (typing = false)}
      oninput={(event) => updateDraft(event.currentTarget.value)}
      onkeydown={(event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          submitActiveDraft();
        }
      }}></textarea>
    <button
      type="submit"
      data-testid="solo-composer-submit"
      aria-label={submitLabel}
      title={submitLabel}
      class="inline-flex min-h-[50px] min-w-[50px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-theme-primary px-3 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed sm:min-h-11 sm:min-w-11 sm:px-4"
      disabled={inputDisabled || !activeDraft.trim()}
    >
      <span aria-hidden="true" class={submitIconClass}></span>
      <span class="hidden sm:inline">{submitText}</span>
    </button>
  </div>
{/snippet}

<div
  bind:this={composerRoot}
  tabindex="-1"
  role="group"
  aria-label="Your next action"
  data-testid="solo-composer-dock"
  class="shrink-0 border-t border-theme-border bg-theme-surface outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-primary px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:px-4 sm:pt-3 sm:pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
>
  <div class="mx-auto max-w-3xl space-y-2">
    {#if manager.readOnly && status === "active"}
      {@render concurrentControlBanner()}
    {/if}

    {#if controller.confirmExitWithUnsaved && controller.hasUnsavedProgress}
      <section
        role="alert"
        data-testid="solo-unsaved-exit-confirm"
        class="space-y-2 rounded-xl border border-theme-danger bg-theme-bg p-3 text-sm text-theme-text"
      >
        <p class="font-medium text-theme-text">
          Your last turn wasn't saved yet. Leaving now discards this unsaved
          draft.
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="solo-unsaved-exit-cancel"
            class="inline-flex min-h-11 items-center rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
            onclick={() => controller.cancelUnsavedExit()}
          >
            Stay and retry
          </button>
          <button
            type="button"
            data-testid="solo-unsaved-exit-discard"
            class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
            onclick={() =>
              void controller.closeSession({ discardUnsaved: true })}
          >
            Discard draft and leave
          </button>
        </div>
      </section>
    {/if}

    {#if recovery}
      <SoloAdventureRecovery
        {recovery}
        hasPersonalKey={controller.hasPersonalKey}
        {busy}
        {...recoveryHandlers}
      />
    {/if}

    {#if !manager.readOnly && awaitingOpening}
      <button
        type="button"
        class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed"
        data-testid="solo-retry-opening"
        disabled={busy}
        onclick={() => void controller.retryOpening()}
      >
        Retry opening
      </button>
    {/if}

    <SoloAdventureSuggestions
      {suggestions}
      disabled={inputDisabled}
      visible={suggestionsVisible}
      {phone}
      {overlayHost}
      onSelect={handleSuggestionSelect}
    />

    <form
      class={isOocMode
        ? "space-y-2 rounded-xl border border-dashed border-theme-text/75 bg-theme-bg/60 p-2.5"
        : "space-y-2"}
      data-testid="solo-session-composer"
      onsubmit={handleSubmit}
    >
      {@render pendingGenerationRow()}
      <div class={generating ? "hidden" : "space-y-2"}>
        {@render modeRow()}
        {#if isOocMode}
          <p
            class="text-xs font-medium text-theme-text"
            data-testid="solo-ooc-hint"
          >
            Out of character · No game time elapsed · No story changes
          </p>
        {/if}
        {@render composerInputRow()}
      </div>
    </form>
  </div>
</div>
