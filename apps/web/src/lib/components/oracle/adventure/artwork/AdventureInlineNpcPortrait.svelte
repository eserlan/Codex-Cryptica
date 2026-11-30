<script lang="ts">
  import AdventureNpcPortrait from "./AdventureNpcPortrait.svelte";
  import { loadWhenVisible } from "./lazy-artwork-load.js";

  let {
    name,
    subjectType,
    subjectKey,
    alt,
    aiLabel,
    credits,
    description,
    load,
    loadFull,
  }: {
    name: string;
    subjectType?: "monster";
    subjectKey?: string;
    alt: string;
    aiLabel?: string;
    credits?: string;
    description?: string;
    load: (
      signal: AbortSignal,
    ) => Promise<{ url: string; release: () => void } | null>;
    loadFull?: (
      signal: AbortSignal,
    ) => Promise<{ url: string; release: () => void } | null>;
  } = $props();

  let src = $state<string | undefined>(undefined);
  let container = $state<HTMLElement>();

  $effect(() => {
    const element = container;
    if (!element) return;
    const stop = loadWhenVisible(element, load, (result) => {
      src = result?.url;
    });
    return () => {
      stop();
      src = undefined;
    };
  });
</script>

<div bind:this={container}>
  {#if src}
    <AdventureNpcPortrait
      {name}
      {subjectType}
      {subjectKey}
      {src}
      {alt}
      {aiLabel}
      {credits}
      {description}
      {loadFull}
      size="inline"
    />
  {/if}
</div>
