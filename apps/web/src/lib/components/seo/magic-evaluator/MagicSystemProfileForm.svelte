<script lang="ts">
  import {
    MAGIC_DESIGN_INTENTS,
    MAGIC_INTENT_METADATA,
    MAGIC_LIMITS,
  } from "generator-engine/magic-evaluator";
  import type { MagicEvaluatorStore } from "#lib/stores/magic-evaluator.svelte.js";

  let { store }: { store: MagicEvaluatorStore } = $props();

  const profile = $derived(store.evaluation.profile);
  const selectedIntent = $derived(MAGIC_INTENT_METADATA[profile.intent]);
</script>

<section
  aria-labelledby="magic-profile-heading"
  class="rounded-2xl border border-theme-border bg-theme-surface p-5 sm:p-6 shadow-md space-y-5"
>
  <div
    class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-theme-border/70 pb-4"
  >
    <div>
      <p
        class="font-mono text-xs font-bold uppercase tracking-[0.2em] text-theme-text"
      >
        Step 1
      </p>
      <h2
        id="magic-profile-heading"
        class="font-header text-xl sm:text-2xl font-bold text-theme-text"
      >
        Design intent &amp; rules
      </h2>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onclick={() => store.loadWorkedExample()}
        class="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-theme-border-interactive bg-theme-bg px-3.5 py-2 text-sm font-semibold text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary transition-colors cursor-pointer"
      >
        <span class="icon-[lucide--book-open] h-4 w-4" aria-hidden="true"
        ></span>
        Load worked example
      </button>
      <button
        type="button"
        onclick={() => store.resetEvaluation()}
        disabled={!store.hasContent}
        class="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-theme-border-interactive bg-theme-bg px-3.5 py-2 text-sm font-semibold text-theme-text hover:border-theme-primary disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary transition-colors cursor-pointer"
      >
        <span class="icon-[lucide--rotate-ccw] h-4 w-4" aria-hidden="true"
        ></span>
        Reset
      </button>
    </div>
  </div>

  {#if store.storageWarning}
    <div
      role="status"
      aria-live="polite"
      class="flex items-start gap-2.5 rounded-xl border border-theme-warning bg-theme-bg p-3 text-sm text-theme-text"
    >
      <span
        class="icon-[lucide--alert-triangle] h-4 w-4 shrink-0 mt-0.5 text-theme-text"
        aria-hidden="true"
      ></span>
      <p>{store.storageWarning}</p>
    </div>
  {/if}

  {#if store.statusMessage}
    <div
      role="status"
      aria-live="polite"
      data-testid="evaluator-status-banner"
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-theme-primary/50 bg-theme-bg px-3.5 py-2.5 text-sm text-theme-text"
    >
      <div class="flex items-center gap-2 min-w-0">
        <span
          class="icon-[lucide--check-circle-2] h-4 w-4 shrink-0 text-theme-primary"
          aria-hidden="true"
        ></span>
        <span>{store.statusMessage}</span>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        {#if store.undoSnapshot}
          <button
            type="button"
            onclick={() => store.undoLastResetOrLoad()}
            class="rounded-lg border border-theme-border-interactive bg-theme-surface px-2.5 py-1 text-xs font-bold text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
          >
            Undo
          </button>
        {/if}
        <button
          type="button"
          onclick={() => store.dismissStatusMessage()}
          aria-label="Dismiss status message"
          class="rounded p-1 text-theme-text hover:bg-theme-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary cursor-pointer"
        >
          <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
        </button>
      </div>
    </div>
  {/if}

  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
    <div class="space-y-1.5">
      <label
        for="magic-system-name"
        class="block text-sm font-semibold text-theme-text"
      >
        System name
      </label>
      <input
        id="magic-system-name"
        type="text"
        maxlength={MAGIC_LIMITS.name}
        value={profile.name}
        oninput={(e) => store.updateProfile({ name: e.currentTarget.value })}
        placeholder="e.g. Bell-Foundry Resonance or Storm-Salt Binding"
        class="w-full rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-sm text-theme-text placeholder:text-theme-text/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      />
    </div>

    <div class="space-y-1.5">
      <label
        for="magic-genre-tone"
        class="block text-sm font-semibold text-theme-text"
      >
        Genre &amp; tone
      </label>
      <input
        id="magic-genre-tone"
        type="text"
        maxlength={MAGIC_LIMITS.genreTone}
        value={profile.genreTone}
        oninput={(e) =>
          store.updateProfile({ genreTone: e.currentTarget.value })}
        placeholder="e.g. Low-fantasy fenland intrigue, mythic horror"
        class="w-full rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-sm text-theme-text placeholder:text-theme-text/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      />
    </div>
  </div>

  <fieldset class="space-y-2.5">
    <legend class="text-sm font-semibold text-theme-text">
      Design intent
    </legend>
    <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
      {#each MAGIC_DESIGN_INTENTS as intentId (intentId)}
        {@const meta = MAGIC_INTENT_METADATA[intentId]}
        {@const selected = profile.intent === intentId}
        <label
          class="relative flex cursor-pointer flex-col gap-1 rounded-xl border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-theme-primary {selected
            ? 'border-theme-primary bg-theme-primary/15'
            : 'border-theme-border-interactive bg-theme-bg hover:border-theme-primary'}"
        >
          <input
            type="radio"
            name="magic-design-intent"
            value={intentId}
            checked={selected}
            onchange={() => store.setIntent(intentId)}
            class="sr-only"
          />
          <span class="flex items-center justify-between gap-2">
            <span class="font-header text-base font-bold text-theme-text">
              {meta.label}
            </span>
            {#if selected}
              <span
                class="icon-[lucide--check-circle-2] h-4 w-4 text-theme-primary shrink-0"
                aria-hidden="true"
              ></span>
            {/if}
          </span>
          <span class="text-xs leading-relaxed text-theme-text">
            {meta.tagline}
          </span>
        </label>
      {/each}
    </div>
    <p
      class="rounded-lg border border-theme-border/70 bg-theme-bg px-3.5 py-2.5 text-sm leading-relaxed text-theme-text"
    >
      <strong>{selectedIntent.label}:</strong>
      {selectedIntent.summary}
      <span class="block mt-1">
        <strong>What matters most:</strong>
        {selectedIntent.whatMattersMost}
      </span>
    </p>
  </fieldset>

  <div class="space-y-1.5">
    <label
      for="magic-premise-rules"
      class="block text-sm font-semibold text-theme-text"
    >
      Core premise &amp; rules
    </label>
    <textarea
      id="magic-premise-rules"
      rows="4"
      maxlength={MAGIC_LIMITS.premiseAndRules}
      value={profile.premiseAndRules}
      oninput={(e) =>
        store.updateProfile({ premiseAndRules: e.currentTarget.value })}
      placeholder="Where does power come from, how is it worked, what does it cost, and what can it never do?"
      class="w-full resize-y rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-sm leading-relaxed text-theme-text placeholder:text-theme-text/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    ></textarea>
  </div>

  <div class="space-y-1.5">
    <label
      for="magic-story-goal"
      class="block text-sm font-semibold text-theme-text"
    >
      What this magic is meant to do for your story or table
    </label>
    <textarea
      id="magic-story-goal"
      rows="3"
      maxlength={MAGIC_LIMITS.storyOrTableGoal}
      value={profile.storyOrTableGoal}
      oninput={(e) =>
        store.updateProfile({ storyOrTableGoal: e.currentTarget.value })}
      placeholder="e.g. Force hard tactical bargains during investigations, or preserve eerie dread in the wilderness."
      class="w-full resize-y rounded-lg border border-theme-border-interactive bg-theme-bg px-3 py-2 text-sm leading-relaxed text-theme-text placeholder:text-theme-text/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    ></textarea>
  </div>
</section>
