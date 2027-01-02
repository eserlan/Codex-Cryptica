<script lang="ts">
  import type { BridgeState } from "chat-bridge-engine";
  import type { ChatBridgeStore } from "#lib/stores/chat-bridge.svelte.js";
  import ChatBridgeBackground from "./ChatBridgeBackground.svelte";
  import ChatBridgeMultiVaultStatus from "./ChatBridgeMultiVaultStatus.svelte";

  type MultiVaultLiveState = BridgeState & {
    selectedVaultId?: string | null;
  };

  let {
    connection,
    client,
    vaultName,
    background,
    includesImages,
    onTurnOnBackground,
    onDisconnect,
    multiVaultEnabled = false,
    selectedVaultName = null,
    selectedVaultAvailability = null,
    selectedVaultReason = null,
  }: {
    connection: MultiVaultLiveState;
    client: string;
    vaultName: string;
    background: ChatBridgeStore["background"];
    includesImages: boolean;
    onTurnOnBackground: () => void;
    onDisconnect: () => void;
    multiVaultEnabled?: boolean;
    selectedVaultName?: string | null;
    selectedVaultAvailability?:
      | "ready"
      | "paused"
      | "unavailable"
      | "permission_required"
      | null;
    selectedVaultReason?: string | null;
  } = $props();

  const isMultiVaultContext = $derived(
    multiVaultEnabled &&
      (connection.selectedVaultId !== undefined ||
        selectedVaultAvailability !== null ||
        selectedVaultName !== null),
  );
  const displaySelectedName = $derived(
    selectedVaultName ?? connection.selectedVaultId ?? vaultName,
  );
  const effectiveMultiVaultState = $derived(
    connection.selectedVaultId === null
      ? "no_selection"
      : (selectedVaultAvailability ??
          (connection.paused ? "unavailable" : "ready")),
  );

  const dateOf = (at: number) =>
    new Date(at).toLocaleDateString([], { day: "numeric", month: "long" });
  const showMultiVaultStatus = $derived(
    isMultiVaultContext && connection.status === "paired",
  );
  const resolvedClient = $derived(connection.client ?? client);
  const expiresAtLabel = $derived(dateOf(connection.grant?.expiresAt ?? 0));
  const accessVerb = $derived(connection.canWrite ? "and edit " : "");
  const footerNote = $derived(
    isMultiVaultContext
      ? `${client} can switch between authorised vaults from its session.`
      : `Opening another vault pauses ${client} until you open this one again.`,
  );
</script>

<div
  role="status"
  class="rounded-lg border border-chrome-border bg-chrome-surface p-4 text-sm text-chrome-text"
>
  {#if showMultiVaultStatus}
    <ChatBridgeMultiVaultStatus
      state={effectiveMultiVaultState}
      client={resolvedClient}
      {displaySelectedName}
      canWrite={Boolean(connection.canWrite)}
      {expiresAtLabel}
      {selectedVaultReason}
    />
  {:else if connection.paused}
    <strong>Paused.</strong> Another vault is open, and {client} cannot use it. Open
    <strong>{vaultName}</strong>
    to continue.
    <span class="block text-xs text-chrome-muted">
      You do not need to connect again.
    </span>
  {:else if connection.status === "paired"}
    <strong>{client}</strong> can read
    {accessVerb}<strong>{vaultName}</strong> until
    {expiresAtLabel}. Each use moves that date forward.
    {#if connection.canWrite}
      <span class="block">
        New entries and changes to entries, relationships and GM-only lore are
        saved immediately.
      </span>
    {/if}
    <span class="block text-xs text-chrome-muted">
      If you do not recognise this connection, disconnect.
    </span>
  {:else if connection.status === "reconnecting"}
    Connection lost. Trying again…
    <span class="block text-xs text-chrome-muted">
      You do not need to connect again.
    </span>
  {:else if connection.status === "waiting-for-client"}
    Waiting for the chat app. Nothing is shared yet.
  {:else}
    Connecting…
  {/if}
</div>

<ChatBridgeBackground {client} {background} onTurnOn={onTurnOnBackground} />

{#if !includesImages}
  <p class="text-sm text-chrome-text">
    This connection was made before images were included, so {client} may not see
    or add them. To include them, disconnect and connect {client} again.
  </p>
{/if}

<p class="text-xs text-chrome-muted">
  {footerNote}
</p>
<button
  type="button"
  class="min-h-11 rounded border border-chrome-accent px-4 text-sm font-semibold text-chrome-accent hover:bg-chrome-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
  onclick={onDisconnect}
>
  Disconnect
</button>
