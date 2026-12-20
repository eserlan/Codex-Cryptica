<script lang="ts">
  import {
    SOLO_READY_CHARACTERS,
    SOLO_RULES_OPTIONS,
    SOLO_THEME_OPTIONS,
    type SoloRulesId,
    type SoloThemeId,
  } from "./solo-adventure-start.js";
  import type { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
  import SoloAdventureRecovery from "./SoloAdventureRecovery.svelte";

  let { controller }: { controller: SoloAdventureSessionController } = $props();

  const draft = $derived(controller.startDraft);
  const recovery = $derived(controller.effectiveRecovery);
  const recoveryHandlers = {
    onEnableAi: () => controller.enableAi(),
    onSaveApiKey: (key: string) => controller.saveApiKey(key),
    onUseSharedAi: () => controller.useSharedAi(),
    onRetry: () => controller.retryRecovery(),
    onReload: async () => {
      await controller.reloadPreservingDraft();
    },
    onDismiss: () => controller.dismissRecovery(),
  };

  function presetButtonClass(selected: boolean): string {
    return selected
      ? "inline-flex min-h-11 flex-col items-start rounded-lg bg-theme-primary px-3 py-2 text-left text-theme-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      : "inline-flex min-h-11 flex-col items-start rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-2 text-left text-theme-text hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary";
  }

  function handleSubmit(event: SubmitEvent): void {
    event.preventDefault();
    void controller.startCustomAdventure();
  }
</script>

{#snippet loadingPanel()}
  <section
    class="space-y-4 rounded-xl border border-theme-border bg-theme-surface p-6 text-theme-text"
    role="status"
    aria-live="polite"
    data-testid="solo-start-loading"
  >
    <div class="flex items-center gap-3">
      <span
        aria-hidden="true"
        class="icon-[lucide--loader-2] h-5 w-5 shrink-0 animate-spin motion-reduce:animate-none"
      ></span>
      <h2 class="font-header text-base font-bold text-theme-text">
        Preparing your opening scene…
      </h2>
    </div>
    {#if controller.startLoadingPreview}
      <dl class="space-y-1 text-sm text-theme-text">
        <div>
          <dt class="inline font-semibold">Story:</dt>
          <dd class="inline" data-testid="solo-start-preview-title">
            {controller.startLoadingPreview.title}
          </dd>
        </div>
        <div>
          <dt class="inline font-semibold">Character:</dt>
          <dd class="inline" data-testid="solo-start-preview-character">
            {controller.startLoadingPreview.characterName}
          </dd>
        </div>
      </dl>
    {/if}
    <button
      type="button"
      data-testid="solo-start-cancel"
      class="inline-flex min-h-11 items-center rounded-md border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      onclick={() => controller.cancelStart()}
    >
      Cancel
    </button>
  </section>
{/snippet}

{#snippet characterPicker()}
  <div class="space-y-2">
    <p class="text-sm font-semibold text-theme-text">
      Pick a ready-made character or type your own
    </p>
    <div
      class="grid grid-cols-2 gap-2"
      role="group"
      aria-label="Ready-made characters"
    >
      {#each SOLO_READY_CHARACTERS as preset (preset.id)}
        {@const selected = draft.characterPresetId === preset.id}
        <button
          type="button"
          data-testid="solo-preset-{preset.id}"
          aria-pressed={selected}
          class={presetButtonClass(selected)}
          onclick={() =>
            controller.selectCharacterPreset(selected ? null : preset.id)}
        >
          <span class="text-sm font-bold leading-snug">{preset.name}</span>
          <span class="text-xs leading-snug">{preset.tagline}</span>
        </button>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet optionalSettings()}
  <details
    class="rounded-lg border border-theme-border bg-theme-bg px-4 py-3"
    data-testid="solo-start-options"
  >
    <summary
      class="cursor-pointer select-none text-sm font-semibold text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    >
      Optional character &amp; rules settings
    </summary>
    <div class="mt-4 space-y-3">
      <div class="space-y-1">
        <label
          class="block text-sm font-medium text-theme-text"
          for="solo-start-character-notes"
        >
          Character traits or background
        </label>
        <input
          id="solo-start-character-notes"
          type="text"
          data-testid="solo-start-character-notes"
          class="min-h-11 w-full rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-2 text-sm text-theme-text placeholder:text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          placeholder="Brief skills, instincts, or quirks"
          value={draft.characterNotes}
          oninput={(event) => {
            controller.startDraft.characterNotes = event.currentTarget.value;
          }}
        />
      </div>

      <div class="space-y-1">
        <label
          class="block text-sm font-medium text-theme-text"
          for="solo-start-title"
        >
          Adventure title (optional)
        </label>
        <input
          id="solo-start-title"
          type="text"
          data-testid="solo-start-title"
          class="min-h-11 w-full rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-2 text-sm text-theme-text placeholder:text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          placeholder="Auto-named from your premise if blank"
          value={draft.title}
          oninput={(event) => {
            controller.startDraft.title = event.currentTarget.value;
          }}
        />
      </div>

      <div class="grid gap-3 sm:grid-cols-2">
        <div class="space-y-1">
          <label
            class="block text-sm font-medium text-theme-text"
            for="solo-start-rules"
          >
            Rules style
          </label>
          <select
            id="solo-start-rules"
            data-testid="solo-start-rules"
            class="min-h-11 w-full rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-2 text-sm text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
            value={draft.rulesId}
            onchange={(event) => {
              controller.startDraft.rulesId = event.currentTarget
                .value as SoloRulesId;
            }}
          >
            {#each SOLO_RULES_OPTIONS as option (option.id)}
              <option value={option.id}>{option.label}</option>
            {/each}
          </select>
        </div>

        <div class="space-y-1">
          <label
            class="block text-sm font-medium text-theme-text"
            for="solo-start-theme"
          >
            Tone &amp; genre
          </label>
          <select
            id="solo-start-theme"
            data-testid="solo-start-theme"
            class="min-h-11 w-full rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-2 text-sm text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
            value={draft.themeId}
            onchange={(event) => {
              controller.startDraft.themeId = event.currentTarget
                .value as SoloThemeId;
            }}
          >
            {#each SOLO_THEME_OPTIONS as option (option.id)}
              <option value={option.id}>{option.label}</option>
            {/each}
          </select>
        </div>
      </div>
    </div>
  </details>
{/snippet}

{#snippet feedbackBlock()}
  {#if recovery}
    <SoloAdventureRecovery
      {recovery}
      hasPersonalKey={controller.hasPersonalKey}
      busy={controller.starting || controller.cancellingStart}
      {...recoveryHandlers}
    />
  {:else if controller.cancellingStart}
    <p
      role="status"
      aria-live="polite"
      data-testid="solo-start-cancelling"
      class="rounded-lg border border-theme-border bg-theme-bg px-3 py-2 text-sm text-theme-text"
    >
      Cancelling opening…
    </p>
  {:else if controller.startError}
    <p
      role="alert"
      data-testid="solo-start-error"
      class="rounded-lg border border-theme-danger bg-theme-bg px-3 py-2 text-sm text-theme-text"
    >
      {controller.startError}
    </p>
  {/if}
{/snippet}

{#snippet aiDisclosure()}
  <div
    data-testid="solo-start-ai-disclosure"
    class="space-y-2.5 rounded-lg border border-theme-text/75 bg-theme-bg p-3 text-xs leading-relaxed text-theme-text"
  >
    <p>
      <strong>What leaves your device:</strong> Starting a solo adventure sends
      your adventure title, premise, character name, character traits or
      background, and (for Surprise me) the generated scenario seed to {controller.aiProviderPathLabel}
      to generate the opening scene. Saved solo adventures stay in local browser storage
      on this device. Avoid entering sensitive personal information.
    </p>
    <label class="flex cursor-pointer items-start gap-2.5">
      <input
        id="solo-start-ai-disclosure-checkbox"
        type="checkbox"
        data-testid="solo-start-ai-disclosure-checkbox"
        checked={controller.aiDisclosureAccepted}
        disabled={controller.starting || controller.cancellingStart}
        onchange={(event) =>
          controller.setAiDisclosureAccepted(event.currentTarget.checked)}
        class="mt-0.5 h-4 w-4 shrink-0 accent-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      />
      <span>
        I understand this adventure setup will be sent to {controller.aiProviderPathLabel}
        to generate my opening scene.
      </span>
    </label>
  </div>
{/snippet}

{#snippet actionButtons()}
  <div class="flex flex-wrap items-center gap-3">
    <button
      type="submit"
      data-testid="solo-start-submit"
      class="inline-flex min-h-11 items-center gap-2 rounded-lg bg-theme-primary px-5 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
      disabled={!controller.aiDisclosureAccepted ||
        controller.starting ||
        controller.cancellingStart}
    >
      <span aria-hidden="true" class="icon-[lucide--feather] h-4 w-4"></span>
      <span>Start adventure</span>
    </button>
    <button
      type="button"
      data-testid="solo-start-surprise"
      class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-theme-text/75 bg-theme-bg px-4 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed disabled:border-theme-border"
      disabled={!controller.aiDisclosureAccepted ||
        controller.starting ||
        controller.cancellingStart}
      onclick={() => void controller.startSurpriseAdventure()}
    >
      <span aria-hidden="true" class="icon-[lucide--sparkles] h-4 w-4"></span>
      <span>Surprise me</span>
    </button>
  </div>
{/snippet}

{#if controller.starting}
  {@render loadingPanel()}
{:else}
  <form
    class="space-y-5 rounded-xl border border-theme-border bg-theme-surface p-5 text-theme-text sm:p-6"
    data-testid="solo-start-form"
    onsubmit={handleSubmit}
  >
    {@render characterPicker()}

    <div class="space-y-1.5">
      <label
        class="block text-sm font-semibold text-theme-text"
        for="solo-start-character-name"
      >
        Character name
      </label>
      <input
        id="solo-start-character-name"
        type="text"
        data-testid="solo-start-character-name"
        class="min-h-11 w-full rounded-lg border border-theme-text/75 bg-theme-bg px-3 py-2 text-base text-theme-text placeholder:text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        placeholder="e.g. Mara Vale"
        value={draft.characterName}
        oninput={(event) => {
          controller.startDraft.characterPresetId = null;
          controller.startDraft.characterName = event.currentTarget.value;
        }}
      />
    </div>

    <div class="space-y-1.5">
      <label
        class="block text-sm font-semibold text-theme-text"
        for="solo-start-premise"
      >
        Premise
      </label>
      <textarea
        id="solo-start-premise"
        rows="3"
        data-testid="solo-start-premise"
        class="min-h-24 w-full resize-y rounded-lg border border-theme-text/75 bg-theme-bg px-3 py-2 text-base leading-relaxed text-theme-text placeholder:text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
        placeholder="Where does the story begin, and what's at stake?"
        value={draft.premise}
        oninput={(event) => {
          controller.startDraft.premise = event.currentTarget.value;
        }}></textarea>
    </div>

    {@render optionalSettings()}
    {@render aiDisclosure()}
    {@render feedbackBlock()}
    {@render actionButtons()}
  </form>
{/if}
