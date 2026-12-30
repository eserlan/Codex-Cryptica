<script lang="ts">
  import ModalShell from "#lib/components/ui/ModalShell.svelte";
  import {
    chatBridgeConnect,
    type ChatBridgeConnect,
  } from "#lib/stores/chat-bridge-connect.svelte.js";
  import {
    chatBridgeStore,
    type ChatBridgeStore,
  } from "#lib/stores/chat-bridge.svelte.js";
  import ChatConnectDone from "./ChatConnectDone.svelte";
  import ChatConnectForm from "./ChatConnectForm.svelte";

  let {
    connect = chatBridgeConnect,
    bridge = chatBridgeStore,
    clipboard = navigator.clipboard,
  }: {
    connect?: Pick<
      ChatBridgeConnect,
      | "step"
      | "vaultName"
      | "obstacle"
      | "offersSample"
      | "useSample"
      | "allow"
      | "decline"
      | "close"
    > &
      Partial<
        Pick<
          ChatBridgeConnect,
          "multiVaultEnabled" | "selectedScope" | "setScope"
        >
      >;
    bridge?: Pick<ChatBridgeStore, "state">;
    clipboard?: Pick<Clipboard, "writeText">;
  } = $props();

  let heading: HTMLElement | undefined = $state();
  const step = $derived(connect.step);
  const isPreparing = $derived(step.name === "preparing");
  const isWorking = $derived(step.name === "working" || isPreparing);
  const problem = $derived.by(() => {
    if (step.name === "failed") return step.message;
    // Once it is allowed, only the result matters.
    if (step.name === "done" || isWorking) return null;
    return connect.obstacle;
  });
  const asking = $derived(
    !problem &&
      connect.vaultName !== null &&
      (step.name === "asking" || step.name === "working")
      ? step
      : null,
  );
  const title = $derived.by(() => {
    if (step.name === "done") return "Connected";
    return "client" in step ? `Connect ${step.client}` : "Connect a chat app";
  });
  const error = $derived(step.name === "asking" ? step.error : null);
  const replaced = $derived(
    bridge.state.status === "paired" ? bridge.state.client : null,
  );
  const title = $derived(
    step.name === "done" ? "Connected" : "Connect ChatGPT",
  );
  const waitingMessage = $derived.by(() => {
    if (step.name === "loading") return "Checking the request…";
    if (isPreparing) return "Making a sample world…";
    return "Opening your vault…";
  });

  // The buttons change with each step. The focus goes to the heading, so that it
  // is never lost and a stray Enter never allows anything.
  $effect(() => {
    void step.name;
    heading?.focus();
  });
</script>

<ModalShell
  open
  onClose={() => connect.close()}
  dismissible={!isWorking}
  labelledBy="chat-connect-title"
  maxWidthClass="max-w-md"
  class="flex max-h-[90dvh] flex-col overflow-y-auto rounded-xl border border-theme-border bg-theme-surface p-5 text-left font-sans text-sm text-theme-text"
>
  <h2
    bind:this={heading}
    id="chat-connect-title"
    tabindex="-1"
    class="text-base font-bold focus:outline-none"
  >
    {title}
  </h2>

  <div class="mt-3 space-y-3" aria-live="polite">
    {#if problem}
      <p role="alert">{problem}</p>
    {:else if step.name === "done"}
      <ChatConnectDone
        client={step.client}
        vaultName={step.vaultName}
        address={step.address}
        {clipboard}
      />
    {:else if asking}
      <ChatConnectForm
        client={asking.client}
        vaultName={connect.vaultName ?? ""}
        {replaced}
        {error}
        {isWorking}
        multiVaultEnabled={connect.multiVaultEnabled ?? false}
        selectedScope={connect.selectedScope ?? "read_write"}
        onChangeScope={(scope) => connect.setScope?.(scope)}
        onUseSample={connect.offersSample
          ? () => void connect.useSample()
          : null}
        onAllow={() => void connect.allow()}
        onDecline={() => void connect.decline()}
      />
    {:else}
      <p>{waitingMessage}</p>
    {/if}
  </div>

  {#if !asking}
    <div class="mt-4 flex justify-end">
      <button
        type="button"
        disabled={isWorking}
        onclick={() => connect.close()}
        class="min-h-11 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
      >
        Close
      </button>
    </div>
  {/if}
</ModalShell>
