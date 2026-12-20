<script lang="ts">
  import { tick } from "svelte";
  import { portalTo } from "./adventure-phone-surface.js";

  type ComposerMode = "play" | "ooc";

  let {
    mode,
    visible,
    overlayHost,
    onSelect,
    onTabExit,
  }: {
    mode: ComposerMode;
    visible: boolean;
    overlayHost?: HTMLElement;
    onSelect: (mode: ComposerMode) => void;
    onTabExit: () => void;
  } = $props();

  const uid = $props.id();
  const menuId = `adventure-mobile-mode-menu-${uid}`;

  let open = $state(false);
  let triggerButton = $state<HTMLButtonElement>();
  let playOption = $state<HTMLButtonElement>();
  let oocOption = $state<HTMLButtonElement>();

  const isOoc = $derived(mode === "ooc");
  const triggerText = $derived(isOoc ? "Ask GM" : "Play");
  const triggerAriaLabel = $derived(
    isOoc
      ? "Composer mode: Ask GM (out of character)"
      : "Composer mode: Play (in character)",
  );
  const triggerClass = $derived(
    `flex min-h-[50px] min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg border bg-theme-bg px-2.5 text-xs font-semibold text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text ${isOoc ? "border-theme-primary ring-1 ring-theme-primary/35" : "border-theme-text/75"}`,
  );
  const chevronClass = $derived(
    `icon-[lucide--chevron-down] h-3.5 w-3.5 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`,
  );
  const overlayClass = $derived(
    overlayHost ? "absolute inset-0 z-50" : "fixed inset-0 z-50",
  );

  $effect(() => {
    if (!visible && open) open = false;
  });

  function optionButton(target: ComposerMode): HTMLButtonElement | undefined {
    return target === "ooc" ? oocOption : playOption;
  }

  function focusOption(target: ComposerMode): void {
    void tick().then(() => optionButton(target)?.focus());
  }

  function openMenu(): void {
    if (!visible) return;
    open = true;
    focusOption(mode);
  }

  function closeMenu(restoreFocus: boolean): void {
    if (!open) return;
    open = false;
    if (restoreFocus) {
      void tick().then(() => triggerButton?.focus());
    }
  }

  function toggleMenu(): void {
    if (open) closeMenu(false);
    else openMenu();
  }

  function chooseMode(choice: ComposerMode): void {
    open = false;
    onSelect(choice);
  }

  function handleTriggerKeydown(event: KeyboardEvent): void {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openMenu();
    }
  }

  function handleMenuKeydown(event: KeyboardEvent): void {
    if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) closeMenu(true);
      else {
        open = false;
        onTabExit();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const focusedOoc = document.activeElement === oocOption;
      focusOption(focusedOoc ? "play" : "ooc");
    } else if (event.key === "Home") {
      event.preventDefault();
      focusOption("play");
    } else if (event.key === "End") {
      event.preventDefault();
      focusOption("ooc");
    }
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (open && event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div
  class={visible ? "relative inline-flex shrink-0 items-center" : "hidden"}
  data-testid="adventure-mobile-mode-switch"
>
  <button
    bind:this={triggerButton}
    type="button"
    class={triggerClass}
    aria-haspopup="menu"
    aria-expanded={open}
    aria-controls={open ? menuId : undefined}
    aria-label={triggerAriaLabel}
    title={triggerAriaLabel}
    data-testid="adventure-mobile-mode-trigger"
    onclick={toggleMenu}
    onkeydown={handleTriggerKeydown}
  >
    <span>{triggerText}</span>
    <span aria-hidden="true" class={chevronClass}></span>
  </button>

  {#if open && visible}
    <div
      class={overlayClass}
      use:portalTo={overlayHost}
      data-testid="adventure-mobile-mode-overlay"
    >
      <button
        type="button"
        class="absolute inset-0 w-full bg-theme-bg/30"
        aria-label="Close mode menu"
        onclick={() => closeMenu(true)}
      ></button>
      <div
        id={menuId}
        role="menu"
        aria-label="Composer mode"
        data-testid="adventure-mobile-mode-menu"
        class="absolute bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-3 z-10 w-64 max-w-[calc(100%-1.5rem)] rounded-xl border border-theme-text/75 bg-theme-surface p-1.5 shadow-xl"
        tabindex="-1"
        onkeydown={handleMenuKeydown}
      >
        <button
          bind:this={playOption}
          type="button"
          role="menuitemradio"
          aria-checked={!isOoc}
          data-testid="adventure-mobile-mode-play"
          class="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-text"
          onclick={() => chooseMode("play")}
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--swords] h-4 w-4 shrink-0"
          ></span>
          <span class="min-w-0 flex-1">
            <span class="block text-sm font-semibold">Play</span>
            <span class="block text-xs text-theme-text/85">
              Act in character
            </span>
          </span>
          {#if !isOoc}
            <span
              aria-hidden="true"
              class="icon-[lucide--check] h-4 w-4 shrink-0"
            ></span>
          {/if}
        </button>
        <button
          bind:this={oocOption}
          type="button"
          role="menuitemradio"
          aria-checked={isOoc}
          data-testid="adventure-mobile-mode-ooc"
          class="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-theme-text"
          onclick={() => chooseMode("ooc")}
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--message-circle-question] h-4 w-4 shrink-0"
          ></span>
          <span class="min-w-0 flex-1">
            <span class="block text-sm font-semibold">Ask GM</span>
            <span class="block text-xs text-theme-text/85">
              Out of character · no turn elapsed
            </span>
          </span>
          {#if isOoc}
            <span
              aria-hidden="true"
              class="icon-[lucide--check] h-4 w-4 shrink-0"
            ></span>
          {/if}
        </button>
      </div>
    </div>
  {/if}
</div>
