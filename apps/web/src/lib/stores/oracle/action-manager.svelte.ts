import { appEventBus } from "@codex/events";
import {
  ORACLE_EVENTS,
  type PreparedVisualizationPrompt,
} from "@codex/oracle-engine";
import type {
  IOracleStore,
  PromptRegenerationOptions,
  RegeneratedPrompt,
  ReviewedPromptOptions,
} from "./types";
import {
  modalUIStore,
  type ImagePromptReviewMeta,
} from "#lib/stores/ui/modal-ui.svelte.js";
import { systemClock } from "#lib/utils/runtime-deps.js";
import { ASPECT_RATIO_DIMENSIONS, type AspectRatio } from "schema";

const REVIEW_META_KEYS = [
  "enrichmentMode",
  "fallbackReason",
  "themeResolutionSource",
  "visualAnchors",
] as const;

const REGENERATED_META_KEYS = [
  "aspectRatio",
  "statureId",
  "statureSource",
  ...REVIEW_META_KEYS,
] as const;

function pickDefined<T extends Record<string, unknown>>(
  source: Partial<T> | undefined,
  keys: readonly (keyof T)[],
): Partial<T> {
  const picked: Partial<T> = {};
  if (!source) return picked;
  for (const key of keys) {
    if (source[key] !== undefined) {
      picked[key] = source[key];
    }
  }
  return picked;
}

function buildReviewMeta(
  metadata: Partial<PreparedVisualizationPrompt["metadata"]> | undefined,
  isSavedPrompt = false,
): ImagePromptReviewMeta | undefined {
  const meta: ImagePromptReviewMeta = {
    ...(isSavedPrompt ? { isSavedPrompt: true } : {}),
    ...pickDefined(
      metadata as Partial<ImagePromptReviewMeta>,
      REVIEW_META_KEYS,
    ),
  };
  return Object.keys(meta).length > 0 ? meta : undefined;
}

function toRegeneratedPrompt(
  result: PreparedVisualizationPrompt,
): RegeneratedPrompt {
  return {
    prompt: result.prompt,
    negativeTerms: result.negativeTerms,
    ...pickDefined(
      result.metadata as Partial<RegeneratedPrompt>,
      REGENERATED_META_KEYS,
    ),
  };
}

export class OracleActionManager {
  constructor(private store: IOracleStore) {}

  get undoStack() {
    return this.store.undoRedo?.undoStack ?? [];
  }

  get redoStack() {
    return this.store.undoRedo?.redoStack ?? [];
  }

  async undo() {
    await this.store.undoRedo.undo((action: any) => {
      if (action?.messageId) {
        appEventBus.emit({
          type: ORACLE_EVENTS.UNDO_PERFORMED,
          domain: "oracle",
          payload: { messageId: action.messageId },
          metadata: { timestamp: systemClock.now(), sync: true },
        });
      }
    });
  }

  async redo() {
    await this.store.undoRedo.redo();
  }

  async drawEntity(entityId: string) {
    if (this.store.ui.visualizingEntityId === entityId) return;

    this.store.ui.visualizingEntityId = entityId;
    try {
      const entity = this.store.vault.entities[entityId];
      if (!entity) return;

      // Opening the review reuses the last composed prompt as-is when one is
      // saved, instead of re-running the (AI-call-backed) subject distiller +
      // composer on every click. "Revise Prompt" in the modal
      // (regenerateEntityPrompt below) is the explicit way to force a fresh
      // recompute when the entity's lore/category/camera has actually changed.
      const saved = entity.imageArtDirection;
      if (saved?.prompt) {
        const negativeTerms = saved.negativePrompt
          ? saved.negativePrompt
              .split(/[\n,]+/)
              .map((s: string) => s.trim())
              .filter(Boolean)
          : [];

        const validAspectRatio: AspectRatio | undefined =
          saved.aspectRatio && saved.aspectRatio in ASPECT_RATIO_DIMENSIONS
            ? (saved.aspectRatio as AspectRatio)
            : undefined;

        modalUIStore.openImagePromptReview(
          { kind: "entity", id: entityId, title: entity.title },
          saved.prompt,
          negativeTerms,
          validAspectRatio,
          buildReviewMeta(saved, true),
        );
        return;
      }

      const result = await this.store.executor.prepareEntityPrompt(
        entityId,
        this.store.getExecutionContext(),
      );
      if (result) {
        modalUIStore.openImagePromptReview(
          { kind: "entity", id: entityId, title: entity.title },
          result.prompt,
          result.negativeTerms,
          result.metadata?.aspectRatio,
          buildReviewMeta(result.metadata),
        );
      } else {
        throw new Error("Couldn't write an image prompt for this entry.");
      }
    } catch (err) {
      this.notifyImageGenerationFailure(err);
    } finally {
      if (this.store.ui.visualizingEntityId === entityId) {
        this.store.ui.visualizingEntityId = null;
      }
    }
  }

  async drawMessage(messageId: string) {
    if (this.store.ui.visualizingMessageId === messageId) return;

    this.store.ui.visualizingMessageId = messageId;
    try {
      const message = this.store.chatHistoryService.messages.find(
        (m: any) => m.id === messageId,
      );
      const linkedEntity = message?.entityId
        ? this.store.vault.entities[message.entityId]
        : null;
      // See drawEntity: saved art direction is composed, never sent raw.
      const result = await this.store.executor.prepareMessagePrompt(
        messageId,
        this.store.getExecutionContext(),
      );
      if (result && message) {
        modalUIStore.openImagePromptReview(
          {
            kind: "message",
            id: messageId,
            title: linkedEntity?.title || "Oracle image",
            entityId: message.entityId,
          },
          result.prompt,
          result.negativeTerms,
          result.metadata?.aspectRatio,
          buildReviewMeta(result.metadata),
        );
      }
    } catch (err) {
      this.notifyImageGenerationFailure(err);
    } finally {
      if (this.store.ui.visualizingMessageId === messageId) {
        this.store.ui.visualizingMessageId = null;
      }
    }
  }

  async generateEntityFromPrompt(
    entityId: string,
    prompt: string,
    options: ReviewedPromptOptions = {},
  ) {
    if (this.store.ui.visualizingEntityId === entityId) return;

    this.store.ui.visualizingEntityId = entityId;
    try {
      // The composed prompt is not written back to `artDirection`: that field
      // is user-authored style direction and now overrides the theme layer, so
      // storing a full prompt there would duplicate the category and camera
      // layers on the next generation. Provenance is kept in
      // `imageArtDirection` when the image is saved.
      await this.store.executor.generateEntityFromPrompt(
        entityId,
        { prompt, ...options },
        this.store.getExecutionContext(),
      );
    } catch (err) {
      this.notifyImageGenerationFailure(err);
    } finally {
      if (this.store.ui.visualizingEntityId === entityId) {
        this.store.ui.visualizingEntityId = null;
      }
    }
  }

  async generateMessageFromPrompt(
    messageId: string,
    prompt: string,
    options: ReviewedPromptOptions = {},
  ) {
    if (this.store.ui.visualizingMessageId === messageId) return;

    this.store.ui.visualizingMessageId = messageId;
    try {
      // See generateEntityFromPrompt: composed prompts are not written back
      // to `artDirection`.
      await this.store.executor.generateMessageFromPrompt(
        messageId,
        { prompt, ...options },
        this.store.getExecutionContext(),
      );
    } catch (err) {
      this.notifyImageGenerationFailure(err);
    } finally {
      if (this.store.ui.visualizingMessageId === messageId) {
        this.store.ui.visualizingMessageId = null;
      }
    }
  }

  async regenerateEntityPrompt(
    entityId: string,
    options: PromptRegenerationOptions = {},
  ): Promise<RegeneratedPrompt | null> {
    const result = await this.store.executor.prepareEntityPrompt(
      entityId,
      this.store.getExecutionContext(),
      { ignoreSavedArtDirection: true, ...options },
    );
    return result ? toRegeneratedPrompt(result) : null;
  }

  async regenerateMessagePrompt(
    messageId: string,
    options: PromptRegenerationOptions = {},
  ): Promise<RegeneratedPrompt | null> {
    const result = await this.store.executor.prepareMessagePrompt(
      messageId,
      this.store.getExecutionContext(),
      options,
    );
    return result ? toRegeneratedPrompt(result) : null;
  }

  pushUndoAction(
    description: string,
    undo: () => Promise<void>,
    messageId?: string,
    redo?: () => Promise<void>,
  ) {
    this.store.undoRedo.pushUndoAction(description, undo, messageId, redo);
  }

  private notifyImageGenerationFailure(err: unknown) {
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Image generation failed. Please try again.";
    this.store.notificationStore.notify(
      message.startsWith("❌") ? message : `❌ ${message}`,
      "error",
    );
  }
}
