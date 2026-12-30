<script lang="ts">
  import AdventureInlineRecovery from "#lib/components/oracle/adventure/AdventureInlineRecovery.svelte";
  import type { SoloRecoveryState } from "./solo-adventure-eligibility.js";

  let {
    recovery,
    hasPersonalKey,
    busy = false,
    onEnableAi,
    onSaveApiKey,
    onUseSharedAi,
    onRetry,
    onReload,
    onDismiss,
  }: {
    recovery: SoloRecoveryState;
    hasPersonalKey: boolean;
    busy?: boolean;
    onEnableAi: () => void;
    onSaveApiKey: (key: string) => Promise<boolean>;
    onUseSharedAi: () => Promise<void>;
    onRetry: () => Promise<void>;
    onReload: () => Promise<void>;
    onDismiss: () => void;
  } = $props();
</script>

<AdventureInlineRecovery
  {recovery}
  {hasPersonalKey}
  {busy}
  {onEnableAi}
  {onSaveApiKey}
  {onUseSharedAi}
  {onRetry}
  {onReload}
  {onDismiss}
/>
