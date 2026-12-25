import { getCalendarTwistHandoffLayout as getGeneratorHandoffLayout } from "../generator-calendar-twist-handoff";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { RefinementDocument } from "generator-engine/generator-refinement";
import type { SessionEntity } from "generator-engine/session-hub-helpers";
import { GeneratorRefinementService } from "#lib/services/GeneratorRefinementService.svelte.js";
import { sessionHubStore } from "#lib/stores/session-hub.svelte.js";
import { loreMergeStore } from "#lib/stores/ui/lore-merge.svelte.js";
import { buildLoreMergePlan } from "#lib/utils/lore-sections.js";
import { trackEvent } from "#lib/services/analytics/zaraz-analytics.js";
import {
  usesPrivateSummaryHandoff,
  usesSourceHandoff,
  type getGeneratorDocumentLayout,
} from "#lib/components/seo/generator-document-layout.js";
import { getContextSelection } from "generator-engine/session-hub-helpers";
import { recordGeneratedEntity } from "./record-generated-entity";

type DocumentLayout = ReturnType<typeof getGeneratorDocumentLayout>;
type ContextSelection = ReturnType<typeof getContextSelection>;
type RefinementOrigin = "current_output" | "session_hub";

type ArtworkCues = Pick<
  SessionEntity,
  "visualCues" | "visualCueGroups" | "curatedCues"
>;

function resolveVisualCues(
  base: GeneratorOutput | null,
  fallback: ArtworkCues,
): Pick<ArtworkCues, "visualCues" | "visualCueGroups"> {
  const cues = base?.visualCues;
  if (cues && cues.length > 0) return { visualCues: cues };
  return {
    ...(fallback.visualCues?.length ? { visualCues: fallback.visualCues } : {}),
    ...(fallback.visualCueGroups
      ? { visualCueGroups: fallback.visualCueGroups }
      : {}),
  };
}

function buildAcceptedOutput(
  document: RefinementDocument,
  base: GeneratorOutput | null,
  fallbackCues: ArtworkCues,
): GeneratorOutput {
  const baseFields = base ?? ({} as Partial<GeneratorOutput>);
  return {
    ...baseFields,
    type: document.type as GeneratorOutput["type"],
    ...(document.kind ? { kind: document.kind } : {}),
    ...resolveVisualCues(base, fallbackCues),
    title: document.title,
    summary: document.summary ?? "",
    content: document.content,
    lore: document.lore ?? "",
    labels: document.labels,
    status: document.status ?? "draft",
    aiFallback: undefined,
  };
}

/** The refine flow: open the modal for a result, merge lore, accept or cancel. */
export function useGeneratorRefinement(deps: {
  getGeneratorType: () => string;
  getGeneratedData: () => GeneratorOutput | null;
  getDocumentLayout: () => DocumentLayout;
  getCurrentEntityId: () => string | null;
  getContextSelection: () => ContextSelection;
  canRefineCurrentOutput: () => boolean;
  /** Cues from the form choices behind the current result. */
  getGeneratedCues?: () => readonly string[];
  applyRefinedOutput: (
    output: GeneratorOutput,
    entityId: string,
    curatedCues: readonly string[],
  ) => void;
  onOpenFromHub: () => void;
}) {
  const service = new GeneratorRefinementService();
  let open = $state(false);
  let origin = $state<RefinementOrigin | null>(null);
  let sourceId = $state<string | undefined>(undefined);
  let sourceDocument = $state<RefinementDocument | null>(null);
  let sourceCues: ArtworkCues = {};

  function reset() {
    open = false;
    origin = null;
    sourceId = undefined;
    sourceDocument = null;
    sourceCues = {};
  }

  function start(
    source: Parameters<typeof service.start>[0] & ArtworkCues,
    from: RefinementOrigin,
    fromId?: string,
  ) {
    const { visualCues, visualCueGroups, curatedCues } =
      $state.snapshot(source);
    sourceCues = { visualCues, visualCueGroups, curatedCues };
    sourceDocument = service.start(source);
    origin = from;
    sourceId = fromId;
    open = true;
    trackEvent("generator_refinement_opened", {
      generator_type: deps.getGeneratorType(),
      source: from,
    });
  }

  function openForCurrentOutput() {
    const generatedData = deps.getGeneratedData();
    if (!generatedData || !deps.canRefineCurrentOutput()) return;
    const documentLayout = getGeneratorHandoffLayout(
      generatedData,
      deps.getDocumentLayout(),
      deps.getGeneratorType(),
    );
    const source = usesSourceHandoff(deps.getGeneratorType())
      ? documentLayout
      : {
          content: documentLayout.content || generatedData.content,
          lore: documentLayout.lore || generatedData.lore,
        };
    start(
      {
        ...generatedData,
        ...source,
        curatedCues: [...(deps.getGeneratedCues?.() ?? [])],
      },
      "current_output",
      deps.getCurrentEntityId() ?? undefined,
    );
  }

  function openForHubEntity(entity: SessionEntity) {
    deps.onOpenFromHub();
    start(entity, "session_hub", entity.id);
  }

  function cancel() {
    service.cancel();
    reset();
    trackEvent("generator_refinement_cancelled", {
      generator_type: deps.getGeneratorType(),
    });
  }

  function onRequested(repeated: boolean) {
    trackEvent("generator_refinement_requested", {
      generator_type: deps.getGeneratorType(),
      source: origin ?? "current_output",
      repeated,
    });
  }

  /** Lets the user resolve lore conflicts; null means they backed out. */
  async function resolveLore(document: RefinementDocument) {
    if (
      !sourceDocument?.lore ||
      !document.lore ||
      sourceDocument.lore === document.lore
    ) {
      return document;
    }
    const plan = buildLoreMergePlan(sourceDocument.lore, document.lore);
    if (!plan.hasChanges) return document;

    open = false;
    const resolvedLore = await loreMergeStore.request(
      plan,
      sourceDocument.title,
    );
    if (resolvedLore === null) {
      open = true;
      return null;
    }
    return { ...document, lore: resolvedLore };
  }

  async function accept(proposed: RefinementDocument) {
    const document = await resolveLore(proposed);
    if (!document) return;

    const acceptedOrigin = origin ?? "current_output";
    const fromId = sourceId;
    const generatedData = deps.getGeneratedData();
    const draft = buildAcceptedOutput(
      document,
      acceptedOrigin === "current_output" ? generatedData : null,
      sourceCues,
    );
    // A refinement may repeat the Table Card's secret in its body. Apply
    // the same handoff boundary before recording it in the Session Hub.
    const accepted = {
      ...draft,
      ...getGeneratorHandoffLayout(
        draft,
        { content: draft.content, lore: draft.lore ?? "" },
        deps.getGeneratorType(),
      ),
    };

    const curatedCues = sourceCues.curatedCues ?? [];
    const derivedId = recordGeneratedEntity(
      sessionHubStore,
      $state.snapshot(deps.getContextSelection()),
      {
        ...accepted,
        curatedCues,
        summary: usesPrivateSummaryHandoff(deps.getGeneratorType())
          ? undefined
          : accepted.summary,
      },
      {
        ...(fromId ? { derivedFromEntityId: fromId } : {}),
        derivation: "refine",
      },
    );
    deps.applyRefinedOutput(accepted, derivedId, curatedCues);
    if (fromId) sessionHubStore.removeEntity(fromId);

    const acceptedIteration = service.iteration;
    service.accept();
    reset();
    trackEvent("generator_refinement_accepted", {
      generator_type: deps.getGeneratorType(),
      source: acceptedOrigin,
      iteration: acceptedIteration,
    });
  }

  return {
    service,
    openForCurrentOutput,
    openForHubEntity,
    cancel,
    onRequested,
    accept,
    get open() {
      return open;
    },
  };
}
