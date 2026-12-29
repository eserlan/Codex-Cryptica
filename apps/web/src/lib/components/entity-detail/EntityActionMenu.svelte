<script lang="ts">
  import { flushSync, tick, onMount } from "svelte";
  import { computePosition, flip, shift, offset } from "@floating-ui/dom";
  import type { EntityAction } from "./entity-actions.svelte.js";

  let {
    items,
    trigger,
  }: {
    items: EntityAction[];
    /** A visibly labelled trigger in place of the toolbar's "More" button. */
    trigger?: {
      label: string;
      icon: string;
      menuLabel: string;
      testId: string;
      busy?: boolean;
      /** On phones, show only the icon; the label stays its accessible name. */
      iconOnlyOnPhone?: boolean;
    };
  } = $props();

  // `justify-start!`: on phones `touch-target` would centre each item.
  const itemClass =
    // ui-check-ignore: Existing menu colours; alignment-only change (#5820).
    "touch-target flex w-full items-center justify-start! gap-2 rounded px-3 py-2 text-left text-sm transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:opacity-50";
  const itemToneClass = {
    // ui-check-ignore: Existing menu colours; alignment-only change (#5820).
    danger: "text-theme-danger",
    // ui-check-ignore: Existing menu colours; alignment-only change (#5820).
    default: "text-theme-text hover:text-theme-primary",
  };

  const toolbarClass =
    "touch-target flex h-[44px] w-[44px] items-center justify-center rounded text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-theme-primary";
  const labelledClass =
    // ui-check-ignore: solid surface with a text-strength border, so it reads over artwork.
    "touch-target flex min-h-11 items-center gap-1.5 rounded border border-theme-text/60 bg-theme-surface px-2.5 text-xs font-semibold text-theme-text shadow-md transition hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-theme-primary md:min-h-8";
  const iconSize = $derived(
    trigger?.iconOnlyOnPhone
      ? "h-3.5 w-3.5 max-md:h-5 max-md:w-5"
      : "h-3.5 w-3.5",
  );
  const phoneIconClass =
    "max-md:w-11 max-md:justify-center max-md:rounded-full max-md:bg-theme-surface/85 max-md:px-0";

  const view = $derived(
    trigger
      ? {
          class: trigger.iconOnlyOnPhone
            ? `${labelledClass} ${phoneIconClass}`
            : labelledClass,
          textClass: trigger.iconOnlyOnPhone ? "max-md:sr-only" : undefined,
          name: undefined,
          title: trigger.iconOnlyOnPhone ? trigger.label : undefined,
          busy: trigger.busy,
          testId: trigger.testId,
          menuTestId: `${trigger.testId}-menu`,
          menuLabel: trigger.menuLabel,
          icon: trigger.busy
            ? `icon-[lucide--loader-2] animate-spin ${iconSize}`
            : `${trigger.icon} ${iconSize}`,
          text: trigger.label,
        }
      : {
          class: toolbarClass,
          textClass: undefined,
          name: "More",
          title: "More",
          busy: undefined,
          testId: "entity-actions-more-button",
          menuTestId: "entity-actions-menu",
          menuLabel: "More actions",
          icon: "icon-[lucide--ellipsis] h-5 w-5",
          text: undefined,
        },
  );

  let isOpen = $state(false);
  let rootEl = $state<HTMLDivElement | null>(null);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);
  let x = $state(0);
  let y = $state(0);

  const menuItems = () =>
    Array.from(
      menuEl?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? [],
    );

  const updatePosition = async () => {
    if (!triggerEl || !menuEl) return;
    const pos = await computePosition(triggerEl, menuEl, {
      placement: "bottom-end",
      strategy: "fixed",
      middleware: [offset(6), flip(), shift({ padding: 8 })],
    });
    x = pos.x;
    y = pos.y;
  };

  const close = (restoreFocus = false) => {
    isOpen = false;
    if (restoreFocus) triggerEl?.focus();
  };

  const open = async (position?: "first" | "last") => {
    isOpen = true;
    await tick();
    await updatePosition();
    if (!position) return;
    const found = menuItems();
    (position === "first" ? found[0] : found[found.length - 1])?.focus();
  };

  const choose = (item: EntityAction) => {
    // A labelled trigger takes focus back, so a dialog the item opens can
    // return there when it closes.
    close(!!trigger);
    void item.run();
  };

  const focusStep = (direction: 1 | -1) => {
    const found = menuItems();
    const index = found.indexOf(document.activeElement as HTMLButtonElement);
    found[(index + direction + found.length) % found.length]?.focus();
  };

  const handleKeydown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && isOpen) {
      // Only the menu closes: the window-level handler would close the panel.
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const down = event.key === "ArrowDown";
    if (event.target === triggerEl) {
      event.preventDefault();
      void open(down ? "first" : "last");
    } else if (isOpen) {
      event.preventDefault();
      focusStep(down ? 1 : -1);
    }
  };

  onMount(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!isOpen) return;
      const target = event.target as Node;
      if (!triggerEl?.contains(target) && !menuEl?.contains(target)) close();
    };
    // Lets the help highlighter show an item that lives in this closed menu.
    const handleReveal = () => {
      flushSync(() => (isOpen = true));
      void updatePosition();
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    rootEl?.addEventListener("codex:help-reveal", handleReveal);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      rootEl?.removeEventListener("codex:help-reveal", handleReveal);
    };
  });
</script>

{#snippet menuItem(item: EntityAction)}
  <button
    type="button"
    role="menuitem"
    disabled={item.disabled}
    aria-label={item.ariaLabel ?? item.label}
    aria-busy={item.state === "busy" ? "true" : "false"}
    title={item.label}
    data-testid={item.testId}
    data-help-target={item.helpTarget}
    class="{itemClass} {itemToneClass[item.tone]}"
    onclick={() => choose(item)}
  >
    <span aria-hidden="true" class="{item.icon} h-4 w-4 shrink-0"></span>
    <span>{item.label}</span>
  </button>
{/snippet}

{#if items.length > 0}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={rootEl}
    class="relative shrink-0"
    data-help-reveal
    onkeydown={handleKeydown}
  >
    <button
      bind:this={triggerEl}
      type="button"
      class={view.class}
      onclick={() => (isOpen ? close() : void open())}
      aria-haspopup="menu"
      aria-expanded={isOpen}
      aria-busy={view.busy}
      aria-label={view.name}
      title={view.title}
      data-testid={view.testId}
    >
      <span aria-hidden="true" class={view.icon}></span>
      {#if view.text}<span class={view.textClass} aria-live="polite"
          >{view.text}</span
        >{/if}
    </button>

    <div
      bind:this={menuEl}
      role="menu"
      aria-label={view.menuLabel}
      tabindex="-1"
      hidden={!isOpen}
      class="fixed left-0 top-0 z-[90] min-w-52 rounded border border-theme-border bg-theme-surface p-1 shadow-xl"
      style:transform="translate({x}px, {y}px)"
      data-testid={view.menuTestId}
    >
      {#each items as item, index (item.id)}
        {#if item.tone === "danger" && index > 0}
          <div role="separator" class="my-1 border-t border-theme-border"></div>
        {/if}
        {@render menuItem(item)}
      {/each}
    </div>
  </div>
{/if}
