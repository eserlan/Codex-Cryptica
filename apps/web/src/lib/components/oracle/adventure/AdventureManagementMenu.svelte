<script lang="ts">
  import { tick } from "svelte";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";

  import type {
    AdventureArchiveEntry,
    AdventureListResult,
    AdventureSessionRepository,
  } from "#lib/services/adventure/adventure-session-repository.js";

  let {
    manager,
    repository,
    vaultId,
    onSwitch,
    variant = "menu",
    onAction,
    listEntries,
  }: {
    manager: AdventureManager;
    repository?: AdventureSessionRepository;
    vaultId?: string;
    onSwitch?: (sessionId: string) => Promise<void>;
    variant?: "menu" | "inline";
    onAction?: () => void;
    listEntries?: (
      vaultId: string,
      forceFresh?: boolean,
    ) => Promise<AdventureListResult>;
  } = $props();

  // Other adventures in this Vault that can be played right now.
  let others = $state<AdventureArchiveEntry[]>([]);
  async function loadOthers() {
    if (!repository || !vaultId) {
      others = [];
      return;
    }
    const requested = vaultId;
    try {
      const { entries } = await (listEntries?.(requested) ??
        repository.list(requested));
      if (requested !== vaultId) return;
      others = entries.filter(
        (entry) =>
          entry.status === "active" &&
          entry.loadCondition === "normal" &&
          entry.id !== manager.session?.id,
      );
    } catch {
      others = [];
    }
  }

  $effect(() => {
    if (variant !== "inline" || !manager.session) return;
    void vaultId;
    void manager.session.id;
    void loadOthers();
  });
  async function switchTo(id: string) {
    try {
      await onSwitch?.(id);
    } catch (cause) {
      notificationStore.notify(
        cause instanceof Error
          ? `Unable to switch adventure: ${cause.message}`
          : "Unable to switch adventure.",
        "error",
      );
    }
  }

  let isOpen = $state(false);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);

  async function forceEnd() {
    const confirmed = await notificationStore.confirm({
      title: "Recover this adventure?",
      message:
        "This tab couldn't get write access, usually because a stuck or closed tab never released it. Force-ending will archive the adventure so you can start a new one. If another tab is genuinely still playing, its next action will fail instead of being silently overwritten.",
      confirmLabel: "Force end",
      isDangerous: true,
    });
    if (!confirmed) return;
    try {
      await manager.forceEnd();
    } catch (cause) {
      notificationStore.notify(
        manager.session === null
          ? "This adventure was archived, but cleanup did not finish."
          : cause instanceof Error
            ? `Unable to recover the adventure: ${cause.message}`
            : "Unable to recover the adventure.",
        "error",
      );
    }
  }

  async function leave() {
    try {
      await manager.close();
    } catch {
      notificationStore.notify(
        manager.session === null
          ? "You have left this adventure, but cleanup did not finish."
          : "Unable to leave this adventure right now. Please try again.",
        "error",
      );
    }
  }

  const close = (restoreFocus = false) => {
    isOpen = false;
    if (restoreFocus) triggerEl?.focus();
  };

  const open = async (position?: "first" | "last") => {
    isOpen = true;
    // fallow-ignore-next-line code-duplication -- Matching menu entry focus keeps keyboard navigation consistent with VaultActionsMenu.
    void loadOthers();
    if (!position) return;
    await tick();
    const items =
      menuEl?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    (position === "first" ? items?.[0] : items?.[items.length - 1])?.focus();
  };

  const run = (action: () => void) => {
    close();
    onAction?.();
    action();
  };

  const handleTriggerKeydown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      void open("first");
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      void open("last");
    } else if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      close(true);
    }
  };

  const handleMenuKeydown = (event: KeyboardEvent) => {
    const items = Array.from(
      menuEl?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      items[(index + direction + items.length) % items.length]?.focus();
    }
  };
</script>

<!-- fallow-ignore-next-line complexity -- Inline and menu variants intentionally share this focused adventure control surface. -->
{#if manager.session}
  {#if variant === "inline"}
    <section
      aria-label="Adventure management"
      class="space-y-1.5"
      data-testid="adventure-management-inline"
    >
      {#if manager.readOnly}
        <button
          type="button"
          class="flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-theme-text px-3 py-2 text-left text-sm font-medium text-theme-text transition hover:bg-theme-danger/10 focus-visible:outline-2 focus-visible:outline-theme-text"
          onclick={() => run(() => void forceEnd())}
        >
          <span
            class="icon-[lucide--unlock] h-4 w-4 shrink-0"
            aria-hidden="true"
          ></span>
          <span>Force end stuck adventure</span>
        </button>
      {:else}
        <button
          type="button"
          class="flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-theme-text px-3 py-2 text-left text-sm font-medium text-theme-text transition hover:bg-theme-danger/10 focus-visible:outline-2 focus-visible:outline-theme-text"
          onclick={() => run(() => void manager.end())}
        >
          <span
            class="icon-[lucide--log-out] h-4 w-4 shrink-0"
            aria-hidden="true"
          ></span>
          <span>End adventure</span>
        </button>
      {/if}
      {#each others as other (other.id)}
        <button
          type="button"
          class="flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-theme-text px-3 py-2 text-left text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-theme-primary"
          onclick={() => run(() => void switchTo(other.id))}
        >
          <span
            class="icon-[lucide--arrow-right-left] h-4 w-4 shrink-0"
            aria-hidden="true"
          ></span>
          <span class="truncate">Switch to {other.title}</span>
        </button>
      {/each}
      <button
        type="button"
        class="flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-theme-text px-3 py-2 text-left text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-theme-primary"
        onclick={() => run(() => void leave())}
      >
        <span
          class="icon-[lucide--arrow-left] h-4 w-4 shrink-0"
          aria-hidden="true"
        ></span>
        <span>Leave adventure</span>
      </button>
    </section>
  {:else}
    <div
      class="relative"
      onfocusout={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          close();
      }}
    >
      <button
        bind:this={triggerEl}
        type="button"
        class="flex min-h-10 min-w-10 items-center justify-center rounded-md border sm:min-h-12 sm:min-w-12 border-theme-text text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        onclick={() => (isOpen ? close() : void open())}
        onkeydown={handleTriggerKeydown}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls="adventure-management-menu"
        aria-label="Adventure management"
        data-testid="adventure-management-menu-button"
      >
        <span class="icon-[lucide--more-vertical] h-4 w-4" aria-hidden="true"
        ></span>
      </button>

      {#if isOpen}
        <div
          bind:this={menuEl}
          id="adventure-management-menu"
          role="menu"
          aria-label="Adventure management"
          tabindex="-1"
          class="absolute right-0 z-[90] mt-2 w-56 rounded-md border border-theme-border bg-theme-surface p-1 shadow-xl"
          onkeydown={handleMenuKeydown}
          data-testid="adventure-management-menu"
        >
          {#if manager.readOnly}
            <button
              type="button"
              role="menuitem"
              class="w-full rounded-md px-3 py-2 text-left text-sm text-theme-text hover:bg-theme-danger/10 focus-visible:outline-2 focus-visible:outline-theme-text"
              onclick={() => run(() => void forceEnd())}
            >
              <span
                class="icon-[lucide--unlock] mr-2 inline-block h-3.5 w-3.5"
                aria-hidden="true"
              ></span>Force end stuck adventure
            </button>
          {:else}
            <button
              type="button"
              role="menuitem"
              class="w-full rounded-md px-3 py-2 text-left text-sm text-theme-text hover:bg-theme-danger/10 focus-visible:outline-2 focus-visible:outline-theme-text"
              onclick={() => run(() => void manager.end())}
            >
              <span
                class="icon-[lucide--log-out] mr-2 inline-block h-3.5 w-3.5"
                aria-hidden="true"
              ></span>End adventure
            </button>
          {/if}
          {#each others as other (other.id)}
            <button
              type="button"
              role="menuitem"
              class="w-full rounded-md px-3 py-2 text-left text-sm text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-theme-primary"
              onclick={() => run(() => void switchTo(other.id))}
            >
              <span
                class="icon-[lucide--arrow-right-left] mr-2 inline-block h-3.5 w-3.5"
                aria-hidden="true"
              ></span>Switch to {other.title}
            </button>
          {/each}
          <button
            type="button"
            role="menuitem"
            class="w-full rounded-md px-3 py-2 text-left text-sm text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-theme-primary"
            onclick={() => run(() => void leave())}
          >
            <span
              class="icon-[lucide--arrow-left] mr-2 inline-block h-3.5 w-3.5"
              aria-hidden="true"
            ></span>Leave adventure
          </button>
        </div>
      {/if}
    </div>
  {/if}
{/if}
