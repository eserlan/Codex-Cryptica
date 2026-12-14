<script lang="ts">
  import { untrack } from "svelte";
  import GeneratorPageFormFields from "../GeneratorPageFormFields.svelte";
  import type { GeneratorPageFormProps } from "../generator-page-form-props";

  let { formProps }: { formProps: GeneratorPageFormProps } = $props();
  let theme = $state(untrack(() => formProps.activeTheme));
</script>

<GeneratorPageFormFields {...formProps} bind:activeTheme={theme} />
<output aria-label="Active theme">{theme}</output>
