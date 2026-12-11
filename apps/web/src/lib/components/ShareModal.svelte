<script lang="ts">
  import { tick } from "svelte";
  import { resolve } from "$app/paths";
  import { p2pHost } from "#lib/cloud-bridge/p2p/host-service.svelte.js";
  import { getGuestViewFromPathname } from "#lib/utils/guest-session.js";
  import {
    buildP2PShareLink,
    copyTextToClipboard,
    startShareSession,
  } from "#lib/utils/share-link.js";

  let { close }: { close: () => void } = $props();

  let error = $state<string | null>(null);

  // P2P State
  let p2pLoading = $state(false);
  let p2pLink = $state<string | null>(null);
  let p2pCopied = $state(false);
  // Ending a session disconnects every guest, so each action asks first.
  let confirmAction = $state<"stop" | "new" | null>(null);
  let ending = $state(false);
  // The trigger disappears while the confirm shows, so focus moves to the
  // confirm button and returns to the trigger on Cancel.
  let returnFocusTo: "stop" | "new" | null = null;
  let newLinkButton = $state<HTMLButtonElement | null>(null);
  let stopButton = $state<HTMLButtonElement | null>(null);

  function focusOnMount(node: HTMLElement) {
    node.focus();
  }

  const askToConfirm = (action: "stop" | "new") => {
    returnFocusTo = action;
    confirmAction = action;
  };

  const cancelConfirm = async () => {
    confirmAction = null;
    await tick();
    (returnFocusTo === "new" ? newLinkButton : stopButton)?.focus();
    returnFocusTo = null;
  };

  function syncActiveP2PLink() {
    const peerId = p2pHost.activePeerId;
    if (!p2pHost.isHosting || !peerId || typeof window === "undefined") {
      return false;
    }

    p2pLink = buildP2PShareLink(
      window.location.origin,
      window.location.pathname,
      peerId,
      getGuestViewFromPathname(window.location.pathname, resolve("")),
    );

    return true;
  }

  $effect(() => {
    syncActiveP2PLink();
  });

  const handleP2PStart = async () => {
    if (syncActiveP2PLink()) {
      return;
    }
    p2pLoading = true;
    try {
      await startShareSession({
        origin: window.location.origin,
        pathname: window.location.pathname,
        view: getGuestViewFromPathname(window.location.pathname, resolve("")),
        clipboard: navigator.clipboard,
        startHosting: p2pHost.startHosting.bind(p2pHost),
        onLink: (shareLink) => {
          p2pLink = shareLink;
        },
        onCopied: (copied) => {
          p2pCopied = copied;
          if (copied) {
            setTimeout(() => (p2pCopied = false), 2000);
          }
        },
      });
    } catch (err) {
      console.error(err);
      error = "Failed to start P2P session";
    } finally {
      p2pLoading = false;
    }
  };

  /** Ends the live session: guests are disconnected and the link stops working. */
  const endSession = async () => {
    ending = true;
    error = null;
    try {
      await p2pHost.endSession();
      p2pLink = null;
      p2pCopied = false;
      return true;
    } catch (err) {
      console.error(err);
      error = "Failed to stop the live session";
      return false;
    } finally {
      ending = false;
      confirmAction = null;
    }
  };

  const handleStop = async () => {
    await endSession();
  };

  /** Replaces the link: ends this session and starts a new one with a new link. */
  const handleNewLink = async () => {
    if (await endSession()) await handleP2PStart();
  };

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      close();
    }
  }
</script>

<svelte:window onkeydown={onKeyDown} />

{#snippet sessionControls()}
  {#if confirmAction}
    <div
      class="space-y-3 rounded border border-red-900/60 bg-red-950/30 p-3"
      role="group"
      aria-labelledby="share-confirm-text"
    >
      <p id="share-confirm-text" class="text-xs text-gray-200">
        {confirmAction === "stop"
          ? "Stop the session? Everyone connected is disconnected and this link stops working."
          : "Make a new link? Everyone connected is disconnected and this link stops working. Only people with the new link can join."}
      </p>
      <div class="flex gap-2">
        <button
          type="button"
          class="flex-1 rounded border border-red-700 bg-red-900/50 px-3 py-2 text-xs font-bold text-red-100 transition-colors hover:bg-red-800"
          use:focusOnMount
          onclick={confirmAction === "stop" ? handleStop : handleNewLink}
          disabled={ending}
          aria-busy={ending}
        >
          {confirmAction === "stop" ? "Stop session" : "Make new link"}
        </button>
        <button
          type="button"
          class="flex-1 rounded border border-gray-600 px-3 py-2 text-xs text-gray-200 transition-colors hover:bg-gray-800"
          onclick={cancelConfirm}
          disabled={ending}
        >
          Cancel
        </button>
      </div>
    </div>
  {:else}
    <div class="flex gap-2">
      <button
        type="button"
        class="flex flex-1 items-center justify-center gap-2 rounded border border-cyan-800 px-3 py-2 text-xs text-cyan-300 transition-colors hover:bg-cyan-900/40"
        bind:this={newLinkButton}
        onclick={() => askToConfirm("new")}
        disabled={p2pLoading}
      >
        <span class="icon-[lucide--refresh-cw] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        New link
      </button>
      <button
        type="button"
        class="flex flex-1 items-center justify-center gap-2 rounded border border-red-800 px-3 py-2 text-xs text-red-300 transition-colors hover:bg-red-900/40"
        bind:this={stopButton}
        onclick={() => askToConfirm("stop")}
        disabled={p2pLoading}
      >
        <span class="icon-[lucide--circle-stop] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Stop session
      </button>
    </div>
  {/if}
{/snippet}

<div class="fixed inset-0 flex items-center justify-center z-[90] p-4">
  <!-- Backdrop -->
  <button
    type="button"
    aria-label="Close dialog"
    class="absolute inset-0 w-full h-full bg-black/80 focus-visible:ring-2 focus-visible:ring-inset focus:outline-none cursor-default"
    onclick={close}
  ></button>
  <div
    role="dialog"
    aria-modal="true"
    aria-labelledby="share-modal-title"
    tabindex="-1"
    class="bg-gray-900 border border-green-800 p-6 rounded-lg max-w-md w-full shadow-2xl relative font-mono text-gray-300 z-10"
  >
    <button
      type="button"
      class="absolute top-2 right-2 text-gray-500 hover:text-white transition-colors"
      onclick={close}
      aria-label="Close"
    >
      <span aria-hidden="true" class="icon-[heroicons--x-mark] w-5 h-5"></span>
    </button>

    <h2
      id="share-modal-title"
      class="text-xl font-bold text-green-500 mb-4 tracking-wider uppercase font-header flex items-center gap-2"
    >
      <span class="icon-[lucide--share-2] w-5 h-5" aria-hidden="true"></span>
      Share World
    </h2>

    <p class="text-xs mb-6 text-gray-400">
      Generate a live link to share your world via P2P. Recipients can view the
      knowledge graph and notes in real-time while you keep this tab open. Open
      Share again at any time to copy the link, make a new one, or stop the
      session.
    </p>

    {#if error}
      <div
        class="mb-4 p-3 bg-red-900/20 border border-red-800 text-red-300 text-xs rounded"
      >
        {error}
      </div>
    {/if}

    <!-- P2P Section -->
    <div class="mt-2">
      <!-- Changed h4 to simpler label or removed entirely since it's the only option now -->

      {#if p2pLink}
        <div class="space-y-4">
          <div class="space-y-2">
            <label
              class="text-micro uppercase text-cyan-600 font-bold font-header tracking-widest"
              for="p2p-link-input">Active Live Session</label
            >
            <div class="flex gap-2">
              <input
                id="p2p-link-input"
                readonly
                value={p2pLink}
                class="bg-black border border-cyan-900 text-cyan-400 text-xs p-2 rounded flex-1 focus:outline-none shadow-[0_0_10px_rgba(6,182,212,0.1)]"
                onclick={(e) => e.currentTarget.select()}
              />
              <button
                onclick={async () => {
                  const copied = await copyTextToClipboard(
                    p2pLink!,
                    navigator.clipboard,
                  );
                  p2pCopied = copied;
                  if (copied) {
                    setTimeout(() => (p2pCopied = false), 2000);
                  }
                }}
                class="px-4 py-1 border rounded text-xs transition-colors {p2pCopied
                  ? 'bg-cyan-500 border-cyan-400 text-black font-bold'
                  : 'bg-cyan-900/30 border-cyan-800 text-cyan-400 hover:bg-cyan-800 hover:text-white'}"
                aria-label="Copy P2P link"
              >
                {p2pCopied ? "COPIED!" : "COPY"}
              </button>
            </div>
          </div>

          <div
            class="flex items-center gap-2 p-2 bg-cyan-900/10 rounded border border-cyan-900/30"
          >
            <span class="w-2 h-2 rounded-full bg-cyan-500 animate-pulse"></span>
            <span class="text-micro text-cyan-500 uppercase tracking-widest"
              >Broadcasting Active</span
            >
            <span class="ml-auto text-micro text-gray-500">Keep tab open</span>
          </div>

          {@render sessionControls()}
        </div>
      {:else}
        <div
          class="text-center py-6 border border-dashed border-gray-800 rounded mb-6 bg-black/40"
        >
          <span class="text-xs text-gray-500">No active session</span>
        </div>

        <button
          type="button"
          class="w-full py-3 bg-cyan-700 hover:bg-cyan-600 text-black rounded text-sm font-bold tracking-widest uppercase font-header transition shadow-lg shadow-cyan-900/20 flex items-center justify-center gap-2"
          onclick={handleP2PStart}
          disabled={p2pLoading}
          aria-busy={p2pLoading}
        >
          {#if p2pLoading}
            <span
              class="icon-[lucide--loader-2] w-4 h-4 animate-spin"
              aria-hidden="true"
            ></span>
            STARTING...
          {:else}
            <span class="icon-[lucide--zap] w-4 h-4" aria-hidden="true"></span>
            START LIVE SESSION
          {/if}
        </button>
        <p class="text-micro text-gray-600 mt-3 text-center">
          Players connect directly to your browser. Setting up the connection
          can still use network services.
        </p>
      {/if}
    </div>
  </div>
</div>
