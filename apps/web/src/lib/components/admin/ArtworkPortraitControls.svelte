<script lang="ts">
  /**
   * Combined NPC portrait composition + visual identity panels for ArtworkStudio.
   */
  import type {
    NpcVisualIdentity,
    PortraitCompositionChip,
    ProposalIdentityContext,
  } from "@codex/adventure-artwork-engine/curation";
  import type { AdminNpcVisualIdentityMeta } from "schema";
  import ArtworkPortraitComposition from "./ArtworkPortraitComposition.svelte";
  import ArtworkPortraitIdentity, {
    type StudioIdentityState,
    type StudioPromptMode,
  } from "./ArtworkPortraitIdentity.svelte";

  let {
    chips,
    identityState,
    identity,
    meta,
    identityContext,
    promptMode,
    promptDirty,
    showCompare,
    enrichedPrompt,
    proceduralPrompt,
    disabled = false,
    onvary,
    onnewidentity,
    ontogglecompare,
    onapplymode,
  }: {
    chips: readonly PortraitCompositionChip[];
    identityState: StudioIdentityState;
    identity: NpcVisualIdentity | null;
    meta: AdminNpcVisualIdentityMeta | null;
    identityContext?: ProposalIdentityContext;
    promptMode: StudioPromptMode;
    promptDirty: boolean;
    showCompare: boolean;
    enrichedPrompt: string;
    proceduralPrompt: string;
    disabled?: boolean;
    onvary: () => void;
    onnewidentity: () => void;
    ontogglecompare: () => void;
    onapplymode: (mode: StudioPromptMode) => void;
  } = $props();
</script>

<ArtworkPortraitComposition {chips} {disabled} {onvary} />
<ArtworkPortraitIdentity
  {identityState}
  {identity}
  {meta}
  {identityContext}
  {promptMode}
  {promptDirty}
  {showCompare}
  {enrichedPrompt}
  {proceduralPrompt}
  {disabled}
  {onnewidentity}
  {ontogglecompare}
  {onapplymode}
/>
