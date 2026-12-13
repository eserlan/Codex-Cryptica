<script lang="ts">
  import type { MagicSystemSavePlan } from "generator-engine/public-magic-system";
  import type { MagicSystemSaveChoices } from "#lib/services/generators/magic-system-vault-save.js";
  import SaveStepSourceLink from "./SaveStepSourceLink.svelte";

  let {
    plan,
    busy = false,
    onSave,
    onCancel,
  }: {
    plan: MagicSystemSavePlan;
    busy?: boolean;
    onSave: (choices: MagicSystemSaveChoices) => void;
    onCancel: () => void;
  } = $props();

  // Initial choices mirror the current plan; user edits live locally below.
  // svelte-ignore state_referenced_locally
  let saveInstitution = $state(plan.institution.ticked);
  // svelte-ignore state_referenced_locally
  let saveResource = $state(plan.resource.ticked);
  // svelte-ignore state_referenced_locally
  let systemRename = $state("");
  // svelte-ignore state_referenced_locally
  let institutionRename = $state("");
  // svelte-ignore state_referenced_locally
  let resourceRename = $state("");
  // svelte-ignore state_referenced_locally
  let sourceTicked = $state(plan.source?.ticked ?? false);
  // svelte-ignore state_referenced_locally
  let sourceLabel = $state(plan.source?.label ?? "practised in");

  const inputClass =
    "w-full bg-theme-bg border border-theme-text/75 rounded-lg px-3 py-2 text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text";
  const labelClass =
    "text-xs font-bold uppercase tracking-wider text-theme-text";

  const resourceKindLabel = $derived(
    plan.resource.draft.type === "item" ? "Item" : "Note",
  );

  function save() {
    onSave({
      saveInstitution,
      saveResource,
      renames: {
        ...(systemRename.trim() ? { system: systemRename.trim() } : {}),
        ...(institutionRename.trim()
          ? { institution: institutionRename.trim() }
          : {}),
        ...(resourceRename.trim() ? { resource: resourceRename.trim() } : {}),
      },
      sourceTicked,
      sourceLabel,
    });
  }
</script>

<section
  class="flex flex-col gap-4 rounded-lg border border-theme-border-interactive bg-theme-surface p-4"
  aria-labelledby="magic-system-save-heading"
>
  <h2 id="magic-system-save-heading" class={labelClass}>
    Save linked entries to your vault
  </h2>

  <div class="flex flex-col gap-1.5">
    <p class="text-xs text-theme-text">
      <strong>{plan.system.title}</strong> is saved as a Magic System Note.
    </p>
    {#if plan.system.collision}
      <p class="text-xs text-theme-text">
        An entry with this name already exists in your vault. Keep both or enter
        a new name below.
      </p>
      <label class="flex flex-col gap-1 text-xs text-theme-text">
        <span>Rename {plan.system.title}</span>
        <input
          type="text"
          class={inputClass}
          bind:value={systemRename}
          placeholder="Optional replacement title"
        />
      </label>
    {/if}
  </div>

  <fieldset class="flex flex-col gap-2">
    <legend class="text-xs font-bold text-theme-text">Linked records</legend>

    <label class="flex items-center gap-2 text-xs text-theme-text">
      <input type="checkbox" bind:checked={saveInstitution} />
      Save {plan.institution.draft.title} as a Faction ({plan.institution.link})
    </label>
    {#if plan.institution.collision}
      <p class="ml-6 text-xs text-theme-text">Already exists in your vault.</p>
      <label class="ml-6 flex flex-col gap-1 text-xs text-theme-text">
        <span>Rename {plan.institution.draft.title}</span>
        <input
          type="text"
          class={inputClass}
          bind:value={institutionRename}
          placeholder="Optional replacement faction name"
        />
      </label>
    {/if}

    <label class="flex items-center gap-2 text-xs text-theme-text">
      <input type="checkbox" bind:checked={saveResource} />
      Save {plan.resource.draft.title} as a {resourceKindLabel} ({plan.resource
        .link})
    </label>
    {#if plan.resource.collision}
      <p class="ml-6 text-xs text-theme-text">Already exists in your vault.</p>
      <label class="ml-6 flex flex-col gap-1 text-xs text-theme-text">
        <span>Rename {plan.resource.draft.title}</span>
        <input
          type="text"
          class={inputClass}
          bind:value={resourceRename}
          placeholder="Optional replacement title"
        />
      </label>
    {/if}
  </fieldset>

  {#if plan.source}
    <SaveStepSourceLink
      bind:ticked={sourceTicked}
      bind:label={sourceLabel}
      options={plan.source.labelOptions}
      checkboxText="Link to the entry you opened this from"
      selectClass={inputClass}
    />
  {/if}

  <div class="flex flex-wrap items-center justify-end gap-2">
    <button
      type="button"
      class="rounded-lg border border-theme-text/75 bg-theme-bg px-3 py-1.5 text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      onclick={onCancel}
      disabled={busy}
    >
      Back
    </button>
    <button
      type="button"
      class="rounded-lg bg-theme-primary px-3 py-1.5 text-xs font-bold text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
      disabled={busy}
      onclick={save}
    >
      {busy ? "Saving…" : "Save to Vault"}
    </button>
  </div>
</section>
