import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import {
  MAGIC_LIMITS,
  WORKED_EXAMPLE_MAGIC_EVALUATION,
  buildMagicEvaluationExportPayload,
  buildMagicEvaluationSaveDrafts,
  createEmptyMagicEvaluation,
  diagnoseMagicSystem,
  getMagicDimension,
  hasMagicEvaluationContent,
  movePriorityItem,
  parseMagicEvaluationDraft,
  renderMagicEvaluationMarkdown,
  slugifyMagicSystemFilename,
  type MagicDesignIntent,
  type MagicDiagnostics,
  type MagicDimensionAssessment,
  type MagicDimensionId,
  type MagicDimensionStatus,
  type MagicEvaluation,
  type MagicSystemAiCritique,
  type MagicSystemProfile,
} from "generator-engine/magic-evaluator";
import { clipboardService } from "#lib/services/ClipboardService.js";
import {
  countRelatedEntities,
  trackSaveHandoffFailed,
  trackSaveToCodex,
  type SaveHandoffFailedInput,
  type SaveToCodexInput,
} from "#lib/services/analytics/generator-save-tracking.js";
import {
  trackPublicGeneratorAction,
  type PublicGeneratorAction,
} from "#lib/services/analytics/zaraz-analytics.js";
import { createMagicEvaluatorAiService } from "#lib/services/seo/magic-evaluator-ai-service.js";
import {
  classifyStorageError,
  formatStagingStorageError,
  strictLocalStorage,
  writePendingStorage,
} from "#lib/services/seo/storage-errors.js";
import { onlineStatus } from "#lib/stores/online.svelte.js";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

export const MAGIC_EVALUATOR_DRAFT_KEY =
  "codex-magic-system-evaluator-draft-v1";
const PENDING_IMPORT_KEY = "__codex_pending_import";
const COPY_RESET_DELAY_MS = 2500;

export type MagicEvaluatorAiState = "idle" | "loading" | "done" | "error";

export interface MagicEvaluatorAiRunner {
  critique(
    evaluation: MagicEvaluation,
    signal?: AbortSignal,
  ): Promise<MagicSystemAiCritique>;
}

export interface MagicEvaluatorStoreDeps {
  storage?: StorageLike;
  copyContent?: (content: { markdown: string }) => Promise<boolean>;
  stagePendingImport?: (key: string, value: string) => void;
  trackSave?: (details: SaveToCodexInput) => void;
  trackFailure?: (details: SaveHandoffFailedInput) => void;
  trackAction?: (
    action: PublicGeneratorAction,
    properties?: Record<string, unknown>,
  ) => void;
  countRelatedEntities?: (content: string, references?: string[]) => number;
  navigate?: (href: string) => unknown;
  resolveRoot?: () => string;
  aiService?: MagicEvaluatorAiRunner;
  isOnline?: () => boolean;
  now?: () => Date;
}

function defaultIsOnline(): boolean {
  return (
    onlineStatus.current &&
    (typeof navigator === "undefined" || navigator.onLine)
  );
}

function defaultResolveRoot(): string {
  return resolve("");
}

function buildDefaultDeps(): Required<MagicEvaluatorStoreDeps> {
  return {
    storage: strictLocalStorage,
    copyContent: (content) => clipboardService.copyContent(content),
    stagePendingImport: writePendingStorage,
    trackSave: trackSaveToCodex,
    trackFailure: trackSaveHandoffFailed,
    trackAction: trackPublicGeneratorAction,
    countRelatedEntities,
    navigate: (href) => goto(href),
    resolveRoot: defaultResolveRoot,
    aiService: createMagicEvaluatorAiService(),
    isOnline: defaultIsOnline,
    now: () => new Date(),
  };
}

function resolveStoreDeps(
  overrides: MagicEvaluatorStoreDeps,
): Required<MagicEvaluatorStoreDeps> {
  const defaults = buildDefaultDeps();
  for (const [key, value] of Object.entries(overrides) as [
    keyof MagicEvaluatorStoreDeps,
    unknown,
  ][]) {
    if (value !== undefined) {
      (defaults as Record<string, unknown>)[key] = value;
    }
  }
  return defaults;
}

/**
 * Reactive controller for the Interactive Magic System Evaluator.
 * Runs 100% locally in memory and localStorage; optional AI second opinions
 * remain strictly opt-in behind explicit consent.
 */
export class MagicEvaluatorStore {
  evaluation = $state<MagicEvaluation>(createEmptyMagicEvaluation());
  storageWarning = $state<string | null>(null);
  statusMessage = $state<string | null>(null);
  undoSnapshot = $state<MagicEvaluation | null>(null);

  copyStatus = $state<"idle" | "copied" | "failed">("idle");
  copyFallbackText = $state<string | null>(null);

  isSaving = $state(false);
  saveError = $state<string | null>(null);

  aiConsentGranted = $state(false);
  aiState = $state<MagicEvaluatorAiState>("idle");
  aiCritique = $state<MagicSystemAiCritique | null>(null);
  aiError = $state<string | null>(null);

  readonly diagnostics: MagicDiagnostics = $derived(
    diagnoseMagicSystem(this.evaluation),
  );

  readonly markdownOutput: string = $derived(
    renderMagicEvaluationMarkdown(
      this.evaluation,
      this.diagnostics,
      this.aiCritique,
    ),
  );

  readonly hasContent: boolean = $derived(
    hasMagicEvaluationContent(this.evaluation),
  );

  private readonly deps: Required<MagicEvaluatorStoreDeps>;
  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;
  private aiAbortController: AbortController | null = null;
  private aiRequestToken = 0;

  constructor(deps: MagicEvaluatorStoreDeps = {}) {
    this.deps = resolveStoreDeps(deps);
  }

  get online(): boolean {
    return this.deps.isOnline();
  }

  /** Loads and Zod-validates any saved local draft without throwing on errors. */
  loadDraft(): void {
    let raw: string | null;
    try {
      raw = this.deps.storage.getItem(MAGIC_EVALUATOR_DRAFT_KEY);
    } catch (error) {
      const kind = classifyStorageError(error);
      this.storageWarning =
        kind === "storage_blocked"
          ? "Browser storage is blocked here, so edits stay in memory until you export or save to Vault."
          : "Saved draft storage could not be reached, so edits stay in memory for this session.";
      return;
    }

    if (!raw) return;

    try {
      const decoded = JSON.parse(raw) as unknown;
      const parsed = parseMagicEvaluationDraft(decoded);
      if (!parsed) {
        this.storageWarning =
          "A previous saved draft was unreadable and has been replaced with a blank evaluation.";
        this.evaluation = createEmptyMagicEvaluation();
        return;
      }
      this.evaluation = parsed;
      this.storageWarning = null;
    } catch {
      this.storageWarning =
        "A previous saved draft was unreadable and has been replaced with a blank evaluation.";
      this.evaluation = createEmptyMagicEvaluation();
    }
  }

  private persistDraft(): void {
    try {
      const snapshot = $state.snapshot(this.evaluation) as MagicEvaluation;
      this.deps.storage.setItem(
        MAGIC_EVALUATOR_DRAFT_KEY,
        JSON.stringify(snapshot),
      );
      this.storageWarning = null;
    } catch (error) {
      const kind = classifyStorageError(error);
      this.storageWarning =
        kind === "quota_exceeded"
          ? "Browser storage is full, so newer edits are kept in memory. Download Markdown or JSON to keep a copy."
          : "Browser storage is unavailable, so edits stay in memory until you export or save to Vault.";
    }
  }

  updateProfile(patch: Partial<MagicSystemProfile>): void {
    this.evaluation = {
      ...this.evaluation,
      profile: { ...this.evaluation.profile, ...patch },
    };
    this.undoSnapshot = null;
    this.persistDraft();
  }

  setIntent(intent: MagicDesignIntent): void {
    this.updateProfile({ intent });
  }

  updateDimension(
    dimensionId: MagicDimensionId,
    patch: Partial<MagicDimensionAssessment>,
  ): void {
    const current = this.evaluation.dimensions[dimensionId];
    this.evaluation = {
      ...this.evaluation,
      dimensions: {
        ...this.evaluation.dimensions,
        [dimensionId]: { ...current, ...patch },
      },
    };
    this.undoSnapshot = null;
    this.persistDraft();
  }

  setDimensionStatus(
    dimensionId: MagicDimensionId,
    status: MagicDimensionStatus,
  ): void {
    const pinnedPriorities =
      status === "needs-revision"
        ? this.evaluation.pinnedPriorities.filter((id) => id !== dimensionId)
        : this.evaluation.pinnedPriorities;
    this.evaluation = {
      ...this.evaluation,
      dimensions: {
        ...this.evaluation.dimensions,
        [dimensionId]: {
          ...this.evaluation.dimensions[dimensionId],
          status,
        },
      },
      pinnedPriorities,
    };
    this.undoSnapshot = null;
    this.persistDraft();
  }

  togglePriorityPin(dimensionId: MagicDimensionId): void {
    if (this.evaluation.dimensions[dimensionId].status === "needs-revision") {
      return;
    }
    const isPinned = this.evaluation.pinnedPriorities.includes(dimensionId);
    const pinnedPriorities = isPinned
      ? this.evaluation.pinnedPriorities.filter((id) => id !== dimensionId)
      : [...this.evaluation.pinnedPriorities, dimensionId];
    this.evaluation = {
      ...this.evaluation,
      pinnedPriorities,
    };
    this.undoSnapshot = null;
    this.persistDraft();
  }

  movePriority(dimensionId: MagicDimensionId, direction: "up" | "down"): void {
    const visibleIds = this.diagnostics.revisionPriorities.map(
      (item) => item.dimensionId,
    );
    const nextOrder = movePriorityItem(
      this.evaluation.priorityOrder,
      dimensionId,
      direction,
      visibleIds,
    );
    this.evaluation = {
      ...this.evaluation,
      priorityOrder: nextOrder,
    };
    this.undoSnapshot = null;
    this.persistDraft();
  }

  /**
   * Edits clear the snapshot, so a pending one means nothing has been authored
   * since: keep it, or a repeated load/reset would discard the author's draft.
   */
  private captureUndoSnapshot(): void {
    if (this.undoSnapshot || !this.hasContent) return;
    this.undoSnapshot = structuredClone(
      $state.snapshot(this.evaluation) as MagicEvaluation,
    );
  }

  loadWorkedExample(): void {
    this.captureUndoSnapshot();
    this.evaluation = structuredClone(WORKED_EXAMPLE_MAGIC_EVALUATION);
    this.clearAiState();
    this.copyFallbackText = null;
    this.saveError = null;
    this.statusMessage = 'Loaded the "Copper-Thorn Grafting" worked example.';
    this.persistDraft();
  }

  resetEvaluation(): void {
    this.captureUndoSnapshot();
    this.evaluation = createEmptyMagicEvaluation();
    this.clearAiState();
    this.copyFallbackText = null;
    this.saveError = null;
    this.statusMessage = "Evaluation reset to blank.";
    try {
      this.deps.storage.removeItem(MAGIC_EVALUATOR_DRAFT_KEY);
      this.storageWarning = null;
    } catch {
      this.persistDraft();
    }
  }

  undoLastResetOrLoad(): void {
    if (!this.undoSnapshot) return;
    this.evaluation = structuredClone(
      $state.snapshot(this.undoSnapshot) as MagicEvaluation,
    );
    this.undoSnapshot = null;
    this.clearAiState();
    this.statusMessage = "Restored your previous evaluation draft.";
    this.persistDraft();
  }

  dismissStatusMessage(): void {
    this.statusMessage = null;
    this.undoSnapshot = null;
  }

  private clearCopyTimer(): void {
    if (this.copyResetTimer !== null) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }
  }

  async copyAsMarkdown(): Promise<boolean> {
    const markdown = this.markdownOutput;
    this.clearCopyTimer();

    let copied: boolean;
    try {
      copied = await this.deps.copyContent({ markdown });
    } catch {
      copied = false;
    }

    if (copied) {
      this.copyStatus = "copied";
      this.copyFallbackText = null;
      this.statusMessage = "Copied evaluation as Markdown.";
      this.deps.trackAction("copy", {
        generator_type: "magic-system-evaluator",
      });
      this.copyResetTimer = setTimeout(() => {
        this.copyStatus = "idle";
        this.copyResetTimer = null;
      }, COPY_RESET_DELAY_MS);
      return true;
    }

    this.copyStatus = "failed";
    this.copyFallbackText = markdown;
    this.statusMessage =
      "Clipboard access failed. Select and copy the Markdown text manually below.";
    return false;
  }

  closeCopyFallback(): void {
    this.copyFallbackText = null;
    if (this.copyStatus === "failed") {
      this.copyStatus = "idle";
    }
  }

  exportFilename(extension: "md" | "json"): string {
    return `${slugifyMagicSystemFilename(this.evaluation.profile.name)}.${extension}`;
  }

  buildJsonExportString(): string {
    const snapshot = $state.snapshot(this.evaluation) as MagicEvaluation;
    const payload = buildMagicEvaluationExportPayload(
      snapshot,
      diagnoseMagicSystem(snapshot),
      this.deps.now().toISOString(),
    );
    return JSON.stringify(payload, null, 2);
  }

  async saveToVault(): Promise<boolean> {
    if (this.isSaving) return false;
    this.isSaving = true;
    this.saveError = null;

    const snapshot = $state.snapshot(this.evaluation) as MagicEvaluation;
    const diagnostics = diagnoseMagicSystem(snapshot);
    const aiSnapshot = this.aiCritique
      ? ($state.snapshot(this.aiCritique) as MagicSystemAiCritique)
      : null;
    const drafts = buildMagicEvaluationSaveDrafts(
      snapshot,
      diagnostics,
      aiSnapshot,
    );

    const failureContext: SaveHandoffFailedInput = {
      generatorType: "magic-system-evaluator",
      isHubBatch: true,
      itemCount: drafts.length,
    };

    try {
      this.deps.stagePendingImport(PENDING_IMPORT_KEY, JSON.stringify(drafts));
    } catch (error) {
      try {
        this.deps.trackFailure(failureContext);
      } catch {
        // Never mask storage errors behind analytics failures.
      }
      this.isSaving = false;
      this.saveError = formatStagingStorageError(classifyStorageError(error), {
        isHubBatch: true,
      });
      return false;
    }

    const relatedEntityCount = drafts.reduce(
      (sum, draft) =>
        sum + this.deps.countRelatedEntities(draft.content, draft.references),
      0,
    );

    this.deps.trackAction("save_to_codex", {
      generator_type: "magic-system-evaluator",
      placement: "draft_actions",
      variant: "inline_save",
      is_hub_batch: true,
      item_count: drafts.length,
    });
    this.deps.trackSave({
      generatorType: "magic-system-evaluator",
      isHubBatch: true,
      itemCount: drafts.length,
      relatedEntityCount,
    });

    const redirectQuery =
      "?utm_source=tools-magic-system-evaluator&utm_medium=save-to-vault&utm_campaign=seo-funnel";

    try {
      await Promise.resolve(
        this.deps.navigate(this.deps.resolveRoot() + redirectQuery),
      );
      return true;
    } catch {
      this.saveError =
        "Your evaluation is staged, but navigation to Codex Cryptica did not start. Try again or download Markdown.";
      return false;
    } finally {
      this.isSaving = false;
    }
  }

  setAiConsent(granted: boolean): void {
    this.aiConsentGranted = granted;
    if (!granted) {
      this.cancelAiRequest();
    }
  }

  private clearAiState(): void {
    this.cancelAiRequest();
    this.aiCritique = null;
    this.aiError = null;
    this.aiState = "idle";
  }

  cancelAiRequest(): void {
    this.aiRequestToken += 1;
    this.aiAbortController?.abort();
    this.aiAbortController = null;
    if (this.aiState === "loading") {
      this.aiState = this.aiCritique ? "done" : "idle";
    }
  }

  private checkAiRequestPreconditions(): string | null {
    if (!this.aiConsentGranted) {
      return "Confirm the privacy notice above before sending your draft for an optional AI second opinion.";
    }
    if (!this.deps.isOnline()) {
      return "You appear to be offline. All local diagnostics, exports, and Save to Vault continue to work offline — reconnect if you want an AI second opinion.";
    }
    return null;
  }

  private isCurrentRequest(
    token: number,
    controller: AbortController,
  ): boolean {
    return token === this.aiRequestToken && !controller.signal.aborted;
  }

  async requestAiCritique(): Promise<boolean> {
    if (this.aiState === "loading") return false;
    const preconditionError = this.checkAiRequestPreconditions();
    if (preconditionError) {
      this.aiState = "error";
      this.aiError = preconditionError;
      return false;
    }

    this.aiAbortController?.abort();
    const controller = new AbortController();
    this.aiAbortController = controller;
    const token = ++this.aiRequestToken;

    this.aiState = "loading";
    this.aiError = null;

    try {
      const snapshot = $state.snapshot(this.evaluation) as MagicEvaluation;
      const result = await this.deps.aiService.critique(
        snapshot,
        controller.signal,
      );
      if (!this.isCurrentRequest(token, controller)) return false;
      this.aiCritique = result;
      this.aiState = "done";
      return true;
    } catch (error) {
      if (!this.isCurrentRequest(token, controller)) return false;
      this.aiState = "error";
      this.aiError =
        error instanceof Error
          ? error.message
          : "The optional AI check was unavailable. Your local evaluation is untouched.";
      return false;
    } finally {
      if (this.aiAbortController === controller) {
        this.aiAbortController = null;
      }
    }
  }

  adoptAiQuestion(dimensionId: MagicDimensionId, question: string): void {
    const trimmed = question.trim();
    if (!trimmed) return;
    const existing =
      this.evaluation.dimensions[dimensionId].openQuestions.trim();
    if (existing.toLowerCase().includes(trimmed.toLowerCase())) {
      this.statusMessage = `That question is already listed under ${getMagicDimension(dimensionId).title}.`;
      return;
    }
    const next = existing ? `${existing}\n- ${trimmed}` : `- ${trimmed}`;
    if (next.length > MAGIC_LIMITS.dimensionField) {
      this.statusMessage = `${getMagicDimension(dimensionId).title} open questions is at its ${MAGIC_LIMITS.dimensionField.toLocaleString("en-GB")}-character limit. Trim existing notes before adding this suggestion.`;
      return;
    }
    this.updateDimension(dimensionId, { openQuestions: next });
    this.statusMessage = "Added AI suggestion to open questions.";
  }

  dismissAiCritique(): void {
    this.clearAiState();
  }

  destroy(): void {
    this.clearCopyTimer();
    this.cancelAiRequest();
  }
}
