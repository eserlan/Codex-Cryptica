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
  import { vault as defaultVault } from "#lib/stores/vault.svelte.js";
  import ChatConnectForm from "./ChatConnectForm.svelte";

  let {
    connect = chatBridgeConnect,
    bridge = chatBridgeStore,
    vault = defaultVault,
  }: {
    connect?: Pick<
      ChatBridgeConnect,
      "step" | "obstacle" | "allow" | "decline" | "close"
    >;
    bridge?: Pick<ChatBridgeStore, "state" | "hasPassword">;
    vault?: Pick<typeof defaultVault, "vaultName" | "activeVaultId">;
  } = $props();

  let heading: HTMLElement | undefined = $state();
  const step = $derived(connect.step);
  const isWorking = $derived(step.name === "working");
  const problem = $derived.by(() => {
    if (step.name === "failed") return step.message;
    // Once it is allowed, only the result matters.
    if (step.name === "done" || step.name === "working") return null;
    return connect.obstacle;
  });
  const asking = $derived(
    !problem &&
      vault.activeVaultId &&
      (step.name === "asking" || step.name === "working")
      ? step
      : null,
  );
  const error = $derived(step.name === "asking" ? step.error : null);
  const replaced = $derived(
    bridge.state.status === "paired" ? bridge.state.client : null,
  );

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
    {step.name === "done" ? "Connected" : "Connect ChatGPT"}
  </h2>

  <div class="mt-3 space-y-3" aria-live="polite">
    {#if problem}
      <p role="alert">{problem}</p>
    {:else if step.name === "done"}
      <p>
        <strong class="break-words">{step.client}</strong> can now use
        <strong class="break-words">{step.vaultName}</strong>. Keep this tab
        open, and go back to ChatGPT.
      </p>
      <p>
        To let ChatGPT use the vault while this page is in the background, turn
        that on in Settings → AI.
      </p>
      <p>
        Did ChatGPT not continue by itself?
        <a
          href={step.address}
          target="_blank"
          rel="noopener noreferrer"
          class="font-semibold underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
          >Finish in ChatGPT</a
        >
      </p>
    {:else if asking}
      <ChatConnectForm
        client={asking.client}
        vaultName={vault.vaultName}
        {replaced}
        {error}
        needsPassword={!bridge.hasPassword}
        {isWorking}
        onAllow={(password) => void connect.allow(password)}
        onDecline={() => void connect.decline()}
      />
    {:else}
      <p>
        {step.name === "loading"
          ? "Checking the request…"
          : "Opening your vault…"}
      </p>
    {/if}
  </div>

  {#if !asking}
    <div class="mt-4 flex justify-end">
      <button
        type="button"
        onclick={() => connect.close()}
        class="min-h-11 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      >
        Close
      </button>
    </div>
  {/if}
</ModalShell>
