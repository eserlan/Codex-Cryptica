<script lang="ts" module>
  export interface TablePhoneMenuItem {
    id: string;
    label: string;
    icon: string;
    /** Set on choices, so the current one is marked. Leave out for actions. */
    checked?: boolean;
    /** Extra words for the current choice, such as the sort direction. */
    note?: string;
    href?: string;
    onSelect?: () => void;
  }
</script>

<script lang="ts">
  import { tick } from "svelte";

  let {
    id,
    label,
    icon,
    items,
  }: {
    id: string;
    label: string;
    icon: string;
    items: TablePhoneMenuItem[];
  } = $props();

  let isOpen = $state(false);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);

  const itemElements = () =>
    Array.from(menuEl?.querySelectorAll<HTMLElement>("[data-menu-item]") ?? []);

  function close(restoreFocus = false) {
    isOpen = false;
    if (restoreFocus) triggerEl?.focus();
  }

  async function toggle() {
    isOpen = !isOpen;
    if (!isOpen) return;
    await tick();
    itemElements()[0]?.focus();
  }

  function select(item: TablePhoneMenuItem) {
    close(!item.href);
    item.onSelect?.();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    const direction = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    const elements = itemElements();
    const index = elements.indexOf(document.activeElement as HTMLElement);
    elements[(index + direction + elements.length) % elements.length]?.focus();
  }

  /** A choice is announced as one of a set, and a link stays a real link. */
  function itemAttributes(item: TablePhoneMenuItem) {
    const role =
      item.checked === undefined
        ? { role: "menuitem" }
        : { role: "menuitemradio", "aria-checked": item.checked };
    return item.href
      ? { ...role, href: item.href }
      : { ...role, type: "button" };
  }

  function handleOutsidePointer(event: PointerEvent) {
    const target = event.target as Node;
    if (isOpen && !menuEl?.contains(target) && !triggerEl?.contains(target)) {
      close();
    }
  }
</script>

<svelte:window onpointerdown={handleOutsidePointer} />

<div class="relative shrink-0 md:hidden">
  <button
    bind:this={triggerEl}
    type="button"
    onclick={toggle}
    title={label}
    aria-label={label}
    aria-haspopup="menu"
    aria-expanded={isOpen}
    aria-controls={isOpen ? id : undefined}
    data-testid="{id}-button"
    class="flex h-11 w-11 items-center justify-center rounded-lg border border-theme-text/75 bg-theme-surface text-theme-text transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-text"
  >
    <span class="{icon} h-4 w-4" aria-hidden="true"></span>
  </button>

  {#if isOpen}
    <div
      bind:this={menuEl}
      {id}
      role="menu"
      aria-label={label}
      tabindex="-1"
      onkeydown={handleKeydown}
      class="absolute right-0 top-full z-40 mt-1 w-60 rounded-lg border border-theme-border bg-theme-surface p-1 shadow-xl"
    >
      {#each items as item (item.id)}
        <svelte:element
          this={item.href ? "a" : "button"}
          {...itemAttributes(item)}
          tabindex="-1"
          data-menu-item
          data-testid="{id}-{item.id}"
          onclick={() => select(item)}
          class="flex min-h-11 w-full items-center gap-2.5 rounded px-3 text-left text-sm text-theme-text hover:bg-theme-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-text {item.checked
            ? 'font-semibold'
            : ''}"
        >
          <span class="{item.icon} h-4 w-4 shrink-0" aria-hidden="true"></span>
          <span class="flex-1">{item.label}</span>
          {#if item.checked}
            <span class="text-xs font-normal">{item.note}</span>
            <span
              class="icon-[lucide--check] h-4 w-4 shrink-0"
              aria-hidden="true"
            ></span>
          {/if}
        </svelte:element>
      {/each}
    </div>
  {/if}
</div>
