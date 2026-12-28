/**
 * Art Direction v2 — the prompt composer.
 *
 * One deterministic function assembles every image prompt. Layer order is
 * fixed and intentional:
 *
 *   subject → category → theme → camera/optics → style reference
 *
 * Identical inputs always produce identical output. Nothing here is provider
 * specific; provider adapters format the result.
 */

import {
  MAX_ACTIVE_STYLE_REFERENCES,
  resolveArtDirectionBrief,
  type ImagePromptEnrichmentMode,
  type ImagePromptFallbackReason,
  type StyleReferenceMode,
  type ThemeResolutionSource,
} from "./art-direction-brief";
import type {
  AspectRatio,
  OpticsOverrides,
  OpticsWarning,
} from "./art-direction-optics";
import type { StatureId, StatureSource } from "./art-direction-stature";
import {
  prepareSubject,
  type SubjectPreparationOptions,
} from "./art-direction-subject";

export { MAX_ACTIVE_STYLE_REFERENCES, type StyleReferenceMode };

export const ART_DIRECTION_VERSION = 2 as const;

export interface ComposeImagePromptInput {
  /** Descriptive subject text. Proper names are stripped before use. */
  subject: string;
  /** Entity type, category id, or command hint. */
  category?: string;
  /** Active vault theme id. Aliases and light/dark suffixes are tolerated. */
  theme?: string;
  /**
   * Standing of the subject: mundane, renowned, mythic, or divine. Ids and
   * aliases ("deity", "legendary") are both accepted.
   */
  stature?: string;
  /**
   * Entity labels, read for stature when none is passed explicitly. Highest
   * wins, and labels naming no stature leave the prompt unchanged.
   */
  statureLabels?: readonly string[];
  /**
   * Stature the subject distiller read out of vault canon. Lowest precedence:
   * a label the user typed always beats a model's reading of the lore.
   */
  inferredStature?: string;
  /** Named camera variant from the category, e.g. `portrait`. */
  cameraVariant?: string;
  /** Advanced per-request optics adjustments. */
  opticsOverrides?: OpticsOverrides;
  /** Defaults to `named`. */
  styleReferenceMode?: StyleReferenceMode;
  /**
   * User- or entity-authored style direction. Replaces the theme layer and
   * suppresses the style lineage, so a vault's own art direction wins over
   * shipped theme defaults. Category framing, camera, and negatives still
   * apply.
   */
  styleOverride?: string;
  /**
   * Where that direction came from, when it is not the entity's own — today
   * "inherited", for a look taken from a parent or a linked faction. Recorded
   * so an image can be explained as well as reproduced.
   */
  styleOverrideSource?: string;
  /** Names to strip from the subject, and the descriptor to fall back on. */
  subjectOptions?: SubjectPreparationOptions;
  /** Include the camera/optics layer. Defaults to true. */
  includeCamera?: boolean;
  /** Include negative terms. Defaults to true. */
  includeNegatives?: boolean;
  /** Hard cap on the composed positive prompt. */
  maxPromptLength?: number;
  /**
   * When true and no mapped theme or override is present, emits the neutral
   * editorial style brief instead of leaving the theme layer empty.
   */
  useNeutralThemeFallback?: boolean;
}

export interface ComposedPromptLayers {
  subject: string;
  /** Register clause. Empty unless the subject carries stature. */
  stature: string;
  category: string;
  theme: string;
  camera: string;
  styleReference: string;
}

export interface ComposedImagePrompt {
  /** The full positive prompt, layers joined in order. */
  prompt: string;
  /** Negative terms, general block first, deduplicated. Provider-neutral. */
  negativeTerms: string[];
  /** Individual layers, for preview and debugging. */
  layers: ComposedPromptLayers;
  /** Reproducibility metadata to store alongside the generated image. */
  metadata: ComposedPromptMetadata;
  /** Contradictory or excessive optics settings, for development warnings. */
  warnings: OpticsWarning[];
}

export interface ComposedPromptMetadata {
  artDirectionVersion: typeof ART_DIRECTION_VERSION;
  categoryId?: string;
  themeId?: string;
  statureId?: StatureId;
  /** Where the stature came from. Absent when none applied. */
  statureSource?: StatureSource;
  cameraPresetId?: string;
  cameraVariant?: string;
  styleReferenceMode: StyleReferenceMode;
  /** True when vault-authored direction replaced or adjusted the theme layer. */
  styleOverridden: boolean;
  /**
   * How it applied. `replace` swaps the whole layer, the original behaviour of
   * a free-text block; `layered` substitutes only the fields the block named
   * and leaves the theme to supply the rest.
   */
  styleOverrideMode?: "replace" | "layered";
  /** Set when the direction came from somewhere other than the entity itself. */
  styleOverrideSource?: string;
  /** Whether the anatomy negative block was included. */
  figureInFrame: boolean;
  /**
   * The composed framing. Carried out of the composer so a provider that takes
   * explicit pixel dimensions can request the shape the prompt asks for.
   */
  aspectRatio?: AspectRatio;
  /** Proper names removed from the subject. Kept for provenance only. */
  removedNames: string[];
  truncated: boolean;
  /** Provenance for Vault image prompt authoring / fallback transparency. */
  enrichmentMode?: ImagePromptEnrichmentMode;
  fallbackReason?: ImagePromptFallbackReason;
  themeResolutionSource?: ThemeResolutionSource;
  visualAnchors?: string[];
}

const DEFAULT_MAX_PROMPT_LENGTH = 4000;

/**
 * Joins layers into one prompt. Empty layers are omitted cleanly rather than
 * leaving double separators.
 */
function joinLayers(layers: string[]): string {
  return layers
    .map((layer) => layer.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .map((layer) => layer.replace(/[.\s]+$/, ""))
    .join(". ")
    .concat(".");
}

/**
 * Truncates at a sentence boundary where possible so a cut prompt never ends
 * mid-clause.
 */
function capPrompt(
  prompt: string,
  maxLength: number,
): {
  prompt: string;
  truncated: boolean;
} {
  if (prompt.length <= maxLength) return { prompt, truncated: false };

  const hardCut = prompt.slice(0, maxLength);
  const lastBoundary = hardCut.lastIndexOf(". ");
  const cut =
    lastBoundary > maxLength * 0.6
      ? hardCut.slice(0, lastBoundary + 1)
      : hardCut.trimEnd();
  return { prompt: cut, truncated: true };
}

/**
 * Composes a complete image prompt from independently replaceable layers.
 */
export function composeImagePrompt(
  input: ComposeImagePromptInput,
): ComposedImagePrompt {
  const prepared = prepareSubject(input.subject, input.subjectOptions || {});
  if (!prepared.subject) {
    throw new Error("Draw request subject is required.");
  }

  const brief = resolveArtDirectionBrief({
    category: input.category,
    theme: input.theme,
    stature: input.stature,
    statureLabels: input.statureLabels,
    inferredStature: input.inferredStature,
    cameraVariant: input.cameraVariant,
    opticsOverrides: input.opticsOverrides,
    styleReferenceMode: input.styleReferenceMode,
    styleOverride: input.styleOverride,
    styleOverrideSource: input.styleOverrideSource,
    includeCamera: input.includeCamera,
    includeNegatives: input.includeNegatives,
    useNeutralThemeFallback: input.useNeutralThemeFallback,
  });

  const layers: ComposedPromptLayers = {
    subject: prepared.subject,
    stature: brief.stature?.prompt || "",
    category: brief.categoryLayer,
    theme: brief.themeLayer,
    camera: brief.cameraFormatted,
    styleReference: brief.styleReferenceLayer,
  };

  const { prompt, truncated } = capPrompt(
    joinLayers([
      layers.subject,
      layers.stature,
      layers.category,
      layers.theme,
      layers.camera,
      layers.styleReference,
    ]),
    input.maxPromptLength || DEFAULT_MAX_PROMPT_LENGTH,
  );

  return {
    prompt,
    negativeTerms: brief.negativeTerms,
    layers,
    metadata: {
      artDirectionVersion: ART_DIRECTION_VERSION,
      categoryId: brief.categoryId,
      themeId: brief.themeId,
      statureId: brief.statureId,
      statureSource: brief.statureSource,
      cameraPresetId: brief.camera?.id,
      cameraVariant: brief.cameraVariant,
      styleReferenceMode: brief.styleReferenceMode,
      styleOverridden: brief.styleOverridden,
      styleOverrideMode: brief.styleOverrideMode,
      styleOverrideSource: brief.styleOverrideSource,
      figureInFrame: brief.figureInFrame,
      aspectRatio: brief.camera?.aspectRatio,
      removedNames: prepared.removedNames,
      truncated,
      ...(input.useNeutralThemeFallback
        ? { themeResolutionSource: brief.themeResolutionSource }
        : {}),
    },
    warnings: brief.warnings,
  };
}
