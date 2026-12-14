<script lang="ts">
  import RPGNPCFormFields from "../RPGNPCFormFields.svelte";
  import NPCFormFields from "../NPCFormFields.svelte";

  let {
    variant = "rpg",
    theme = $bindable("Classic Fantasy"),
    ancestry = $bindable(""),
    race = $bindable("Human"),
    background = $bindable(""),
    role = $bindable(""),
    alignment = $bindable(""),
    campaignContext = $bindable(""),
    mode = $bindable<"dossier" | "table-card">("table-card"),
    onSurprise = undefined,
  }: {
    variant?: "rpg" | "dnd";
    theme?: string;
    ancestry?: string;
    race?: string;
    background?: string;
    role?: string;
    alignment?: string;
    campaignContext?: string;
    mode?: "dossier" | "table-card";
    onSurprise?: () => void;
  } = $props();
</script>

{#if variant === "rpg"}
  <RPGNPCFormFields
    bind:theme
    bind:ancestry
    bind:background
    bind:role
    bind:alignment
    bind:campaignContext
    bind:mode
    {onSurprise}
  />
{:else}
  <NPCFormFields
    bind:race
    bind:background
    bind:role
    bind:alignment
    bind:campaignContext
    bind:mode
    {onSurprise}
  />
{/if}

<output data-testid="state-ancestry">{ancestry}</output>
<output data-testid="state-background">{background}</output>
<output data-testid="state-theme">{theme}</output>
