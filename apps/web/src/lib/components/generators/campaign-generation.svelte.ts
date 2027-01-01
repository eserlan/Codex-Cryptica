import { campaignGeneratorService } from "generator-engine/campaign-generator-service";
import { extractPartialJsonStringFields } from "generator-engine/streaming/incremental-json";
import type { CampaignGeneratorService } from "generator-engine/campaign-generator-service";
import type {
  GeneratedDraft,
  GenerationEvent,
  GeneratorRunRequest,
} from "generator-engine/campaign-generator-types";
import type { StagedProgressStep } from "generator-engine/staged-progress";
import type { OneShotMaterialiseOutcome } from "#lib/services/generators/one-shot-materialise-types.js";
import { publishGeneratedCapture } from "#lib/services/generator-journal-capture.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { systemClock } from "#lib/utils/runtime-deps.js";
import {
  campaignGeneratorRequestBuilder,
  type CampaignGenerateInput,
} from "./campaign-generator-request.js";

export type CampaignGenerationStage =
  | "configure"
  | "generating"
  | "review"
  | "saving"
  | "saved"
  | "error";

export interface CampaignRunContext {
  generatorId: string;
  themeId?: string;
  options: Record<string, unknown>;
}

export interface CampaignGenerationDeps {
  service: Pick<CampaignGeneratorService, "generateDraftStream">;
  requestBuilder: Pick<typeof campaignGeneratorRequestBuilder, "build">;
  publishGeneratedCapture: typeof publishGeneratedCapture;
  clock: typeof systemClock;
  idGenerator?: () => string;
  getActiveVaultId?: () => string | null;
}

const defaultDeps: CampaignGenerationDeps = {
  service: campaignGeneratorService as Pick<
    CampaignGeneratorService,
    "generateDraftStream"
  >,
  requestBuilder: campaignGeneratorRequestBuilder,
  publishGeneratedCapture,
  clock: systemClock,
  idGenerator: () => crypto.randomUUID(),
  getActiveVaultId: () => vault.activeVaultId,
};

/** Per-modal generation lifecycle, including cancellation and progressive preview. */
export class CampaignGeneration {
  stage = $state<CampaignGenerationStage>("configure");
  draft = $state<GeneratedDraft | null>(null);
  lastRunContext = $state<CampaignRunContext | null>(null);
  streamedFields = $state<Record<string, string>>({});
  streamedJson = $state("");
  currentPhase = $state<string | null>(null);
  progressSteps = $state<StagedProgressStep[] | null>(null);
  requestVaultId = $state<string | null>(null);
  oneShotPackageId = $state<string | null>(null);
  savedOutcome = $state<OneShotMaterialiseOutcome | null>(null);
  /** Entries a failed save created and could not remove; cleared before a retry. */
  leftoverEntityIds = $state<string[]>([]);
  errorMsg = $state<string | null>(null);
  private abortController: AbortController | null = null;
  private pendingRunContext: CampaignRunContext | null = null;

  constructor(private readonly deps: CampaignGenerationDeps = defaultDeps) {}

  private clearPreview() {
    this.streamedFields = {};
    this.streamedJson = "";
    this.currentPhase = null;
  }

  private createOneShotPackageId(): string {
    return `one-shot-${this.deps.idGenerator?.() ?? crypto.randomUUID()}`;
  }

  private hasVaultSwitched(runVaultId: string | null): boolean {
    if (!this.deps.getActiveVaultId) return false;
    return (this.deps.getActiveVaultId() ?? null) !== runVaultId;
  }

  private discardForVaultSwitch(controller: AbortController) {
    controller.abort();
    if (this.abortController === controller) {
      this.abortController = null;
    }
    this.draft = null;
    this.clearPreview();
    this.configure();
  }

  configure() {
    this.stage = "configure";
    this.errorMsg = null;
    this.lastRunContext = null;
    this.pendingRunContext = null;
    this.progressSteps = null;
    this.requestVaultId = null;
    this.oneShotPackageId = null;
    this.savedOutcome = null;
    this.leftoverEntityIds = [];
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
    this.lastRunContext = null;
    this.pendingRunContext = null;
  }

  /** Show a previously generated draft again, without re-publishing it. */
  restoreDraft(draft: GeneratedDraft, oneShotPackageId?: string | null) {
    this.cancel();
    this.draft = this.withRumourBatchId(draft);
    this.oneShotPackageId = draft.oneShot
      ? oneShotPackageId?.trim() || this.createOneShotPackageId()
      : null;
    this.requestVaultId = this.deps.getActiveVaultId?.() ?? null;
    this.lastRunContext = null;
    this.savedOutcome = null;
    this.errorMsg = null;
    this.stage = "review";
  }

  private receiveDraft(draft: GeneratedDraft) {
    // A final draft supersedes non-terminal errors (the engine falls back locally).
    this.draft = this.withRumourBatchId(draft);
    this.oneShotPackageId = draft.oneShot
      ? this.createOneShotPackageId()
      : null;
    this.lastRunContext = this.pendingRunContext;
    this.pendingRunContext = null;
    this.progressSteps = null;
    this.savedOutcome = null;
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
    runVaultId: string | null,
    controller: AbortController,
  ) {
    switch (event.type) {
      case "phase":
        this.clearPreview();
        this.currentPhase = event.label;
        if (event.steps) {
          this.progressSteps = event.steps;
        }
        break;
      case "delta":
        this.receiveDelta(event.text);
        break;
      case "field":
        this.receiveField(event.key, event.value);
        break;
      case "draft":
        if (this.hasVaultSwitched(runVaultId)) {
          this.discardForVaultSwitch(controller);
          return;
        }
        this.receiveDraft(event.draft);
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
    runVaultId: string | null,
    controller: AbortController,
  ) {
    for await (const event of this.deps.service.generateDraftStream(
      runRequest,
      signal,
    )) {
      if (signal.aborted) break;
      if (this.hasVaultSwitched(runVaultId)) {
        this.discardForVaultSwitch(controller);
        break;
      }
      this.receive(event, runVaultId, controller);
    }
  }

  private handleGenerateError(err: unknown, controller: AbortController) {
    if (controller.signal.aborted) return;
    if (isAbortError(err)) {
      if (this.abortController === controller) {
        this.clearPreview();
        this.configure();
      }
      return;
    }
    this.pendingRunContext = null;
    this.lastRunContext = null;
    this.progressSteps = null;
    this.requestVaultId = null;
    this.errorMsg = err instanceof Error ? err.message : String(err);
    this.stage = "error";
  }

  private async runGeneration(
    req: CampaignGenerateInput,
    sourceEntityId: string | null,
    getAIPolicy: () => { isEnabled: boolean; isAvailable: boolean },
    runVaultId: string | null,
    controller: AbortController,
  ) {
    const runRequest = await this.deps.requestBuilder.build(
      req,
      sourceEntityId,
      getAIPolicy,
    );
    if (controller.signal.aborted) return;
    if (this.hasVaultSwitched(runVaultId)) {
      this.discardForVaultSwitch(controller);
      return;
    }
    if (import.meta.env.DEV)
      console.debug("[Generator stream] modal generation started", {
        generatorId: req.generatorId,
        useAI: runRequest.useAI,
        usesInteraction: !!runRequest.interaction,
      });
    await this.consumeStream(
      runRequest,
      controller.signal,
      runVaultId,
      controller,
    );
    if (this.hasVaultSwitched(runVaultId)) {
      this.discardForVaultSwitch(controller);
    }
  }

  async generate(
    req: CampaignGenerateInput,
    sourceEntityId: string | null,
    getAIPolicy: () => { isEnabled: boolean; isAvailable: boolean },
    themeId?: string,
  ) {
    if (this.stage === "generating" || this.stage === "saving") return;
    const runVaultId = this.deps.getActiveVaultId?.() ?? null;
    this.stage = "generating";
    this.errorMsg = null;
    this.lastRunContext = null;
    this.progressSteps = null;
    this.requestVaultId = runVaultId;
    this.pendingRunContext = {
      generatorId: req.generatorId,
      themeId,
      options: { ...(req.options ?? {}) },
    };
    this.clearPreview();
    const controller = new AbortController();
    this.abortController = controller;
    try {
      await this.runGeneration(
        req,
        sourceEntityId,
        getAIPolicy,
        runVaultId,
        controller,
      );
    } catch (err) {
      this.handleGenerateError(err, controller);
    } finally {
      if (this.abortController === controller) this.abortController = null;
    }
  }
}

function isAbortError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: unknown }).name === "AbortError"
  );
}
