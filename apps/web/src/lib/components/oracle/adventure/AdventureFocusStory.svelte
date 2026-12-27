<script lang="ts">
  import type { Snippet } from "svelte";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import type { AdventureFocusCompletion } from "./adventure-focus-completion.svelte.js";
  import AdventureScenarioControls from "./AdventureScenarioControls.svelte";
  import AdventurePlay from "./AdventurePlay.svelte";
  import AdventureRollPrompt from "./AdventureRollPrompt.svelte";
  import AdventureEsserStrikes from "./AdventureEsserStrikes.svelte";
  import AdventureCompletionPanel from "./AdventureCompletionPanel.svelte";
  let {
    manager,
    completion,
    getScrollContainer,
    onPromoteToVault,
    latestTurnActions,
  }: {
    manager: AdventureManager;
    completion: AdventureFocusCompletion;
    getScrollContainer: () => HTMLElement | undefined;
    onPromoteToVault?: () => void;
    latestTurnActions?: Snippet<
      [turn: NonNullable<AdventureManager["transcript"]>["turns"][number]]
    >;
  } = $props();
  const pendingCompletion = $derived(completion.pending);
</script>

<AdventureScenarioControls {manager} />
<AdventurePlay
  {manager}
  showComposer={false}
  {getScrollContainer}
  {latestTurnActions}
/>
<AdventureRollPrompt {manager} />
<AdventureEsserStrikes {manager} />
{#if pendingCompletion}
  <AdventureCompletionPanel
    completion={pendingCompletion}
    continuationSet={completion.continuations}
    readOnly={manager.readOnly}
    busy={completion.busy}
    onContinue={() => completion.continueExploring(pendingCompletion.eventId)}
    onFindAnother={() => completion.findAnother(pendingCompletion.eventId)}
    onFinish={() => completion.finish(pendingCompletion.eventId)}
    onLaunchContinuation={(candidate) =>
      completion.launch(pendingCompletion.eventId, candidate)}
    {onPromoteToVault}
    onReturnToWorkspace={() => void manager.close()}
  />
{/if}
