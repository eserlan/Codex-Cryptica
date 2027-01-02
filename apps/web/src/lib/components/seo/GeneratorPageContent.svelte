<script lang="ts">
  import { createDemandObserver } from "./generator-demand-observer";
  import type { ArtworkCueDiagnostic } from "./generator-artwork-diagnostics";
  import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
  import { curatedArtworkCues } from "./generator-artwork-subjects";
  import { mountGeneratorPage } from "./generator-page-mount";
  import {
    SLUG_FORM_KEY,
    createEmptyFormsState,
    loadSlugDefaults,
    type FullGeneratorFormsState,
    type GeneratorFormKey,
    type GeneratorFormsState,
  } from "./generator-page-defaults-loader";
  import type { OneShotProgressStep } from "generator-engine/one-shot-staged";
  import GeneratorPageOutputExtras from "./GeneratorPageOutputExtras.svelte";
  import {
    FANTASY_NAME_THEME,
    askQuickNamesAi,
    culturesForTheme,
  } from "./quick-names";
  import { nameGeneratorConfig } from "generator-engine/public-names-constants";
  import { onlineStatus } from "#lib/stores/online.svelte.js";
  import { onDestroy, onMount, untrack } from "svelte";
  import { browser } from "$app/env";
  import { page } from "$app/state";
  import { hubContext } from "#lib/stores/hub-context.svelte.js";
  import { publicThemeStore } from "#lib/stores/public-theme.svelte.js";
  import { sessionHubStore } from "#lib/stores/session-hub.svelte.js";
  import { UIPersistence } from "#lib/stores/ui/persistence.js";
  import SEOGeneratorLayout from "./SEOGeneratorLayout.svelte";
  import GeneratorPageFormFields from "./GeneratorPageFormFields.svelte";
  import { FACTION_THEMES } from "generator-engine/public-faction-themes";
  import { themeToQuestGenre } from "generator-engine/quest-theme-map";
  import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";

  import { createGeneratorRemixLoader } from "./generator-page-remix";
  import type { SlugMetaEntry, ValidSlug } from "./generator-types";
  import type { GeneratorGuide } from "./generator-page-guides";
  import { withCategoryRelatedLinks } from "#lib/content/generator-catalogue.js";
  import {
    createGenerate,
    createGeneratorHandlers,
    createOneShotRunControl,
    showsStagedProgress,
    isStreamableSlug,
  } from "./generator-page-generation";
  import { preloadLocalGenerator } from "./generator-page-local-generation.js";
  import { consumeGeneratorOutputAfterReload } from "./generator-output-reload.js";
  import {
    consumeGeneratorSetupState,
    saveGeneratorSetupState,
  } from "./generator-setup-recovery.js";
  import {
    initializeHandoffState,
    setupHandoffNavigation,
    openPlotTwistFromQuest,
    openRosterFromFaction,
    openMemberAsCharacter,
    openAdventureCardHandoff,
    consumeAdventureCardHandoffParams,
    applyPendingDevelopWorld as applyDevelopWorldHandoff,
    type GeneratorHandoffState,
  } from "./generator-page-handoffs";
  import {
    HUB_LABELS,
    HUB_SLUG_TO_THEME_ID,
    SOCIAL_HUB_GENRE_TO_THEME,
    mapAlienRaceGenreToTheme,
    mapStarSystemGenreToTheme,
    mapWorldGenreToTheme,
    mapOneShotGenreToTheme,
    resolveHubGeneratorGenre,
    shouldSyncGeneratorTheme,
  } from "./generator-theme-maps";
  import { syncGeneratorTheme } from "./generator-theme-sync";
  import { generatorShareService } from "#lib/services/sharing/GeneratorShareService.js";
  import {
    resolveInitialActiveTheme,
    resolveOneShotGenre,
  } from "./generator-page-hub-state";
  import type { GeneratorBootstrapConfig } from "./generator-page-bootstrap";
  import { createPageGenreChangeHandlers } from "./generator-page-form-theme";

  let {
    slug,
    urlHubTheme = undefined,
    meta: metaProp = undefined,
    guide: guideProp = undefined,
    initialDraft: initialDraftProp = undefined,
    themeBootstrapConfig: themeBootstrapConfigProp = undefined,
    initialFormDefaults: initialFormDefaultsProp = undefined,
    metaOverrides = undefined,
    initialDraftOverride = undefined,
    persistence = new UIPersistence(),
    loadQuickNamesOverride = undefined,
    loadDefaultsOverride = undefined,

    /**
     * Page copy that differs from the slug's own, for routes that present the
     * same generator under a different URL and pitch.
     *
     * The `/tools/*` pages each hand-wired their own state, generate call and
     * form bindings to say the same thing this component already says for
     * their slug. They now render this and pass their title, description,
     * FAQs, related links and canonical here, so the generator wiring exists
     * once while the pages keep their distinct content and URLs.
     */
    /**
     * Replaces the slug's default initial draft (from server-loaded data) when provided.
     * Used by alternative routes that need a different default draft on first load.
     */
  }: {
    slug: ValidSlug;
    urlHubTheme?: string;
    meta?: SlugMetaEntry;
    guide?: GeneratorGuide;
    initialDraft?: GeneratorOutput | null;
    themeBootstrapConfig?: GeneratorBootstrapConfig;
    initialFormDefaults?: Partial<FullGeneratorFormsState>;
    metaOverrides?: Partial<SlugMetaEntry>;
    initialDraftOverride?: GeneratorOutput;
    persistence?: UIPersistence;
    loadQuickNamesOverride?: () => Promise<
      typeof import("./QuickNamesPanel.svelte")
    >;
    loadDefaultsOverride?: typeof loadSlugDefaults;
  } = $props();

  function createFallbackMeta(targetSlug: ValidSlug): SlugMetaEntry {
    return {
      pageTitle: `${targetSlug} | Codex Cryptica`,
      metaDescription: `Generate ${targetSlug} ideas for your tabletop RPG.`,
      introTitle: targetSlug,
      eyebrow: "Free RPG Tool",
      introText: "Customize options and generate structured drafts.",
      canonicalPath: `/generators/${targetSlug}`,
      keywords: [],
      labels: [],
      faqs: [],
      relatedLinks: [],
    };
  }

  // When arriving via a themed URL, seed hubContext immediately so derived
  // values (backHref, initialHubGenre) compute correctly on first render.
  const _initialSlug = untrack(() => slug);
  const _initialUrlHubTheme = untrack(() => urlHubTheme);
  const _initialPublicThemeId = untrack(() => publicThemeStore.themeId);
  const initialPublicHub = Object.entries(HUB_SLUG_TO_THEME_ID).find(
    ([, id]) => id === _initialPublicThemeId,
  )?.[0];
  const initialHubTheme =
    _initialUrlHubTheme ?? initialPublicHub ?? hubContext.theme;

  const themeBootstrapConfig = $derived<GeneratorBootstrapConfig>(
    themeBootstrapConfigProp ?? { mode: "none" },
  );

  // A themed generator URL also establishes browsing context, even for a
  // generator whose own genre is fixed and not user-customizable.
  $effect(() => {
    if (
      urlHubTheme &&
      Object.prototype.hasOwnProperty.call(HUB_SLUG_TO_THEME_ID, urlHubTheme)
    ) {
      publicThemeStore.setTheme(HUB_SLUG_TO_THEME_ID[urlHubTheme]);
    }
  });

  if (_initialUrlHubTheme) {
    hubContext.set(_initialUrlHubTheme);
  }

  const backHubTheme = $derived(
    urlHubTheme ??
      Object.entries(HUB_SLUG_TO_THEME_ID).find(
        ([, id]) => id === publicThemeStore.themeId,
      )?.[0] ??
      hubContext.theme,
  );
  const backHref = $derived(
    backHubTheme && HUB_LABELS[backHubTheme]
      ? `/generators/${backHubTheme}`
      : "/generators",
  );
  const backLabel = $derived(
    (backHubTheme && HUB_LABELS[backHubTheme]) ?? "All generators",
  );
  const initialHubGenre = resolveHubGeneratorGenre(initialHubTheme);
  const meta = $derived({
    ...(metaProp ?? createFallbackMeta(slug)),
    ...(metaOverrides ?? {}),
  });
  const guide = $derived(meta.guide ?? guideProp);
  const relatedLinks = $derived(
    withCategoryRelatedLinks(slug, meta.relatedLinks ?? []),
  );
  const _initialHandoff = initializeHandoffState(_initialSlug);
  let handoffState = $state<GeneratorHandoffState>({
    ..._initialHandoff,
    autoGeneratedForFactionContext: undefined,
  });
  let quickNamesPinned = $state<string[]>([]);

  const _initialFormDefaults = untrack(() => initialFormDefaultsProp);
  const _initialFormKey = SLUG_FORM_KEY[_initialSlug];
  const _initialSeededFromProp = Boolean(
    _initialFormDefaults && _initialFormDefaults[_initialFormKey],
  );
  const forms = $state<GeneratorFormsState>(
    createEmptyFormsState(_initialFormDefaults),
  );
  const curatedSelections = $state({
    npc: { role: false, ancestry: false },
    dndNpc: { role: false, race: false },
    villain: { archetype: false },
  });
  const artworkCues = $derived(
    curatedArtworkCues(slug, {
      ...$state.snapshot(forms),
      curatedSelections: $state.snapshot(curatedSelections),
    } as Parameters<typeof curatedArtworkCues>[1]),
  );

  function applyHandoffToForms(
    targetSlug: ValidSlug,
    handoff: Pick<
      GeneratorHandoffState,
      | "npcContext"
      | "factionContext"
      | "questPremise"
      | "encounterContext"
      | "dungeonContext"
      | "handoffTone"
    >,
  ): void {
    const patchers: Partial<Record<ValidSlug, () => void>> = {
      npc: () => {
        if (handoff.npcContext) forms.npc.campaignContext = handoff.npcContext;
      },
      "faction-roster": () => {
        if (handoff.factionContext)
          forms.factionRoster.factionContext = handoff.factionContext;
      },
      "plot-twist-generator": () => {
        if (handoff.questPremise)
          forms.plotTwist.premise = handoff.questPremise;
      },
      encounter: () => {
        if (handoff.encounterContext)
          forms.encounter.context = handoff.encounterContext;
        if (handoff.handoffTone) forms.encounter.tone = handoff.handoffTone;
      },
      "dungeon-generator": () => {
        if (handoff.dungeonContext)
          forms.dungeon.campaignContext = handoff.dungeonContext;
      },
    };
    patchers[targetSlug]?.();
  }

  if (_initialSeededFromProp) {
    applyHandoffToForms(_initialSlug, _initialHandoff);
  }

  function handleCustomSelectionChange(
    group: "npc" | "dndNpc" | "villain",
    field: string,
    isCustom: boolean,
  ): void {
    const target = curatedSelections[group] as Record<string, boolean>;
    target[field] = !isCustom;
  }

  let seoLayoutRef = $state<ReturnType<typeof SEOGeneratorLayout> | null>(null);
  let remixDraft = $state<GeneratorOutput | null>(null);

  // Drives the roster's auto-generation explicitly once handoff context
  // has actually settled, rather than have the child guess how long to wait
  // after a client-side navigation (SEOGeneratorLayout is reused across slug
  // navigations, so its own on-mount effects can fire before this page's
  // afterNavigate handler has set the handed-over context — see that
  // component's `triggerExplicitAutoGenerate` doc comment).
  $effect(() => {
    if (
      slug === "faction-roster" &&
      handoffState.factionContext &&
      handoffState.autoGeneratedForFactionContext !==
        handoffState.factionContext
    ) {
      handoffState.autoGeneratedForFactionContext = handoffState.factionContext;
      seoLayoutRef?.triggerExplicitAutoGenerate();
    }
  });

  // Dynamic generator routes reuse this component during client navigation.
  // Read the URL only in the browser so static prerendering remains valid.
  setupHandoffNavigation(
    () => slug,
    handoffState,
    (updates) => {
      Object.assign(handoffState, updates);

      if (updates.questPremise !== undefined)
        forms.plotTwist.premise = updates.questPremise;
      if (updates.factionContext !== undefined)
        forms.factionRoster.factionContext = updates.factionContext;
      if (updates.npcContext !== undefined)
        forms.npc.campaignContext = updates.npcContext;
      if (updates.encounterContext !== undefined)
        forms.encounter.context = updates.encounterContext;
      if (updates.dungeonContext !== undefined)
        forms.dungeon.campaignContext = updates.dungeonContext;
      if (updates.handoffTone) forms.encounter.tone = updates.handoffTone;
      if (updates.handoffTheme) activeTheme = updates.handoffTheme;
    },
  );

  let activeTheme = $state(
    _initialHandoff.handoffTheme ||
      untrack(() =>
        resolveInitialActiveTheme({
          urlHubTheme: _initialUrlHubTheme,
          publicThemeId: _initialPublicThemeId,
          slug: _initialSlug,
          persistence,
          browser: Boolean(browser),
          fallbackTheme: FACTION_THEMES[0],
        }),
      ),
  );
  const setupRecovery = untrack(() =>
    browser
      ? consumeGeneratorSetupState<typeof forms>(meta.canonicalPath)
      : null,
  );
  if (setupRecovery) {
    for (const [key, value] of Object.entries(setupRecovery.forms)) {
      if (key in forms && value && typeof value === "object") {
        const existing = forms[key as keyof typeof forms];
        if (existing && typeof existing === "object") {
          Object.assign(existing, value);
        } else {
          (forms as Record<string, unknown>)[key] = { ...value };
        }
      }
    }
    activeTheme = setupRecovery.activeTheme;
  }
  const setupRecoveryOutput = setupRecovery?.output ?? null;
  const setupRecoveryUseAI = setupRecovery?.useAI ?? true;
  const setupRecoveryPath = setupRecovery
    ? untrack(() => meta.canonicalPath)
    : undefined;
  const setupRecoveryOutputForPath = $derived(
    meta.canonicalPath === setupRecoveryPath ? setupRecoveryOutput : null,
  );
  let lastSlug = $state(_initialSlug);

  // The one-shot genre drives its skin (see syncGeneratorTheme), so a hub URL
  // must seed the genre, otherwise the default genre overrides the hub theme.
  if (
    _initialSeededFromProp &&
    _initialSlug === "one-shot-adventure-generator"
  ) {
    forms.oneShot.genre = resolveOneShotGenre(
      _initialSlug,
      untrack(() => activeTheme),
      FACTION_THEMES,
      forms.oneShot.genre,
    );
  }

  const setActiveTheme = (theme: string) => (activeTheme = theme);
  const genreHandlers = createPageGenreChangeHandlers(setActiveTheme);

  let loadedFormKeys = $state<Partial<Record<GeneratorFormKey, boolean>>>(
    _initialSeededFromProp ? { [_initialFormKey]: true } : {},
  );
  const activeFormKey = $derived(SLUG_FORM_KEY[slug]);
  const defaultsReady = $derived(Boolean(loadedFormKeys[activeFormKey]));
  let defaultsErrorSlug = $state<ValidSlug | null>(null);
  const defaultsLoadError = $derived(defaultsErrorSlug === slug);
  let defaultsLoadRequest = 0;
  let defaultsRetryAttempt = $state(0);
  let pendingMountReconcile = !_initialSeededFromProp;

  function assignSeededFormSlice(
    formKey: GeneratorFormKey,
    slice: Record<string, unknown>,
  ): void {
    const existing = forms[formKey];
    if (existing && typeof existing === "object") {
      Object.assign(existing, slice);
    } else {
      (forms as Record<string, unknown>)[formKey] = { ...slice };
    }
  }

  function applySlugModeDefaults(targetSlug: ValidSlug): void {
    if (targetSlug === "one-shot-adventure-generator") {
      forms.oneShot.genre = resolveOneShotGenre(
        targetSlug,
        activeTheme,
        FACTION_THEMES,
        forms.oneShot.genre,
      );
    } else if (
      targetSlug === "pantheon-generator" ||
      targetSlug === "god-generator"
    ) {
      forms.pantheon.mode =
        targetSlug === "pantheon-generator" ? "pantheon" : "single";
    }
  }

  function applySlugSetupRecovery(targetFormKey: GeneratorFormKey): void {
    if (!setupRecovery || meta.canonicalPath !== setupRecoveryPath) return;
    const recoveredSlice = setupRecovery.forms[targetFormKey];
    if (recoveredSlice && typeof recoveredSlice === "object") {
      assignSeededFormSlice(
        targetFormKey,
        recoveredSlice as Record<string, unknown>,
      );
    }
  }

  function reconcileInitialMount(targetSlug: ValidSlug): void {
    pendingMountReconcile = false;
    if (!browser) return;
    mountGeneratorPage({
      slug: targetSlug,
      hubTheme: initialHubTheme,
      urlHubTheme,
      publicThemeId: _initialPublicThemeId,
      persistence,
      browser: Boolean(browser),
      forms: forms as Parameters<typeof mountGeneratorPage>[0]["forms"],
      setActiveTheme,
      applyWorldHandoff: applyPendingDevelopWorld,
    });
    if (_initialHandoff.handoffTheme && !setupRecovery) {
      setActiveTheme(_initialHandoff.handoffTheme);
    }
  }

  function finalizeSeededSlug(
    targetSlug: ValidSlug,
    targetFormKey: GeneratorFormKey,
  ): void {
    applyHandoffToForms(targetSlug, handoffState);
    applySlugModeDefaults(targetSlug);
    applySlugSetupRecovery(targetFormKey);
    if (pendingMountReconcile) reconcileInitialMount(targetSlug);
    loadedFormKeys[targetFormKey] = true;
    defaultsErrorSlug = null;
  }

  $effect(() => {
    const currentSlug = slug;
    const propDefaults = initialFormDefaultsProp;
    void defaultsRetryAttempt;
    const targetFormKey = SLUG_FORM_KEY[currentSlug];

    if (untrack(() => loadedFormKeys[targetFormKey])) {
      defaultsLoadRequest += 1;
      defaultsErrorSlug = null;
      return;
    }

    const propSlice = propDefaults?.[targetFormKey];
    if (propSlice && typeof propSlice === "object") {
      defaultsLoadRequest += 1;
      assignSeededFormSlice(
        targetFormKey,
        propSlice as Record<string, unknown>,
      );
      finalizeSeededSlug(currentSlug, targetFormKey);
      return;
    }

    const request = ++defaultsLoadRequest;
    defaultsErrorSlug = null;
    const loadDefaults = loadDefaultsOverride ?? loadSlugDefaults;
    void loadDefaults(currentSlug, {
      initialHubGenre,
      handoff: untrack(() => ({ ...handoffState })),
    })
      .then(({ formKey, defaults }) => {
        if (request !== defaultsLoadRequest) return;
        assignSeededFormSlice(formKey, defaults as Record<string, unknown>);
        finalizeSeededSlug(currentSlug, formKey);
      })
      .catch(() => {
        if (request !== defaultsLoadRequest) return;
        defaultsErrorSlug = currentSlug;
      });
  });

  $effect(() => {
    if (slug !== lastSlug) {
      lastSlug = slug;
      forms.pantheon.mode =
        slug === "pantheon-generator" ? "pantheon" : "single";
    }
  });

  $effect(() => {
    if (!defaultsReady) return;
    syncGeneratorTheme({
      slug,
      activeTheme,
      setActiveTheme: (theme) => (activeTheme = theme),
      ...forms,
      mapOneShotGenre: mapOneShotGenreToTheme,
      themeToQuestGenre,
      mapSocialHubGenre: (genre) =>
        SOCIAL_HUB_GENRE_TO_THEME[genre] ?? "Classic Fantasy",
      mapWorldGenre: mapWorldGenreToTheme,
      mapStarSystemGenre: mapStarSystemGenreToTheme,
      mapAlienRaceGenre: mapAlienRaceGenreToTheme,
    });
  });

  // Consumes the "Develop this world" handoff from a generated star system
  // (#1935): a linked major body opens this page with its name, type, and
  // system context in the query string so the World Generator draft starts
  // pre-populated instead of blank. Cleans the URL after reading it.
  function applyPendingDevelopWorld(): void {
    const handoff = applyDevelopWorldHandoff();
    if (handoff) {
      forms.world.dominantFeature = handoff.dominantFeature;
    }
  }

  onMount(() => {
    if (defaultsReady) {
      reconcileInitialMount(slug);
    }
    if (browser) {
      consumeAdventureCardHandoffParams(slug, page.url);
    }
  });

  const loadRemixDraft = createGeneratorRemixLoader({
    getShared: (id) => generatorShareService.get(id),
    onReset: () => (remixDraft = null),
    onLoaded: (result) => {
      remixDraft = result.draft;
      if (result.theme) activeTheme = result.theme;
      window.history.replaceState({}, "", window.location.pathname);
    },
  });

  $effect(() => {
    const remixId = page.url.searchParams.get("remix");
    void loadRemixDraft(browser ? remixId : null, meta.canonicalPath);
  });

  /** Live steps while a one-shot is generated in stages. */
  let oneShotProgress = $state<OneShotProgressStep[] | null>(null);
  let generationReady = $state(false);
  let generationSetupError = $state(false);
  let generationSetupRequest = 0;
  const oneShotRuns = createOneShotRunControl();
  onDestroy(oneShotRuns.dispose);

  async function prepareGeneratorEngine(targetSlug: ValidSlug = slug) {
    const request = ++generationSetupRequest;
    generationReady = false;
    generationSetupError = false;
    try {
      await preloadLocalGenerator(targetSlug);
      if (request === generationSetupRequest) generationReady = true;
    } catch {
      if (request === generationSetupRequest) generationSetupError = true;
    }
  }

  $effect(() => {
    const currentSlug = slug;
    void prepareGeneratorEngine(currentSlug);
  });

  let cueInspector = $state.raw<ArtworkCueDiagnostic | null>(null);
  const demand = createDemandObserver({
    onDiagnostic: (next) => (cueInspector = next),
    isInspectEnabled: () => featureFlags.isEnabled("artworkCueInspector"),
  });
  $effect(() => {
    const current = slug;
    return () => demand.dispose(current);
  });
  const generate = createGenerate({
    getSlug: () => slug,
    getHandlers: () =>
      createGeneratorHandlers({
        ...forms,
        tome: forms.tome ?? {},
        getActiveTheme: () => activeTheme,
        getPlotTwistPremise: () => forms.plotTwist.premise,
        getHandoffQuestPremise: () => handoffState.questPremise,
        getSessionEntities: () => sessionHubStore.entities,
        onOneShotProgress: (steps) => (oneShotProgress = steps),
        oneShotRuns,
      }),
  });

  const isNamesPage = $derived(slug === "names" || slug === "fantasy-names");
  // The genre the names page is set to; the fantasy page is fixed.
  const namesTheme = $derived(
    slug === "names" ? activeTheme : FANTASY_NAME_THEME,
  );

  let reloadedOutput = $state<GeneratorOutput | null>(null);
  $effect(() => {
    const activeRecoveryKey = meta.canonicalPath;
    reloadedOutput = consumeGeneratorOutputAfterReload(activeRecoveryKey);
  });
  const initialDraft = $derived(
    setupRecoveryOutputForPath ??
      reloadedOutput ??
      remixDraft ??
      ((handoffState.questPremise && slug === "plot-twist-generator") ||
      (handoffState.factionContext && slug === "faction-roster") ||
      (handoffState.npcContext && slug === "npc") ||
      (handoffState.encounterContext && slug === "encounter") ||
      (handoffState.dungeonContext && slug === "dungeon-generator")
        ? null
        : (initialDraftOverride ?? initialDraftProp ?? null)),
  );

  // Recovery saves the route form, AI preference, and current output as one operation.
  // fallow-ignore-next-line complexity
  async function reloadAfterGeneratorSetupFailure(recovery?: {
    output?: GeneratorOutput;
    useAI: boolean;
  }) {
    const currentOutput =
      recovery?.output ??
      setupRecoveryOutputForPath ??
      reloadedOutput ??
      undefined;
    if (
      !saveGeneratorSetupState(meta.canonicalPath, {
        forms,
        activeTheme,
        useAI: recovery?.useAI ?? setupRecoveryUseAI,
        output: currentOutput,
      })
    ) {
      try {
        if (currentOutput)
          await navigator.clipboard.writeText(
            JSON.stringify(currentOutput, null, 2),
          );
        window.alert(
          currentOutput
            ? "The generated result was copied. Reload was cancelled."
            : "Could not preserve the form values. Reload was cancelled.",
        );
      } catch {
        window.alert(
          "Could not preserve this generated result. Copy it before reloading.",
        );
      }
      return;
    }
    window.location.reload();
  }
  const adventureCardHandoffHandler = $derived(
    slug === "adventure-generator" || slug === "adventure-idea-generator"
      ? openAdventureCardHandoff
      : undefined,
  );
  let quickNamesRetryAttempt = $state(0);

  function loadQuickNamesPanel(): Promise<
    typeof import("./QuickNamesPanel.svelte")
  > {
    if (loadQuickNamesOverride) return loadQuickNamesOverride();
    return quickNamesRetryAttempt === 0
      ? import("./QuickNamesPanel.svelte")
      : (import("./QuickNamesPanel.svelte?retry") as Promise<
          typeof import("./QuickNamesPanel.svelte")
        >);
  }
</script>

{#snippet quickNames()}
  {#key quickNamesRetryAttempt}
    {#await loadQuickNamesPanel() then { default: QuickNamesPanel }}
      <QuickNamesPanel
        generatorType={slug}
        bind:culture={forms.names.culture}
        gender={forms.names.gender}
        bind:nameType={forms.names.nameType}
        bind:pinned={quickNamesPinned}
        cultureChoices={culturesForTheme(namesTheme)}
        nameTypeChoices={nameGeneratorConfig.nameTypes}
        isOnline={onlineStatus.current}
        askAi={(query) =>
          askQuickNamesAi(
            async (options) =>
              (
                await import("#lib/services/seo/generator-engine.js")
              ).generatorEngine.generateNames(options),
            {
              ...forms.names,
              theme: namesTheme,
              query,
            },
          )}
      />
    {:catch}
      <div
        class="rounded-xl border border-theme-border bg-theme-surface p-4 text-sm text-theme-text"
        role="alert"
      >
        <p class="flex items-center gap-2">
          <span
            class="icon-[lucide--alert-triangle] h-4 w-4 shrink-0"
            aria-hidden="true"
          ></span>
          <span>Quick names could not load.</span>
        </p>
        <button
          type="button"
          class="mt-2 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          onclick={() => (quickNamesRetryAttempt += 1)}
        >
          Retry
        </button>
      </div>
    {/await}
  {/key}
{/snippet}

<SEOGeneratorLayout
  bind:this={seoLayoutRef}
  pageTitle={meta.pageTitle}
  metaDescription={meta.metaDescription}
  introTitle={meta.introTitle}
  eyebrow={meta.eyebrow}
  introText={meta.introText}
  canonicalPath={meta.canonicalPath}
  recoveryKey={meta.canonicalPath}
  ogImage={meta.ogImage}
  ogImageAlt={meta.ogImageAlt}
  keywords={meta.keywords ?? []}
  labels={meta.labels ?? []}
  faqs={meta.faqs ?? []}
  {guide}
  {relatedLinks}
  bind:theme={activeTheme}
  isThemeCustomizable={shouldSyncGeneratorTheme(slug)}
  {themeBootstrapConfig}
  supportsStreaming={isStreamableSlug(slug)}
  {generationReady}
  {generationSetupError}
  onRetryGenerationSetup={reloadAfterGeneratorSetupFailure}
  beginDemand={() =>
    demand.begin(
      slug,
      {
        ...$state.snapshot(forms),
        curatedSelections: $state.snapshot(curatedSelections),
      },
      activeTheme,
    )}
  onDemandSkip={(reason) => demand.recordSkip(slug, activeTheme, reason)}
  {cueInspector}
  curatedCues={artworkCues}
  {generate}
  progressSteps={showsStagedProgress(slug) ? oneShotProgress : null}
  {initialDraft}
  initialDraftIsUserGenerated={Boolean(
    remixDraft || reloadedOutput || setupRecoveryOutputForPath,
  )}
  initialUseAI={setupRecoveryUseAI}
  initialUseAIPath={setupRecoveryPath}
  {backHref}
  {backLabel}
  variant={slug === "names" || slug === "fantasy-names" ? "names" : "default"}
  onGeneratePlotTwist={slug === "quest" || slug === "villain-scheme-generator"
    ? openPlotTwistFromQuest
    : undefined}
  onGenerateRoster={slug === "faction" ? openRosterFromFaction : undefined}
  onOpenMemberAsCharacter={slug === "faction-roster"
    ? openMemberAsCharacter
    : undefined}
  onAdventureCardHandoff={adventureCardHandoffHandler}
  autoGenerateExplicit={slug === "faction-roster"}
  outputLead={isNamesPage ? quickNames : undefined}
  generateLabel={isNamesPage ? "Generate names with notes" : undefined}
  aiToggleScope={isNamesPage
    ? "Applies to Generate names with notes. Quick names has its own Ask AI."
    : undefined}
>
  {#snippet outputExtras(output, replaceOutput, useAI)}
    <GeneratorPageOutputExtras
      {slug}
      recoveryKey={meta.canonicalPath}
      {output}
      {useAI}
      onReplace={replaceOutput}
    />
  {/snippet}
  {#snippet formFields(trigger, isBusy)}
    {#if defaultsLoadError}
      <div
        class="rounded-xl border border-theme-border bg-theme-surface p-4 text-sm text-theme-text"
        role="alert"
      >
        <p class="flex items-center gap-2">
          <span
            class="icon-[lucide--alert-triangle] h-4 w-4 shrink-0"
            aria-hidden="true"
          ></span>
          <span>Generator options could not load.</span>
        </p>
        <button
          type="button"
          class="mt-2 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          onclick={() => (defaultsRetryAttempt += 1)}
        >
          Retry
        </button>
      </div>
    {:else if !defaultsReady}
      <div
        class="flex items-center gap-2 rounded-xl border border-theme-border bg-theme-surface p-4 text-sm text-theme-text"
        role="status"
        aria-live="polite"
      >
        <span
          class="icon-[lucide--loader-2] h-4 w-4 shrink-0 animate-spin"
          aria-hidden="true"
        ></span>
        <span>Loading generator options…</span>
      </div>
    {:else}
      <GeneratorPageFormFields
        {slug}
        bind:activeTheme
        {urlHubTheme}
        {trigger}
        {isBusy}
        bind:npc={forms.npc}
        bind:settlement={forms.settlement}
        bind:magicItem={forms.magicItem}
        bind:minorMagicItem={forms.minorMagicItem}
        bind:artifact={forms.artifact}
        bind:faction={forms.faction}
        bind:factionRoster={forms.factionRoster}
        bind:quest={forms.quest}
        bind:personality={forms.personality}
        bind:rumour={forms.rumour}
        bind:encounter={forms.encounter}
        bind:puzzle={forms.puzzle}
        bind:councilVote={forms.councilVote}
        bind:heist={forms.heist}
        bind:holiday={forms.holiday}
        bind:secretSociety={forms.secretSociety}
        bind:kingdom={forms.kingdom}
        bind:nation={forms.nation}
        bind:socialHub={forms.socialHub}
        bind:tavern={forms.tavern}
        bind:vampireClan={forms.vampireClan}
        bind:nomadClan={forms.nomadClan}
        bind:darkFaction={forms.darkFaction}
        bind:urbanFantasyFaction={forms.urbanFantasyFaction}
        bind:names={forms.names}
        bind:dndNpc={forms.dndNpc}
        bind:pantheon={forms.pantheon}
        bind:ship={forms.ship}
        bind:language={forms.language}
        bind:newsSheet={forms.newsSheet}
        bind:dungeon={forms.dungeon}
        bind:adventure={forms.adventure}
        bind:plotTwist={forms.plotTwist}
        bind:villain={forms.villain}
        bind:comicBookEvent={forms.comicBookEvent}
        bind:origin={forms.origin}
        bind:villainScheme={forms.villainScheme}
        bind:oneShot={forms.oneShot}
        bind:pointCrawl={forms.pointCrawl}
        bind:business={forms.business}
        bind:world={forms.world}
        bind:starSystem={forms.starSystem}
        bind:constellation={forms.constellation}
        bind:alienRace={forms.alienRace}
        bind:creature={forms.creature}
        bind:tome={forms.tome}
        bind:magicSystem={forms.magicSystem}
        bind:mysteryInvestigation={forms.mysteryInvestigation}
        onPersonalityGenreChange={genreHandlers.personality}
        onBusinessGenreChange={genreHandlers.business}
        onMagicSystemGenreChange={genreHandlers.magicSystem}
        onRumourGenreChange={genreHandlers.rumour}
        onPuzzleGenreChange={genreHandlers.puzzle}
        onShipGenreChange={genreHandlers.ship}
        onWorldGenreChange={genreHandlers.world}
        onStarSystemGenreChange={genreHandlers.starSystem}
        onAlienRaceGenreChange={genreHandlers.alienRace}
        onCreatureGenreChange={genreHandlers.creature}
        onCustomSelectionChange={handleCustomSelectionChange}
      />
    {/if}
  {/snippet}
</SEOGeneratorLayout>
