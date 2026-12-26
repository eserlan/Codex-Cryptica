<script lang="ts">
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import AdventureComposer from "../AdventureComposer.svelte";
  import AdventureFocusStory from "../AdventureFocusStory.svelte";
  import AdventurePlayShell from "../AdventurePlayShell.svelte";
  import type { AdventureFocusCompletion } from "../adventure-focus-completion.svelte.js";
  import { AdventurePlayLayout } from "../adventure-play-layout.svelte.js";

  let {
    manager,
    completion,
    onLayout = () => {},
  }: {
    manager: AdventureManager;
    completion: AdventureFocusCompletion;
    onLayout?: (layout: AdventurePlayLayout) => void;
  } = $props();

  const layout = new AdventurePlayLayout(() => ({
    sessionId: manager.session?.id ?? null,
    contentVersion: `${manager.phase}:${manager.streamedNarration?.length ?? 0}`,
    hasStory: true,
    headerForceVisible: false,
    headerPaused: false,
    hasOpenOverlay: () => false,
  }));
  $effect(() => onLayout(layout));
</script>

{#snippet header()}<h2 id="shell-heading">Adventure</h2>{/snippet}
{#snippet story()}
  <AdventureFocusStory
    {manager}
    {completion}
    getScrollContainer={() => layout.story.element}
  />
{/snippet}
{#snippet composer()}<AdventureComposer {manager} />{/snippet}

<AdventurePlayShell
  spoilerShield="gm"
  labelledBy="shell-heading"
  {layout}
  {header}
  {story}
  {composer}
  onkeydown={() => {}}
/>
