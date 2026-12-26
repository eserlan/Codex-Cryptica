<script lang="ts">
  import { aiProviderPathLabel } from "#lib/services/adventure/ai-provider-path.js";
  import { oracle } from "#lib/stores/oracle.svelte.js";

  const provider = $derived(aiProviderPathLabel(oracle));
</script>

<p
  class="rounded-lg border border-theme-text/75 bg-theme-bg p-3 text-xs leading-relaxed text-theme-text"
  data-testid="adventure-ai-disclosure"
>
  <strong>What leaves your device:</strong> Oracle is the GM, so your adventure
  setup, what you type while playing, and the campaign records it uses,
  including GM notes, are sent to {provider}. The adventure itself is saved in
  your Vault.
</p>
