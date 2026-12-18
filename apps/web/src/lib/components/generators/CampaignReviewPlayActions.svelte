<script lang="ts">
  import { onDestroy } from "svelte";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import type { GeneratedDraft } from "generator-engine/campaign-generator-types";
  import type { SelectedAdventureForPlay } from "generator-engine/adventure-play-selection";
  import type { VaultStore } from "#lib/stores/vault.svelte.js";
  import RumourPlayActions from "./RumourPlayActions.svelte";
  import AdventurePlayAction from "./AdventurePlayAction.svelte";
  import { saveAndPlayCampaignAdventureModule } from "./campaign-adventure-package.js";

  let {
    draft,
    vaultStore,
    isGuest,
    aiDisabled,
    disabled = false,
    onplayrumour,
    onplayadventure,
    onclosepreserve,
  }: {
    draft: GeneratedDraft;
    vaultStore: Pick<
      VaultStore,
      "activeVaultId" | "isGuest" | "getSpecificVaultHandle"
    >;
    isGuest: boolean;
    aiDisabled: boolean;
    disabled?: boolean;
    onplayrumour: (index: number) => Promise<void>;
    onplayadventure: (selected: SelectedAdventureForPlay) => Promise<void>;
    onclosepreserve: () => void;
  } = $props();

  let destroyed = false;
  onDestroy(() => {
    destroyed = true;
  });
</script>

{#if draft.sourceGeneratorId === "rumour" && !isGuest}
  <RumourPlayActions {draft} {aiDisabled} {disabled} onplay={onplayrumour} />
{:else if draft.sourceGeneratorId === "adventure"}
  <AdventurePlayAction
    {draft}
    {aiDisabled}
    {disabled}
    {isGuest}
    onplay={onplayadventure}
    onplayfullmodule={(reviewedDraft) =>
      saveAndPlayCampaignAdventureModule({
        draft: reviewedDraft,
        vaultStore,
        isStale: () => destroyed || draft !== reviewedDraft,
        navigateToAdventure: () => goto(resolve("/(app)/adventure")),
        closeModal: onclosepreserve,
      })}
  />
{/if}
