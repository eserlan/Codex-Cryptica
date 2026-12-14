<script lang="ts">
  import { untrack } from "svelte";
  import GeneratorPageFormFields from "../GeneratorPageFormFields.svelte";
  import type { GeneratorPageFormProps } from "../generator-page-form-props";

  let { formProps }: { formProps: GeneratorPageFormProps } = $props();
  let theme = $state(untrack(() => formProps.activeTheme));
  let npc = $state(untrack(() => ({ ...formProps.npc })));
</script>

<GeneratorPageFormFields {...formProps} bind:activeTheme={theme} bind:npc />
<output aria-label="Active theme">{theme}</output>
<output aria-label="NPC role">{npc.role}</output>
