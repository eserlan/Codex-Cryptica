<script lang="ts">
  import { p2pHost } from "#lib/cloud-bridge/p2p/host-service.svelte.js";
  import { p2pGuestService } from "#lib/cloud-bridge/p2p/guest-service.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { soloPlayGuard } from "#lib/stores/ui/solo-play-state.svelte.js";

  const componentId = $props.id();
  const diagnosticsId = `${componentId}-p2p-diagnostics`;

  // Determine current role and state
  const isHost = $derived(p2pHost.isHosting);
  const isGuest = $derived(sessionModeStore.isGuestMode);

  const activeState = $derived.by(() => {
    if (isHost) return p2pHost.state;
    if (isGuest) return p2pGuestService.state;
    return null;
  });

  const getStatusColor = () => {
    if (!activeState) return "text-chrome-muted grayscale opacity-40";
    const status = activeState.status;
    if (status === "connected")
      return "text-cyan-400 animate-pulse drop-shadow-[0_0_8px_rgba(34,211,238,0.5)]";
    if (status === "connecting" || status === "handshaking")
      return "text-blue-400 animate-bounce";
    if (status === "reconnecting")
      return "text-amber-400 animate-pulse drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]";
    if (status === "failed")
      return "text-rose-500 drop-shadow-[0_0_8px_rgba(244,63,94,0.5)]";
    return "text-chrome-muted";
  };

  const getStatusLabel = () => {
    if (!activeState) return "P2P Offline";
    const status = activeState.status;
    const role = isHost ? "Host" : "Guest";
    const latency =
      activeState.latencyMs >= 0 ? ` (${activeState.latencyMs}ms)` : "";

    if (status === "connected") return `P2P Connected as ${role}${latency}`;
    if (status === "connecting") return `P2P Connecting as ${role}...`;
    if (status === "handshaking") return `P2P Negotiating Handshake...`;
    if (status === "reconnecting") return `P2P Reconnecting as ${role}...`;
    if (status === "failed") return `P2P Connection Failed`;
    return `P2P Status: ${status}`;
  };

  const getLatencyLabel = () => {
    if (!activeState || activeState.status !== "connected") return "";
    if (activeState.latencyMs < 0) return "Measuring...";
    return `${activeState.latencyMs}ms`;
  };

  const getAnnouncementLabel = () => {
    if (!activeState || activeState.status === "idle") return "";
    const role = isHost ? "Host" : "Guest";
    const status = activeState.status;

    if (status === "connected") return `P2P Connected as ${role}`;
    if (status === "connecting") return `P2P Connecting as ${role}...`;
    if (status === "handshaking") return "P2P Negotiating Handshake...";
    if (status === "reconnecting") return `P2P Reconnecting as ${role}...`;
    if (status === "failed") return "P2P Connection Failed";
    return `P2P Status: ${status}`;
  };
</script>

<span class="sr-only" role="status" aria-label="P2P Connection Status">
  {getAnnouncementLabel()}
</span>

{#snippet pillContent()}
  <span
    aria-hidden="true"
    class="icon-[lucide--wifi] h-4 w-4 {getStatusColor()} transition-all duration-300"
  ></span>
  {#if activeState?.status === "connected" && activeState.latencyMs >= 0}
    <span
      aria-hidden="true"
      class="text-micro font-mono font-medium text-chrome-muted group-hover:text-chrome-accent transition-colors"
    >
      {getLatencyLabel()}
    </span>
  {:else}
    <span
      aria-hidden="true"
      class="text-micro font-sans font-medium text-chrome-muted group-hover:text-chrome-accent transition-colors uppercase tracking-wider"
    >
      {activeState?.status || "offline"}
    </span>
  {/if}

  <!-- Premium glassmorphism tooltip info on hover -->
  <div
    id={diagnosticsId}
    class="pointer-events-none absolute top-full right-0 mt-2 w-64 origin-top-right scale-95 opacity-0 group-hover:scale-100 group-hover:opacity-100 group-focus-within:scale-100 group-focus-within:opacity-100 transition-all duration-200 z-50 p-3 rounded-lg border border-chrome-border bg-chrome-surface/90 backdrop-blur-lg shadow-xl text-left"
  >
    <div
      class="text-xs font-bold text-chrome-text mb-1 border-b border-chrome-border pb-1"
    >
      P2P Session Diagnostics ({isHost ? "Host" : "Guest"})
    </div>
    <div
      class="grid grid-cols-3 gap-y-1 text-micro font-mono text-chrome-muted"
    >
      <div>Status:</div>
      <div class="col-span-2 text-chrome-text font-semibold capitalize">
        {activeState?.status}
      </div>

      <div>Latency:</div>
      <div class="col-span-2 text-chrome-text">
        {activeState &&
        activeState.latencyMs !== undefined &&
        activeState.latencyMs >= 0
          ? `${activeState.latencyMs} ms`
          : "N/A"}
      </div>

      <div>My ID:</div>
      <div
        class="col-span-2 text-chrome-text truncate"
        title={activeState?.peerId ?? undefined}
      >
        {activeState?.peerId || "None"}
      </div>

      {#if activeState?.remotePeerId}
        <div>Peer ID:</div>
        <div
          class="col-span-2 text-chrome-text truncate"
          title={activeState.remotePeerId}
        >
          {activeState.remotePeerId}
        </div>
      {/if}

      {#if activeState && activeState.retryCount !== undefined && activeState.retryCount > 0}
        <div>Retries:</div>
        <div class="col-span-2 text-amber-400 font-bold">
          {activeState.retryCount}
        </div>
      {/if}
    </div>
  </div>
{/snippet}

{#if isHost}
  <!-- The host's pill opens Share: the link, a new link, or stop the session. -->
  <button
    type="button"
    class="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-chrome-border/50 bg-chrome-surface/30 backdrop-blur-md transition-all duration-300 hover:border-chrome-accent/40 hover:bg-chrome-surface/50 focus-visible:outline-2 focus-visible:outline-chrome-accent group relative"
    title={getStatusLabel()}
    aria-label="Live session: show link or stop sharing"
    onclick={() => soloPlayGuard.requestShare()}
  >
    {@render pillContent()}
  </button>
{:else if isGuest}
  <button
    type="button"
    aria-label={`${getStatusLabel()}: show diagnostics`}
    aria-describedby={diagnosticsId}
    class="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-chrome-border/50 bg-chrome-surface/30 backdrop-blur-md transition-all duration-300 hover:border-chrome-accent/40 hover:bg-chrome-surface/50 focus-visible:outline-2 focus-visible:outline-chrome-accent group relative cursor-help"
    title={getStatusLabel()}
  >
    {@render pillContent()}
  </button>
{/if}
