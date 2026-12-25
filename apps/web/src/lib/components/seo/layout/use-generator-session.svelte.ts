import { getCalendarTwistHandoffLayout as getGeneratorHandoffLayout } from "../generator-calendar-twist-handoff";
import { tick, untrack } from "svelte";
import { browser } from "$app/env";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import { onlineStatus } from "#lib/stores/online.svelte.js";
import { sessionHubStore } from "#lib/stores/session-hub.svelte.js";
import { trackEvent } from "#lib/services/analytics/zaraz-analytics.js";
import {
  usesPrivateSummaryHandoff,
  type getGeneratorDocumentLayout,
} from "#lib/components/seo/generator-document-layout.js";
import type { getContextSelection } from "generator-engine/session-hub-helpers";
import { recordGeneratedEntity } from "./record-generated-entity";

type DocumentLayout = ReturnType<typeof getGeneratorDocumentLayout>;
type ContextSelection = ReturnType<typeof getContextSelection>;

export type DemandSkipReason = "forceAI skipped" | "automatic skipped";
export type BeginDemand = () => ((result: GeneratorOutput) => void) | undefined;
type RunOptions = { forceAI?: boolean; automatic?: boolean };
function beginObservation(
  options: RunOptions,
  begin?: BeginDemand,
  onDemandSkip?: (reason: DemandSkipReason) => void,
) {
  try {
    if (options.forceAI) {
      onDemandSkip?.("forceAI skipped");
      return;
    }
    if (options.automatic) {
      onDemandSkip?.("automatic skipped");
      return;
    }
    return begin?.();
  } catch {
    return undefined;
  }
}
export interface GeneratorSessionInputs {
  beginDemand?: BeginDemand;
  onDemandSkip?: (reason: DemandSkipReason) => void;
  getCanonicalPath: () => string | undefined;
  getInitialDraft: () => GeneratorOutput | null;
  getInitialDraftIsUserGenerated: () => boolean;
  getInitialUseAI?: () => boolean | undefined;
  getAutoGenerateExplicit: () => boolean;
  getAiModeRequired: () => boolean;
  getSupportsStreaming: () => boolean;
  getSingleColumn: () => boolean;
  getGeneratorType: () => string;
  getDocumentLayout: () => DocumentLayout;
  getContextSelection: () => ContextSelection;
  getOutputCard: () => HTMLElement | null;
  getCuratedCues?: () => readonly string[];
  generate: (opts: {
    useAI: boolean;
    onPreview?: (preview: GeneratorOutput) => void;
  }) => Promise<GeneratorOutput>;
}

/**
 * Owns the generate lifecycle of a generator page: the seed draft shown on
 * load, explicit user generations (including streamed previews), and the
 * bookkeeping that records a result in the session hub.
 */
export function useGeneratorSession(inputs: GeneratorSessionInputs) {
  let isGenerating = $state(false);
  // Separate flag for the on-mount seed draft so it never blocks (or is blocked
  // by) an explicit user Generate (#1494 review follow-up).
  let isAutoDrafting = $state(false);
  // Once the user explicitly generates, the in-flight seed draft must not clobber
  // their result if it resolves later.
  let userGenerated = $state(false);
  // Follow-up actions must only use a result from a completed explicit run,
  // never the example draft left behind after a failed attempt.
  let userGenerationSucceeded = $state(false);
  // Streaming generators can show a usable draft before their final validation
  // finishes. Keep the loading overlay only until that first preview arrives.
  let hasStreamedPreview = $state(false);
  let generatedData = $state<GeneratorOutput | null>(null);
  let generatedCues = $state.raw<readonly string[]>([]);
  let isExampleDraft = $state(false);
  let errorMessage = $state<string | null>(null);
  let useAI = $state(inputs.getInitialUseAI?.() ?? true);
  // Dismissal flag for the "AI was unavailable, used local" notice; reset on
  // each new generation so a later failure shows it again.
  let aiFallbackDismissed = $state(false);
  let currentEntityId = $state<string | null>(null);
  let resultVersion = $state(0);

  let currentPagePath = $state<string | undefined>(undefined);
  let restoredUseAIPath: string | undefined;
  let generationRunId = 0;
  $effect(() => () => {
    generationRunId += 1;
  });
  let appliedInitialDraft: GeneratorOutput | null | undefined;
  let autoDraftAttemptedForPath = $state<string | undefined>(undefined);

  const isBusy = $derived(isGenerating || isAutoDrafting);
  const showOutputLoading = $derived(isBusy && !hasStreamedPreview);

  function snapshotCuratedCues(): readonly string[] {
    return untrack(() => [...(inputs.getCuratedCues?.() ?? [])]);
  }

  function applyInitialDraftState(
    draft: GeneratorOutput | null,
    isUserGenerated: boolean,
  ) {
    generatedData = draft;
    generatedCues = draft && isUserGenerated ? snapshotCuratedCues() : [];
    userGenerated = isUserGenerated;
    userGenerationSucceeded = isUserGenerated;
    isExampleDraft = !isUserGenerated;
    appliedInitialDraft = draft;
  }

  function restoreUseAIForPath(canonicalPath: string | undefined) {
    const restoredUseAI = inputs.getInitialUseAI?.();
    if (
      restoredUseAI !== undefined &&
      canonicalPath !== undefined &&
      restoredUseAIPath !== canonicalPath
    ) {
      useAI = restoredUseAI;
      restoredUseAIPath = canonicalPath;
    }
  }

  $effect(() => {
    const canonicalPath = inputs.getCanonicalPath();
    const initialDraft = inputs.getInitialDraft();
    const initialIsUserGenerated = inputs.getInitialDraftIsUserGenerated();
    if (canonicalPath !== currentPagePath) {
      generationRunId += 1;
      isGenerating = false;
      hasStreamedPreview = false;
      errorMessage = null;
      currentPagePath = canonicalPath;
      restoreUseAIForPath(canonicalPath);
      applyInitialDraftState(initialDraft, initialIsUserGenerated);
      resultVersion += 1;
    } else if (
      initialDraft !== appliedInitialDraft &&
      initialDraft &&
      !userGenerated
    ) {
      applyInitialDraftState(initialDraft, initialIsUserGenerated);
      if (initialIsUserGenerated) resultVersion += 1;
    }
  });

  $effect(() => {
    const canonicalPath = inputs.getCanonicalPath();
    if (
      browser &&
      !generatedData &&
      !inputs.getAutoGenerateExplicit() &&
      !isAutoDrafting &&
      autoDraftAttemptedForPath !== canonicalPath
    ) {
      autoDraftAttemptedForPath = canonicalPath;
      void handleGenerateOnMount();
    }
  });

  function triggerExplicitAutoGenerate() {
    const canonicalPath = inputs.getCanonicalPath();
    if (autoDraftAttemptedForPath === canonicalPath) return;
    autoDraftAttemptedForPath = canonicalPath;
    void handleGenerate({ automatic: true });
  }

  async function handleGenerateOnMount() {
    if (inputs.getAiModeRequired() || isAutoDrafting || generatedData) return;
    isAutoDrafting = true;
    errorMessage = null;
    try {
      const draft = await inputs.generate({ useAI: false });
      // The user may have triggered (or finished) an explicit generation while
      // this seed draft was in flight; don't overwrite their result.
      if (!userGenerated) generatedData = draft;
    } catch (err: any) {
      console.warn("Failed to generate initial draft:", err);
    } finally {
      isAutoDrafting = false;
    }
  }

  function recordCurrentOutputInHub(output: GeneratorOutput) {
    const documentLayout = getGeneratorHandoffLayout(
      output,
      inputs.getDocumentLayout(),
      inputs.getGeneratorType(),
    );
    currentEntityId = recordGeneratedEntity(
      sessionHubStore,
      $state.snapshot(inputs.getContextSelection()),
      {
        type: output.type,
        kind: output.kind,
        title: output.title,
        summary: usesPrivateSummaryHandoff(inputs.getGeneratorType())
          ? undefined
          : output.summary,
        content: documentLayout.content,
        lore: documentLayout.lore,
        labels: output.labels,
        visualCues: output.visualCues,
        visualCueGroups: output.visualCueGroups,
        curatedCues: generatedCues,
        status: output.status,
      },
    );
  }

  function getPreferredScrollBehavior(): ScrollBehavior {
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return "instant";
    }
    return "smooth";
  }

  /** Side-by-side layouts already show the output; stacked ones scroll to it. */
  async function scrollToOutputIfStacked() {
    const outputCard = inputs.getOutputCard();
    const isStacked = inputs.getSingleColumn() || window.innerWidth < 1024;
    if (
      !browser ||
      !isStacked ||
      !outputCard ||
      typeof outputCard.scrollIntoView !== "function"
    ) {
      return;
    }
    await tick();
    outputCard.scrollIntoView({
      behavior: getPreferredScrollBehavior(),
      block: "start",
    });
  }

  /** AI only when the user opted in *and* we are online, read at click time. */
  function shouldUseAI(forceAI = false) {
    // Read the live status at click time so a generation triggered before
    // status settles still routes correctly (#1494).
    return (
      (forceAI || useAI) && (browser ? navigator.onLine : onlineStatus.current)
    );
  }

  function generateOutput(
    useAI: boolean,
    onPreview: (preview: GeneratorOutput) => void,
  ) {
    if (useAI && inputs.getSupportsStreaming()) {
      return inputs.generate({ useAI, onPreview });
    }
    return inputs.generate({ useAI });
  }

  function completeResult(
    result: GeneratorOutput,
    report: ReturnType<typeof beginObservation>,
  ) {
    if (!result) return;
    try {
      report?.(result);
    } catch {
      /* Best effort only. */
    }
    try {
      recordCurrentOutputInHub(result);
    } catch (err) {
      console.warn("Failed to finish generated-result bookkeeping:", err);
    }
  }

  async function handleGenerate(options: RunOptions = {}) {
    if (isGenerating) return;
    const report = beginObservation(
      options,
      inputs.beginDemand,
      inputs.onDemandSkip,
    );
    const runCues = snapshotCuratedCues();
    const requestId = ++generationRunId;
    const requestPath = inputs.getCanonicalPath();
    const isCurrentRequest = () =>
      requestId === generationRunId &&
      requestPath === inputs.getCanonicalPath();
    userGenerated = true;
    userGenerationSucceeded = false;
    isGenerating = true;
    errorMessage = null;
    aiFallbackDismissed = false;
    hasStreamedPreview = false;
    const generatorType = inputs.getGeneratorType();
    // #1796: only ever fires for an explicit user Generate click, never the
    // silent handleGenerateOnMount() seed draft (that path never sets
    // userGenerated / calls handleGenerate at all).
    trackEvent("generator_started", { generator_type: generatorType });
    const useAINow = shouldUseAI(options.forceAI);
    try {
      void scrollToOutputIfStacked();

      const onPreview = (preview: GeneratorOutput) => {
        if (!isCurrentRequest()) return;
        generatedData = preview;
        generatedCues = runCues;
        isExampleDraft = false;
        hasStreamedPreview = true;
      };
      let result: GeneratorOutput;
      try {
        result = await generateOutput(useAINow, onPreview);
      } catch (err: any) {
        if (isCurrentRequest()) {
          // Keep analytics content-free; the displayed error can contain
          // provider or user-specific details and must never be sent.
          trackEvent("generator_failed", { generator_type: generatorType });
          errorMessage = "Failed to generate: " + (err.message || err);
        }
        return;
      }

      if (!isCurrentRequest()) return;
      generatedData = result;
      generatedCues = runCues;
      userGenerationSucceeded = true;
      isExampleDraft = false;
      resultVersion += 1;
      // #1796: only on the success path — a caught error below means the
      // generation did not complete, so it must not count as one.
      trackEvent("generator_completed", { generator_type: generatorType });

      completeResult(result, report);
    } finally {
      if (isCurrentRequest()) isGenerating = false;
    }
  }

  /** Replaces the current result with an accepted refinement. */
  function applyRefinedOutput(
    output: GeneratorOutput,
    entityId: string,
    curatedCues: readonly string[] = generatedCues,
  ) {
    generatedData = output;
    generatedCues = curatedCues;
    isExampleDraft = false;
    userGenerated = true;
    userGenerationSucceeded = true;
    currentEntityId = entityId;
    resultVersion += 1;
  }

  /** Swaps in an edited version of the current result (e.g. one scene redone). */
  function replaceOutput(output: GeneratorOutput) {
    generatedData = output;
  }

  return {
    handleGenerate,
    replaceOutput,
    triggerExplicitAutoGenerate,
    applyRefinedOutput,
    dismissAiFallback() {
      aiFallbackDismissed = true;
    },
    get generatedData() {
      return generatedData;
    },
    get generatedCues() {
      return generatedCues;
    },
    get isExampleDraft() {
      return isExampleDraft;
    },
    get userGenerationSucceeded() {
      return userGenerationSucceeded;
    },
    get currentEntityId() {
      return currentEntityId;
    },
    get resultVersion() {
      return resultVersion;
    },
    get isBusy() {
      return isBusy;
    },
    get showOutputLoading() {
      return showOutputLoading;
    },
    get aiFallbackDismissed() {
      return aiFallbackDismissed;
    },
    get errorMessage() {
      return errorMessage;
    },
    set errorMessage(value: string | null) {
      errorMessage = value;
    },
    get useAI() {
      return useAI;
    },
    set useAI(value: boolean) {
      useAI = value;
    },
  };
}
