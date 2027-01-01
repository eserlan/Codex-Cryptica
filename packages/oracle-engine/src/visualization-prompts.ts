import {
  isPrivateConnection,
  ART_DIRECTION_VERSION,
  composeImagePrompt,
  isEntityVisible,
  resolveArtDirectionBrief,
  stripGmOnlySections,
  type AspectRatio,
  type ComposedPromptMetadata,
  type ComposeImagePromptInput,
  type Entity,
  type ImagePromptAuthorResult,
  type ImagePromptEnrichmentMode,
  type ImagePromptFallbackReason,
  type StyleReferenceMode,
  type ThemeResolutionSource,
} from "schema";
import type { ChatMessage, OracleExecutionContext } from "./types";
import {
  extractArtDirectionFromText,
  resolveArtDirection,
  type VisualEntityLike,
} from "./visualization-art-direction";

export interface PreparedVisualizationPrompt {
  /** The composed positive prompt, before provider formatting. */
  prompt: string;
  /** Provider-neutral negative terms. */
  negativeTerms: string[];
  /** Art Direction v2 inputs, stored alongside the generated image. */
  metadata: ComposedPromptMetadata;
}

/**
 * A prompt a user has seen and possibly edited, carrying the parts of the
 * composition that are not recoverable from its text.
 */
export interface ReviewedVisualizationPrompt {
  prompt: string;
  negativeTerms?: string[];
  aspectRatio?: AspectRatio;
  enrichmentMode?: ImagePromptEnrichmentMode;
  fallbackReason?: ImagePromptFallbackReason;
  themeResolutionSource?: ThemeResolutionSource;
  visualAnchors?: string[];
}

export type VisualizationPromptInput =
  | string
  | PreparedVisualizationPrompt
  | ReviewedVisualizationPrompt;

/** Advanced overrides an entry point may pass through to the composer. */
export interface VisualizationPromptOptions {
  ignoreSavedArtDirection?: boolean;
  cameraVariant?: string;
  styleReferenceMode?: StyleReferenceMode;
  /** Overrides the stature the entity's labels imply. */
  stature?: string;
  /** Explicit opt-in for GM-only lore in authorised non-guest flows. */
  includeGmLore?: boolean;
}

/**
 * Builds the seed sent to the subject distiller. This is a request for a
 * description, not a prompt — the distiller answers with physical facts and
 * the composer supplies everything else.
 */
function buildEntitySubjectSeed(
  entity: VisualEntityLike,
  labels?: string[],
): string {
  const descriptors = [
    entity.type ? `a ${entity.type}` : "",
    `named "${entity.title}"`,
  ]
    .filter(Boolean)
    .join(" ");

  return appendVisualLabels(
    `Describe what ${descriptors} physically looks like, for an illustration.`,
    labels,
  );
}

function appendVisualLabels(basePrompt: string, labels?: string[]): string {
  const cleanLabels = (labels || []).filter(Boolean);
  if (cleanLabels.length === 0) return basePrompt;

  return `${basePrompt}

HIGH-PRIORITY VISUAL LABELS:
${cleanLabels.map((label) => `- ${label}`).join("\n")}

Treat these labels as strong direction for the subject's appearance, attire, and condition.`;
}

function extractMessageSubject(content: string) {
  const firstLine = content
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);
  return (firstLine || content).slice(0, 180);
}

function extractDrawCommandSubject(content: string): {
  subject: string;
  categoryId?: string;
} {
  const firstLine = extractMessageSubject(content);
  const match = firstLine.match(/^\/(?:draw|image)\s+(.+)$/i);
  if (!match) return { subject: firstLine };

  const rawSubject = match[1].trim();
  const categoryMatch = rawSubject.match(
    /^(character|npc|creature|location|place|item|object|faction|event|note|concept|world|cover)\s+(.+)$/i,
  );
  if (!categoryMatch) return { subject: rawSubject };

  return {
    categoryId: categoryMatch[1].toLowerCase(),
    subject: categoryMatch[2].trim(),
  };
}

function composeVisualizationPrompt(
  input: ComposeImagePromptInput,
): PreparedVisualizationPrompt {
  const composed = composeImagePrompt(input);
  return {
    prompt: composed.prompt,
    negativeTerms: composed.negativeTerms,
    metadata: composed.metadata,
  };
}

function sanitizeEntityForArtDirection(
  entity: VisualEntityLike,
  isGuest: boolean,
  includeGmLore: boolean,
  defaultVisibility: "visible" | "hidden" = "hidden",
): VisualEntityLike {
  if (
    isGuest &&
    !isEntityVisible(entity as Entity, {
      sharedMode: true,
      defaultVisibility,
    })
  ) {
    return { id: entity.id, title: entity.title, type: entity.type };
  }

  const connections = (entity.connections || []).filter(
    (conn: { target: string; hidden?: boolean; gmOnly?: boolean }) =>
      !isPrivateConnection(conn),
  );
  const content =
    isGuest || !includeGmLore
      ? stripGmOnlySections(entity.content || "")
      : entity.content;

  return {
    ...entity,
    content,
    connections,
    ...(isGuest ? { artDirection: undefined } : {}),
    ...(isGuest || !includeGmLore ? { lore: undefined } : {}),
  };
}

function sanitizeEntitiesForArtDirection(
  entities: Record<string, VisualEntityLike> | undefined,
  isGuest: boolean,
  includeGmLore: boolean,
  defaultVisibility: "visible" | "hidden" = "hidden",
): Record<string, VisualEntityLike> | undefined {
  if (!entities) return undefined;
  if (!isGuest && includeGmLore) return entities;
  const safe: Record<string, VisualEntityLike> = {};
  for (const [id, candidate] of Object.entries(entities)) {
    if (!candidate) continue;
    safe[id] = sanitizeEntityForArtDirection(
      candidate,
      isGuest,
      includeGmLore,
      defaultVisibility,
    );
  }
  return safe;
}

function resolveGuardedArtDirection(
  entity: VisualEntityLike,
  context: OracleExecutionContext,
  options: VisualizationPromptOptions,
): { text?: string; inherited: boolean } {
  if (options.ignoreSavedArtDirection) return { inherited: false };
  const isGuest = Boolean(context.vault?.isGuest || context.isGuestMode);
  const includeGmLore = !isGuest && Boolean(options.includeGmLore);
  const defaultVisibility =
    context.vault?.defaultVisibility === "visible" ? "visible" : "hidden";

  const safeEntity = sanitizeEntityForArtDirection(
    entity,
    isGuest,
    includeGmLore,
    defaultVisibility,
  );
  const safeEntities = sanitizeEntitiesForArtDirection(
    context.vault?.entities,
    isGuest,
    includeGmLore,
    defaultVisibility,
  );
  return resolveArtDirection(safeEntity, safeEntities);
}

function composeEntityVisualizationPrompt(
  entity: VisualEntityLike,
  distilled: { subject: string; stature?: string },
  context: OracleExecutionContext,
  options: VisualizationPromptOptions,
): PreparedVisualizationPrompt {
  const artDirection = resolveGuardedArtDirection(entity, context, options);

  // Stage 2: deterministic composition around that subject.
  return composeVisualizationPrompt({
    subject: distilled.subject,
    category: entity.categoryId || entity.type,
    theme: context?.uiStore?.activeThemeId,
    // Labels already steer the distiller; a label like "deity" now also
    // steers the layers the subject text cannot reach. The model's reading of
    // the canon fills in only where neither says anything.
    stature: options.stature,
    statureLabels: entity.labels,
    // The stature recorded on the last image wins over a fresh reading: a
    // model that classifies an entity divine today and mythic next week
    // produces a gallery that does not match itself, which is worse than
    // being wrong once. A label or an explicit choice still overrides it.
    inferredStature: entity.imageArtDirection?.statureId || distilled.stature,
    cameraVariant: options.cameraVariant,
    styleReferenceMode: options.styleReferenceMode,
    styleOverride: artDirection.text,
    styleOverrideSource: artDirection.inherited ? "inherited" : undefined,
    subjectOptions: {
      names: [entity.title],
      descriptor: entity.type ? `a ${entity.type}` : undefined,
    },
  });
}

function buildPreparedPromptFromAuthored(
  authored: ImagePromptAuthorResult,
  brief: ReturnType<typeof resolveArtDirectionBrief>,
  removedNames: string[],
): PreparedVisualizationPrompt {
  return {
    prompt: authored.prompt,
    negativeTerms: authored.negativeTerms,
    metadata: {
      artDirectionVersion: ART_DIRECTION_VERSION,
      categoryId: brief.categoryId,
      themeId: brief.themeId,
      statureId: authored.statureId ?? brief.statureId,
      statureSource: authored.statureSource ?? brief.statureSource,
      cameraPresetId: brief.camera?.id,
      cameraVariant: brief.cameraVariant,
      styleReferenceMode: brief.styleReferenceMode,
      styleOverridden: brief.styleOverridden,
      styleOverrideMode: brief.styleOverrideMode,
      styleOverrideSource: brief.styleOverrideSource,
      figureInFrame: brief.figureInFrame,
      aspectRatio: brief.camera?.aspectRatio,
      removedNames,
      truncated: false,
      enrichmentMode: authored.enrichmentMode,
      fallbackReason: authored.fallbackReason,
      themeResolutionSource: authored.themeResolutionSource,
      visualAnchors: authored.visualAnchors,
    },
  };
}

export async function prepareEntityVisualizationPrompt(
  entityId: string,
  context: OracleExecutionContext,
  options: VisualizationPromptOptions = {},
): Promise<PreparedVisualizationPrompt> {
  const apiKey = context.effectiveApiKey || "";
  const isGuest = Boolean(context.vault?.isGuest || context.isGuestMode);
  const includeGmLore = !isGuest && Boolean(options.includeGmLore);

  if (
    typeof context.contextRetrieval?.buildEntityImageContext === "function" &&
    typeof context.imageGeneration?.authorImagePrompt === "function"
  ) {
    const entityContext =
      await context.contextRetrieval.buildEntityImageContext(
        entityId,
        context.vault,
        { includeGmLore },
      );
    const entity: VisualEntityLike = context.vault.entities[entityId] || {
      id: entityId,
      title: entityContext.title,
      type: entityContext.entityType,
      labels: entityContext.labels,
    };
    const artDirection = resolveGuardedArtDirection(entity, context, options);
    const brief = resolveArtDirectionBrief({
      category:
        entityContext.categoryId ||
        entity.categoryId ||
        entity.type ||
        entityContext.entityType,
      theme: context?.uiStore?.activeThemeId,
      stature: options.stature,
      statureLabels: entityContext.labels.length
        ? entityContext.labels
        : entity.labels,
      inferredStature: entity.imageArtDirection?.statureId,
      cameraVariant: options.cameraVariant,
      styleReferenceMode: options.styleReferenceMode,
      styleOverride: artDirection.text,
      styleOverrideSource: artDirection.inherited ? "inherited" : undefined,
      hasContextSignals: entityContext.hasUsableContext,
    });
    const authored = await context.imageGeneration.authorImagePrompt({
      apiKey,
      modelName: context.modelName,
      brief,
      entityContext,
      demoMode: context.isDemoMode,
      abortSignal: context.abortSignal,
    });
    return buildPreparedPromptFromAuthored(
      authored,
      brief,
      entityContext.forbiddenNames,
    );
  }

  const entity = context.vault.entities[entityId];
  const { content: aiContext } = await context.contextRetrieval.retrieveContext(
    entity.title,
    new Set(),
    context.vault,
    entityId,
    true,
  );

  // Stage 1: the model resolves vault canon into physical description, and
  // reads the standing that canon implies. It is the only stage that sees the
  // lore, so it is the only one that can tell a god from a well-armed
  // soldier.
  const distilled = await context.imageGeneration.distillVisualSubject(
    apiKey,
    buildEntitySubjectSeed(entity, entity.labels),
    aiContext,
    context.modelName,
    context.isDemoMode,
  );

  return composeEntityVisualizationPrompt(entity, distilled, context, options);
}

export async function prepareUnlinkedVisualizationPrompt(
  message: ChatMessage,
  context: OracleExecutionContext,
  options: VisualizationPromptOptions = {},
): Promise<PreparedVisualizationPrompt> {
  const apiKey = context.effectiveApiKey || "";
  const command = extractDrawCommandSubject(message.content);

  const { content: aiContext } = await context.contextRetrieval.retrieveContext(
    message.content.slice(0, 100),
    new Set(),
    context.vault,
    message.entityId,
    true,
  );

  if (typeof context.imageGeneration?.authorImagePrompt === "function") {
    const styleOverride = extractArtDirectionFromText(message.content);
    const brief = resolveArtDirectionBrief({
      category: command.categoryId,
      theme: context.uiStore?.activeThemeId,
      stature: options.stature,
      cameraVariant: options.cameraVariant,
      styleReferenceMode: options.styleReferenceMode,
      styleOverride,
      hasContextSignals: Boolean(
        (aiContext && aiContext.trim()) || command.subject.trim(),
      ),
    });
    const authored = await context.imageGeneration.authorImagePrompt({
      apiKey,
      modelName: context.modelName,
      brief,
      subjectSeed: command.subject,
      retrievedContext: aiContext,
      demoMode: context.isDemoMode,
      abortSignal: context.abortSignal,
    });
    return buildPreparedPromptFromAuthored(authored, brief, []);
  }

  const distilled = await context.imageGeneration.distillVisualSubject(
    apiKey,
    command.subject,
    aiContext,
    context.modelName,
    context.isDemoMode,
  );

  return composeVisualizationPrompt({
    subject: distilled.subject,
    category: command.categoryId,
    theme: context.uiStore?.activeThemeId,
    // A free-text draw command has no entity and therefore no labels; the
    // model's reading of the retrieved canon is the only implicit signal.
    stature: options.stature,
    inferredStature: distilled.stature,
    cameraVariant: options.cameraVariant,
    styleReferenceMode: options.styleReferenceMode,
    styleOverride: extractArtDirectionFromText(message.content),
  });
}
