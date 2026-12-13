import { campaignGeneratorService } from "generator-engine/campaign-generator-service";
import { extractPartialJsonStringFields } from "generator-engine/streaming/incremental-json";
import type { CampaignGeneratorService } from "generator-engine/campaign-generator-service";
import type {
  GeneratedDraft,
  GenerationEvent,
  GeneratorRunRequest,
} from "generator-engine/campaign-generator-types";
import { publishGeneratedCapture } from "#lib/services/generator-journal-capture.js";
import { systemClock } from "#lib/utils/runtime-deps.js";
import {
  campaignGeneratorRequestBuilder,
  type CampaignGenerateInput,
} from "./campaign-generator-request.js";
import {
  captureCampaignGeneration,
  reportCampaignArtworkDemand,
  type CampaignArtworkBatch,
} from "./campaign-artwork-report.js";

type Stage = "configure" | "generating" | "review" | "saving" | "error";
const defaultDeps = {
  service: campaignGeneratorService as Pick<
    CampaignGeneratorService,
    "generateDraftStream"
  >,
  requestBuilder: campaignGeneratorRequestBuilder,
  publishGeneratedCapture,
  captureArtworkDemand: captureCampaignGeneration,
  reportArtworkDemand: reportCampaignArtworkDemand,
  clock: systemClock,
  idGenerator: () => crypto.randomUUID(),
};

export type CampaignGenerationDeps = Omit<
  typeof defaultDeps,
  "captureArtworkDemand" | "reportArtworkDemand"
> & {
  captureArtworkDemand?: typeof captureCampaignGeneration;
  reportArtworkDemand?: typeof reportCampaignArtworkDemand;
};

/** Per-modal generation lifecycle, including cancellation and progressive preview. */
export class CampaignGeneration {
  stage = $state<Stage>("configure");
  draft = $state<GeneratedDraft | null>(null);
  streamedFields = $state<Record<string, string>>({});
  streamedJson = $state("");
  currentPhase = $state<string | null>(null);
  errorMsg = $state<string | null>(null);
  private abortController: AbortController | null = null;

  constructor(private readonly deps: CampaignGenerationDeps = defaultDeps) {}

  private clearPreview() {
    this.streamedFields = {};
    this.streamedJson = "";
    this.currentPhase = null;
  }

  configure() {
    this.stage = "configure";
    this.errorMsg = null;
  }

  cancel() {
    this.abortController?.abort();
    this.abortController = null;
    this.clearPreview();
    this.configure();
  }

  reset() {
    this.cancel();
    this.draft = null;
  }

  /** Show a previously generated draft again, without re-publishing it. */
  restoreDraft(draft: GeneratedDraft) {
    this.cancel();
    this.draft = this.withRumourBatchId(draft);
    this.errorMsg = null;
    this.stage = "review";
  }

  private receiveDraft(
    draft: GeneratedDraft,
    onCompleted?: (draft: GeneratedDraft) => void,
  ) {
    // A final draft supersedes non-terminal errors (the engine falls back locally).
    this.draft = this.withRumourBatchId(draft);
    this.errorMsg = null;
    this.stage = "review";
    try {
      this.deps.publishGeneratedCapture(
        {
          generatorId: draft.sourceGeneratorId,
          title: draft.title,
          summary: draft.summary,
        },
        { clock: this.deps.clock },
      );
    } catch (err) {
      console.error("Could not record the generated result:", err);
    }
    try {
      onCompleted?.(draft);
    } catch {
      /* Artwork demand reporting must never affect generation completion. */
    }
    if (import.meta.env.DEV)
      console.debug("[Generator stream] modal received final draft");
  }

  private withRumourBatchId(draft: GeneratedDraft): GeneratedDraft {
    return draft.sourceGeneratorId === "rumour" && !draft.rumourBatchId
      ? {
          ...draft,
          rumourBatchId: this.deps.idGenerator?.() ?? crypto.randomUUID(),
        }
      : draft;
  }

  private receiveDelta(text: string) {
    this.streamedJson += text;
    this.streamedFields = extractPartialJsonStringFields(this.streamedJson);
    if (import.meta.env.DEV)
      console.debug("[Generator stream] modal preview updated", {
        deltaLength: text.length,
        totalLength: this.streamedJson.length,
        fields: Object.keys(this.streamedFields),
      });
  }

  private receiveField(key: string, value: unknown) {
    if (typeof value !== "string") return;
    this.streamedFields = { ...this.streamedFields, [key]: value };
    if (import.meta.env.DEV)
      console.debug("[Generator stream] modal field completed", {
        key,
        valueLength: value.length,
      });
  }

  private receive(
    event: GenerationEvent | { type: "draft"; draft: GeneratedDraft },
    onCompleted?: (draft: GeneratedDraft) => void,
  ) {
    switch (event.type) {
      case "phase":
        this.clearPreview();
        this.currentPhase = event.label;
        break;
      case "delta":
        this.receiveDelta(event.text);
        break;
      case "field":
        this.receiveField(event.key, event.value);
        break;
      case "draft":
        this.receiveDraft(event.draft, onCompleted);
        break;
      default:
        // Error events are non-terminal; fatal failures are thrown by the stream.
        if (import.meta.env.DEV)
          console.debug("[Generator stream] modal event", { type: event.type });
    }
  }

  private async consumeStream(
    runRequest: GeneratorRunRequest,
    signal: AbortSignal,
    onCompleted?: (draft: GeneratedDraft) => void,
  ) {
    for await (const event of this.deps.service.generateDraftStream(
      runRequest,
      signal,
    )) {
      if (signal.aborted) break;
      this.receive(event, onCompleted);
    }
  }

  private reportCapturedDemand(
    run: object,
    batch: CampaignArtworkBatch | undefined,
    signal: AbortSignal,
  ) {
    if (!batch || signal.aborted) return;
    const report =
      this.deps.reportArtworkDemand ?? defaultDeps.reportArtworkDemand;
    void report(run, batch, signal).catch(() => {});
  }

  async generate(
    req: CampaignGenerateInput,
    sourceEntityId: string | null,
    getAIPolicy: () => { isEnabled: boolean; isAvailable: boolean },
  ) {
    if (this.stage === "generating" || this.stage === "saving") return;
    this.stage = "generating";
    this.errorMsg = null;
    this.clearPreview();
    const controller = new AbortController();
    this.abortController = controller;
    try {
      const runRequest = await this.deps.requestBuilder.build(
        req,
        sourceEntityId,
        getAIPolicy,
      );
      const capture =
        this.deps.captureArtworkDemand ?? defaultDeps.captureArtworkDemand;
      const projectDemand = capture(runRequest);
      const run = {};
      if (import.meta.env.DEV)
        console.debug("[Generator stream] modal generation started", {
          generatorId: req.generatorId,
          useAI: runRequest.useAI,
          usesInteraction: !!runRequest.interaction,
        });
      await this.consumeStream(runRequest, controller.signal, (draft) => {
        if (!controller.signal.aborted && projectDemand) {
          this.reportCapturedDemand(
            run,
            projectDemand(draft),
            controller.signal,
          );
        }
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      this.errorMsg = err instanceof Error ? err.message : String(err);
      this.stage = "error";
    } finally {
      if (this.abortController === controller) this.abortController = null;
    }
  }
}
