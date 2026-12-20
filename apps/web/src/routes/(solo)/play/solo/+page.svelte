<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
  import { guestVault } from "#lib/stores/guest-vault.svelte.js";
  import SoloAdventureShell from "#lib/components/solo/SoloAdventureShell.svelte";
  import { resolveSoloGuestReturnHref } from "#lib/components/solo/solo-adventure-menu.js";

  const isGuest = $derived(sessionModeStore.isGuestMode);
  const guestReturnHref = $derived(
    resolveSoloGuestReturnHref(basePath(), guestVault.publishId),
  );
</script>

<svelte:head>
  <title>Solo Adventures | Codex Cryptica</title>
</svelte:head>

<SoloAdventureShell
  {isGuest}
  {guestReturnHref}
  playHubHref="{basePath()}/play"
/>
