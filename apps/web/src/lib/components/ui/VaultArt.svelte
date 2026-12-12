<script lang="ts">
  import type { LibrarySubject } from "@codex/adventure-artwork-engine";
  import { categories } from "#lib/stores/categories.svelte.js";
  import { getIconClass } from "#lib/utils/icon.js";
  import { vaultRegistry } from "#lib/stores/vault-registry.svelte.js";
  import { themeStore } from "#lib/stores/theme.svelte.js";
  import LibraryPicture from "./LibraryPicture.svelte";
  let {
    subject,
    large = false,
    illustrationOnly = false,
    icon,
  }: {
    subject: LibrarySubject;
    large?: boolean;
    illustrationOnly?: boolean;
    icon?: string;
  } = $props();
</script>

<LibraryPicture
  {subject}
  icon={icon ??
    getIconClass(categories.getCategory(subject.type ?? "note")?.icon)}
  {large}
  {illustrationOnly}
  mode={vaultRegistry.activeVaultRecord?.artworkMode ?? "illustrations-first"}
  theme={themeStore.activeTheme?.id ?? "workspace"}
/>
