<script lang="ts">
  import { untrack } from "svelte";
  import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
  import AdventureModuleActions from "../AdventureModuleActions.svelte";

  // Holds the output in deep $state, as use-generator-session.svelte.ts does.
  let {
    initial,
    useAI,
    loadEngine,
    onSeen,
  }: {
    initial: GeneratorOutput;
    useAI: boolean;
    loadEngine: any;
    onSeen: (next: GeneratorOutput) => void;
  } = $props();
  let output = $state<GeneratorOutput>(untrack(() => initial));
</script>

<AdventureModuleActions
  {output}
  slug="adventure-generator"
  {useAI}
  {loadEngine}
  onReplace={(next) => {
    output = next;
    onSeen(next);
  }}
/>
