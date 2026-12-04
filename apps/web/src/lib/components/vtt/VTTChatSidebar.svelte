<script lang="ts">
  import VTTChat from "./VTTChat.svelte";
  import { mapSession } from "#lib/stores/map-session.svelte.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
  import { isLiveSessionGuest } from "#lib/components/layout/live-session.js";

  let {
    collapsed = $bindable(false),
    setCollapsed,
  }: {
    collapsed?: boolean;
    setCollapsed?: (collapsed: boolean) => void;
  } = $props();

  const canClearChat = $derived(
    !sessionModeStore.isGuestMode && mapSession.chatMessages.length > 0,
  );

  // On a phone the open chat reaches under the map's corner buttons: one for
  // a GM (#5462), Search and Leave for a live player (#5461). Keep the
  // header's own buttons clear of them.
  const cornerRoom = $derived.by(() => {
    if (!sessionModeStore.isGuestMode) return "max-[429px]:pr-[4.25rem]";
    return isLiveSessionGuest() ? "max-[479px]:pr-[7.5rem]" : "";
  });

  const handleClearChat = async () => {
    if (!canClearChat) return;
    if (
      !(await notificationStore.confirm({
        title: "Clear VTT Chat",
        message:
          "Clear the VTT chat for everyone in this session? This removes the current shared chat history.",
        confirmLabel: "Clear Chat",
        cancelLabel: "Keep Chat",
        isDangerous: true,
      }))
    ) {
      return;
    }
    mapSession.clearChatMessages();
  };

  function updateCollapsed(nextCollapsed: boolean) {
    collapsed = nextCollapsed;
    setCollapsed?.(nextCollapsed);
  }
</script>

<aside
  class="absolute top-0 left-0 bottom-0 z-[30] flex overflow-hidden border-r border-theme-primary/20 bg-theme-surface/95 shadow-[0_0_30px_rgba(0,0,0,0.25)] backdrop-blur transition-all duration-200 pointer-events-auto {collapsed
    ? 'w-12'
    : 'w-[20rem] max-w-[calc(100vw-3rem)]'}"
  aria-label="VTT Chat Sidebar"
  onwheel={(e) => e.stopPropagation()}
>
  {#if collapsed}
    <div
      class="flex h-full w-full flex-col items-center justify-between p-2"
      style="background-image: var(--bg-texture-overlay)"
    >
      <button
        class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-theme-border bg-theme-bg/70 text-theme-muted transition-colors hover:border-theme-primary hover:text-theme-text hover:bg-theme-primary/10"
        onclick={() => updateCollapsed(false)}
        aria-label="Expand VTT Chat Sidebar"
        aria-expanded="false"
        type="button"
      >
        <span aria-hidden="true" class="icon-[lucide--panel-left-open] w-4 h-4"
        ></span>
      </button>

      <div class="flex flex-1 items-center justify-center">
        <span
          class="text-micro font-black uppercase tracking-[0.4em] text-theme-muted [writing-mode:vertical-rl]"
        >
          Chat
        </span>
      </div>
    </div>
  {:else}
    <div
      class="flex h-full min-h-0 w-full flex-col relative"
      style="background-image: var(--bg-texture-overlay)"
    >
      <!-- Decorative Corners -->
      <div
        class="absolute top-0 left-0 w-6 h-6 border-t-2 border-l-2 border-theme-primary/30 rounded-tl pointer-events-none hidden md:block"
      ></div>
      <div
        class="absolute top-0 right-0 w-6 h-6 border-t-2 border-r-2 border-theme-primary/30 rounded-tr pointer-events-none hidden md:block"
      ></div>
      <div
        class="absolute bottom-0 left-0 w-6 h-6 border-b-2 border-l-2 border-theme-primary/30 rounded-bl pointer-events-none hidden md:block"
      ></div>
      <div
        class="absolute bottom-0 right-0 w-6 h-6 border-b-2 border-r-2 border-theme-primary/30 rounded-br pointer-events-none hidden md:block"
      ></div>

      <div
        class="flex items-center justify-between gap-3 border-b border-theme-primary/20 px-3 py-3 {cornerRoom}"
        data-testid="vtt-chat-header"
      >
        <div>
          <div
            class="text-nano font-black uppercase tracking-[0.35em] text-theme-primary/70 font-header"
          >
            VTT Chat
          </div>
        </div>

        <div class="flex items-center gap-2">
          {#if !sessionModeStore.isGuestMode}
            <button
              class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-theme-border bg-theme-bg/70 text-theme-muted transition-colors hover:border-theme-primary hover:text-theme-text hover:bg-theme-primary/10 disabled:cursor-not-allowed disabled:opacity-40"
              onclick={handleClearChat}
              aria-label="Clear VTT Chat"
              title="Clear VTT Chat"
              type="button"
              disabled={!canClearChat}
            >
              <span aria-hidden="true" class="icon-[lucide--trash-2] w-4 h-4"
              ></span>
            </button>
          {/if}

          <button
            class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-theme-border bg-theme-bg/70 text-theme-muted transition-colors hover:border-theme-primary hover:text-theme-text hover:bg-theme-primary/10"
            onclick={() => updateCollapsed(true)}
            aria-label="Collapse VTT Chat Sidebar"
            aria-expanded="true"
            type="button"
          >
            <span
              aria-hidden="true"
              class="icon-[lucide--panel-left-close] w-4 h-4"
            ></span>
          </button>
        </div>
      </div>

      <VTTChat />
    </div>
  {/if}
</aside>
