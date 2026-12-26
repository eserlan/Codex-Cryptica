<script lang="ts">
  import {
    SOLO_PREMISE_STARTERS,
    SOLO_PUBLISHED_PACKAGES,
    findMatchingSavedPackageRun,
    type SoloPendingLaunchPrompt,
    type SoloPremiseStarter,
    type SoloPublishedCatalogEntry,
  } from "./solo-adventure-launch.js";
  import {
    buildSoloRecoveryHandlers,
    type SoloAdventureSessionController,
  } from "./solo-adventure-session.svelte.js";
  import {
    createDefaultPackageCharacterChoice,
    isPackageCharacterChoiceValid,
  } from "./solo-package-character.js";
  import SoloAdventureRecovery from "./SoloAdventureRecovery.svelte";
  import SoloPackageCharacterPicker from "./SoloPackageCharacterPicker.svelte";

  let {
    controller,
    vaultCharacters = [],
  }: {
    controller: SoloAdventureSessionController;
    vaultCharacters?: ReadonlyArray<{ id: string; name: string }>;
  } = $props();

  const busy = $derived(
    Boolean(controller.launchingId) ||
      controller.starting ||
      controller.resumingHandoff,
  );
  const cancelDisabled = $derived(
    Boolean(controller.launchingId) || controller.starting,
  );
  const recovery = $derived(controller.effectiveRecovery);
  const recoveryHandlers = $derived(buildSoloRecoveryHandlers(controller));

  const primaryBtn =
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-theme-primary px-4 py-2 text-sm font-bold text-theme-on-primary transition hover:ring-2 hover:ring-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed";
  const outlinedBtn =
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-theme-text/75 bg-theme-bg px-3 py-2 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary disabled:cursor-not-allowed";
</script>

{#snippet handoffBanner(prompt: SoloPendingLaunchPrompt)}
  <section
    class="space-y-3 rounded-xl border border-theme-border bg-theme-surface p-4 text-theme-text shadow-sm"
    data-testid="solo-handoff-resume-choice"
  >
    <div class="flex flex-wrap items-center gap-2">
      <span
        class="rounded-full border border-theme-border bg-theme-bg px-2.5 py-0.5 text-xs font-semibold text-theme-text"
      >
        Playable package
      </span>
      {#if prompt.match.kind === "changed-version"}
        <span
          class="rounded-full border border-theme-danger bg-theme-bg px-2.5 py-0.5 text-xs font-semibold text-theme-text"
        >
          Updated version
        </span>
      {/if}
    </div>
    <div class="space-y-1">
      <h2 class="font-header text-lg font-bold text-theme-text">
        {prompt.card.title}
      </h2>
      <p class="text-sm leading-relaxed text-theme-text">
        {prompt.card.teaser}
      </p>
      <p class="text-xs text-theme-text">
        {prompt.match.kind === "changed-version"
          ? "You already have an active run of an earlier version. Resume your saved run, or start fresh with this updated version."
          : "You already have this adventure in progress. Resume where you left off, or start a fresh run."}
      </p>
    </div>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        class={primaryBtn}
        data-testid="solo-handoff-resume"
        disabled={busy}
        onclick={() => void controller.confirmHandoffResume()}
      >
        {controller.resumingHandoff ? "Opening…" : "Resume saved adventure"}
      </button>
      <button
        type="button"
        class={outlinedBtn}
        data-testid="solo-handoff-fresh"
        disabled={busy}
        onclick={() => void controller.confirmHandoffFresh()}
      >
        Start a fresh run
      </button>
      <button
        type="button"
        class={outlinedBtn}
        data-testid="solo-handoff-cancel"
        disabled={cancelDisabled}
        onclick={() => controller.dismissHandoff()}
      >
        Cancel
      </button>
    </div>
  </section>
{/snippet}

{#snippet packageCard(entry: SoloPublishedCatalogEntry)}
  {@const match = findMatchingSavedPackageRun(
    controller.savedAdventures,
    entry.id,
  )}
  {@const isLaunching = controller.launchingId === entry.id}
  <article
    class="space-y-3 rounded-xl border border-theme-border bg-theme-surface p-4 text-theme-text"
    data-testid={`solo-package-card-${entry.id}`}
  >
    <div class="flex flex-wrap items-center gap-2">
      <span
        class="rounded-full border border-theme-border bg-theme-bg px-2.5 py-0.5 text-xs font-semibold text-theme-text"
      >
        Playable package
      </span>
      <span class="text-xs text-theme-text">{entry.tone}</span>
    </div>
    <div class="space-y-1">
      <h3 class="font-header text-base font-bold text-theme-text">
        {entry.title}
      </h3>
      <p class="text-sm leading-relaxed text-theme-text">{entry.teaser}</p>
    </div>
    <ul class="flex flex-wrap gap-1.5" aria-label="Themes">
      {#each entry.themes as theme (theme)}
        <li
          class="rounded border border-theme-border bg-theme-bg px-2 py-0.5 text-xs text-theme-text"
        >
          {theme}
        </li>
      {/each}
    </ul>
    <div class="flex flex-wrap gap-2">
      {#if match}
        <button
          type="button"
          class={primaryBtn}
          data-testid={`solo-catalog-resume-${entry.id}`}
          disabled={busy}
          onclick={() =>
            void controller.openSession(
              match.item.vaultId,
              match.item.entry.id,
            )}
        >
          Resume
        </button>
        <button
          type="button"
          class={outlinedBtn}
          data-testid={`solo-catalog-fresh-${entry.id}`}
          disabled={busy}
          onclick={() =>
            void controller.launchPublishedAdventure(entry.id, {
              forceFresh: true,
            })}
        >
          Start fresh
        </button>
      {:else}
        <button
          type="button"
          class={primaryBtn}
          data-testid={`solo-catalog-play-${entry.id}`}
          disabled={busy}
          onclick={() => void controller.launchPublishedAdventure(entry.id)}
        >
          {isLaunching ? "Opening…" : "Play this adventure"}
        </button>
      {/if}
    </div>
  </article>
{/snippet}

{#snippet premiseCard(starter: SoloPremiseStarter)}
  <article
    class="space-y-3 rounded-xl border border-dashed border-theme-border bg-theme-surface p-4 text-theme-text"
    data-testid={`solo-premise-card-${starter.id}`}
  >
    <div class="flex flex-wrap items-center gap-2">
      <span
        class="rounded-full border border-theme-border bg-theme-bg px-2.5 py-0.5 text-xs font-semibold text-theme-text"
      >
        Premise
      </span>
      <span class="text-xs text-theme-text capitalize">{starter.theme}</span>
    </div>
    <div class="space-y-1">
      <h3 class="font-header text-base font-bold text-theme-text">
        {starter.title}
      </h3>
      <p class="text-sm leading-relaxed text-theme-text">{starter.teaser}</p>
    </div>
    <button
      type="button"
      class={outlinedBtn}
      data-testid={`solo-catalog-premise-${starter.id}`}
      disabled={busy}
      onclick={() => void controller.launchPremiseStarter(starter.id)}
    >
      Play this premise
    </button>
  </article>
{/snippet}

<div class="space-y-6 text-theme-text" data-testid="solo-adventure-catalog">
  {#if controller.handoffError}
    <p
      role="alert"
      data-testid="solo-handoff-error"
      class="rounded-lg border border-theme-danger bg-theme-surface px-4 py-3 text-sm text-theme-text"
    >
      {controller.handoffError}
    </p>
  {/if}

  {#if recovery}
    <SoloAdventureRecovery
      {recovery}
      hasPersonalKey={controller.hasPersonalKey}
      {busy}
      {...recoveryHandlers}
    />
  {/if}

  {#if controller.handoffPrompt}
    {@render handoffBanner(controller.handoffPrompt)}
  {:else if controller.pendingLaunchConsent}
    {@const activeCharacterChoice =
      controller.selectedPackageCharacter ??
      createDefaultPackageCharacterChoice(controller.pendingLaunchConsent.pkg)}
    {@const selectionValid = isPackageCharacterChoiceValid(
      activeCharacterChoice,
    )}
    <section
      class="space-y-3 rounded-xl border border-theme-border bg-theme-surface p-4 text-theme-text shadow-sm"
      data-testid="solo-consent-launch-card"
    >
      <div class="space-y-1">
        <span
          class="rounded-full border border-theme-border bg-theme-bg px-2.5 py-0.5 text-xs font-semibold text-theme-text"
        >
          Ready to launch
        </span>
        <h2 class="font-header text-lg font-bold text-theme-text">
          {controller.pendingLaunchConsent.card.title}
        </h2>
        <p class="text-sm leading-relaxed text-theme-text">
          {controller.pendingLaunchConsent.card.teaser}
        </p>
      </div>
      <SoloPackageCharacterPicker
        pkg={controller.pendingLaunchConsent.pkg}
        {vaultCharacters}
        choice={activeCharacterChoice}
        disabled={busy}
        onchange={(next) => controller.setPendingLaunchCharacter(next)}
      />
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class={primaryBtn}
          data-testid="solo-consent-continue"
          disabled={busy || !controller.aiDisclosureAccepted || !selectionValid}
          onclick={() => void controller.continuePendingPackageLaunch()}
        >
          {busy
            ? "Opening…"
            : `Start ${controller.pendingLaunchConsent.card.title}`}
        </button>
        <button
          type="button"
          class={outlinedBtn}
          data-testid="solo-consent-cancel"
          disabled={busy}
          onclick={() => controller.dismissHandoff()}
        >
          Cancel
        </button>
      </div>
    </section>
  {/if}

  <label
    class="flex cursor-pointer items-start gap-2.5 rounded-lg border border-theme-border bg-theme-surface p-3 text-xs leading-relaxed text-theme-text"
    data-testid="solo-catalog-ai-disclosure"
  >
    <input
      type="checkbox"
      class="mt-0.5 h-4 w-4 shrink-0 accent-theme-primary"
      data-testid="solo-catalog-ai-disclosure-checkbox"
      checked={controller.aiDisclosureAccepted}
      onchange={(event) =>
        controller.setAiDisclosureAccepted(event.currentTarget.checked)}
    />
    <span>
      I understand that starting sends the adventure title, premise, and
      selected adventure context to the configured AI provider to generate the
      opening scene.
    </span>
  </label>

  <section class="space-y-3" data-testid="solo-catalog-packages">
    <div class="space-y-1">
      <h2 class="font-header text-base font-bold text-theme-text">
        Prepared adventures
      </h2>
      <p class="text-sm text-theme-text">
        Full playable modules with structured scenes. Spoilers stay hidden until
        you discover them.
      </p>
    </div>
    <div class="space-y-3">
      {#each SOLO_PUBLISHED_PACKAGES as entry (entry.id)}
        {@render packageCard(entry)}
      {/each}
    </div>
  </section>

  <section class="space-y-3" data-testid="solo-catalog-premises">
    <div class="space-y-1">
      <h2 class="font-header text-base font-bold text-theme-text">
        Story premises
      </h2>
      <p class="text-sm text-theme-text">
        Open-ended starting hooks improvised turn by turn without a prebuilt
        module.
      </p>
    </div>
    <div class="space-y-3">
      {#each SOLO_PREMISE_STARTERS as starter (starter.id)}
        {@render premiseCard(starter)}
      {/each}
    </div>
  </section>
</div>
