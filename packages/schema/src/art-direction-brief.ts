/**
 * Art Direction v2 — structured brief resolution.
 *
 * Extracts deterministic category, camera, stature, style override, and
 * neutral-theme resolution from `composeImagePrompt` so both the synchronous
 * composer and the single-call LLM prompt author share one source of truth.
 */

import {
  composeThemeLayer,
  getCategory,
  getFactionBlueprint,
  getTheme,
  resolveCategoryId,
  resolveThemeId,
  type ArtCategory,
  type ArtTheme,
} from "./art-direction-catalogue";
import { composeNegativeTerms } from "./art-direction-negatives";
import {
  formatOptics,
  mergeOptics,
  validateOptics,
  type OpticsOverrides,
  type OpticsPreset,
  type OpticsWarning,
} from "./art-direction-optics";
import {
  parseArtDirectionOverride,
  type ArtDirectionOverrideFields,
  type ParsedArtDirectionOverride,
} from "./art-direction-override";
import {
  getStature,
  resolveStatureFromLabels,
  resolveStatureId,
  type ArtStature,
  type StatureId,
  type StatureSource,
} from "./art-direction-stature";

/** How named style lineages are handled. */
export type StyleReferenceMode =
  /** Emit the reviewed named references (default). */
  | "named"
  /** Emit the reviewed name-free fallback instead. */
  | "name-free"
  /** Emit no style lineage at all. */
  | "disabled";

export type ImagePromptEnrichmentMode =
  | "llm-authored"
  | "deterministic-fallback";

export type ImagePromptFallbackReason =
  | "ai-disabled"
  | "no-context"
  | "timeout"
  | "validation-failed"
  | "upstream-error"
  | "aborted";

export type ThemeResolutionSource =
  | "entity-override"
  | "inherited-override"
  | "explicit-theme"
  | "context-inferred"
  | "neutral-editorial";

export const NEUTRAL_EDITORIAL_STYLE_BRIEF = {
  id: "neutral-editorial",
  label: "Neutral Editorial Illustration",
  medium:
    "clean hand-crafted editorial illustration with crisp linework and natural brushwork",
  palette:
    "balanced natural tones grounded in the subject's own materials and setting",
  lighting: "clear directional natural light matched to the scene",
  styleGuidance:
    "period-accurate and genre-faithful rendering grounded strictly in the subject's setting, materials, and atmosphere without imposing unrelated medieval-fantasy or sci-fi tropes",
} as const;

/** At most this many named lineages are active at once; more muddies the style. */
export const MAX_ACTIVE_STYLE_REFERENCES = 2;

export interface ArtDirectionBriefInput {
  /** Entity type, category id, or command hint. */
  category?: string;
  /** Active vault theme id. Aliases and light/dark suffixes are tolerated. */
  theme?: string;
  /** Standing of the subject: mundane, renowned, mythic, or divine. */
  stature?: string;
  /** Entity labels, read for stature when none is passed explicitly. */
  statureLabels?: readonly string[];
  /** Stature inferred from vault canon or prior image metadata. */
  inferredStature?: string;
  /** Named camera variant from the category, e.g. `portrait`. */
  cameraVariant?: string;
  /** Advanced per-request optics adjustments. */
  opticsOverrides?: OpticsOverrides;
  /** Defaults to `named`. */
  styleReferenceMode?: StyleReferenceMode;
  /** User- or entity-authored style direction. */
  styleOverride?: string;
  /** Source of the override (e.g. `"inherited"`). */
  styleOverrideSource?: string;
  /** Include the camera/optics layer. Defaults to true. */
  includeCamera?: boolean;
  /** Include negative terms. Defaults to true. */
  includeNegatives?: boolean;
  /** True when entity/vault context can inform genre/era style inference. */
  hasContextSignals?: boolean;
  /**
   * When true and no theme/override is mapped, emits
   * `NEUTRAL_EDITORIAL_STYLE_BRIEF` as `themeLayer` instead of `""`.
   * Kept opt-in so legacy `composeImagePrompt` callers remain byte-identical.
   */
  useNeutralThemeFallback?: boolean;
}

export interface ArtDirectionBrief {
  categoryId?: string;
  category?: ArtCategory;
  themeId?: string;
  theme?: ArtTheme;
  themeResolutionSource: ThemeResolutionSource;
  statureId?: StatureId;
  statureSource?: StatureSource;
  stature?: ArtStature;
  camera?: OpticsPreset;
  cameraFormatted: string;
  cameraVariant?: string;
  opticsOverrides?: OpticsOverrides;
  includeCamera: boolean;
  includeNegatives: boolean;
  styleReferenceMode: StyleReferenceMode;
  styleOverridden: boolean;
  styleOverride: string;
  parsedStyleOverride: ParsedArtDirectionOverride;
  styleOverrideMode?: "replace" | "layered";
  styleOverrideSource?: string;
  categoryLayer: string;
  themeLayer: string;
  styleReferenceLayer: string;
  figureInFrame: boolean;
  negativeTerms: string[];
  warnings: OpticsWarning[];
  neutralStyleBrief: typeof NEUTRAL_EDITORIAL_STYLE_BRIEF;
}

function buildStyleReferenceLayer(
  theme: ArtTheme | undefined,
  mode: StyleReferenceMode,
): string {
  if (!theme || mode === "disabled") return "";

  if (mode === "name-free") {
    return theme.nameFreeFallback || "";
  }

  const references = (theme.styleReferences || []).slice(
    0,
    MAX_ACTIVE_STYLE_REFERENCES,
  );
  if (references.length === 0) return theme.nameFreeFallback || "";
  return `in the tradition of ${references.join(" and ")}`;
}

function buildCategoryLayer(
  category: ArtCategory | undefined,
  categoryId: string | undefined,
  themeId: string | undefined,
  stature: ArtStature | undefined,
): string {
  if (!category) return "";
  const prompt =
    (stature?.materialFocus === "exalted" && category.exaltedPrompt) ||
    category.prompt;
  if (categoryId !== "faction") return prompt;

  const signals =
    stature?.factionSignals || getFactionBlueprint(themeId)?.signals;
  if (!signals) return prompt;
  return `${prompt}. Establish the group through ${signals}`;
}

function composeFieldsOnly(fields: Record<string, string>): string {
  return [
    fields.medium,
    fields.materials ? `Materials — ${fields.materials}` : "",
    fields.palette,
    fields.lighting,
  ]
    .filter(Boolean)
    .map((part) => part.trim().replace(/[.\s]+$/, ""))
    .join(". ");
}

function toThemeFieldOverrides(fields: ArtDirectionOverrideFields) {
  const overrides: Record<string, string> = {};
  for (const key of ["medium", "materials", "palette", "lighting"] as const) {
    const value = fields[key];
    if (value) overrides[key] = value;
  }
  return overrides;
}

function buildOverriddenStyleReference(
  theme: ArtTheme | undefined,
  mode: StyleReferenceMode,
  styleOverride: string,
  namedStyle?: string,
): string {
  if (namedStyle) return `in the tradition of ${namedStyle}`;
  if (styleOverride) return "";
  return buildStyleReferenceLayer(theme, mode);
}

function resolveCamera(
  category: ArtCategory | undefined,
  theme: ArtTheme | undefined,
  stature: ArtStature | undefined,
  variant: string | undefined,
  overrides: OpticsOverrides | undefined,
): OpticsPreset | undefined {
  if (!category) return undefined;

  const base =
    (variant && category.variants?.[variant]) || category.defaultCamera;
  const themed = mergeOptics(base, theme?.defaultCamera);
  const statured = mergeOptics(themed, stature?.defaultCamera);
  return mergeOptics(statured, overrides);
}

function resolveThemeSource(
  styleOverride: string,
  styleOverrideSource: string | undefined,
  themeId: string | undefined,
  hasContextSignals: boolean | undefined,
): ThemeResolutionSource {
  if (styleOverride) {
    return styleOverrideSource === "inherited"
      ? "inherited-override"
      : "entity-override";
  }
  if (themeId) return "explicit-theme";
  if (hasContextSignals) return "context-inferred";
  return "neutral-editorial";
}

function formatNeutralEditorialLayer(): string {
  return [
    NEUTRAL_EDITORIAL_STYLE_BRIEF.medium,
    NEUTRAL_EDITORIAL_STYLE_BRIEF.palette,
    NEUTRAL_EDITORIAL_STYLE_BRIEF.lighting,
  ].join(". ");
}

function resolveStatureSelection(input: ArtDirectionBriefInput): {
  statureId?: StatureId;
  statureSource?: StatureSource;
  stature?: ArtStature;
} {
  const explicit = resolveStatureId(input.stature);
  if (explicit) {
    return {
      statureId: explicit,
      statureSource: "explicit",
      stature: getStature(explicit),
    };
  }
  const fromLabels = resolveStatureFromLabels(input.statureLabels);
  if (fromLabels) {
    return {
      statureId: fromLabels,
      statureSource: "labels",
      stature: getStature(fromLabels),
    };
  }
  const inferred = resolveStatureId(input.inferredStature);
  if (inferred) {
    return {
      statureId: inferred,
      statureSource: "inferred",
      stature: getStature(inferred),
    };
  }
  return {};
}

function resolveThemeLayerAndOverride(params: {
  input: ArtDirectionBriefInput;
  theme: ArtTheme | undefined;
  category: ArtCategory | undefined;
  stature: ArtStature | undefined;
  styleReferenceMode: StyleReferenceMode;
}): {
  styleOverride: string;
  parsedStyleOverride: ParsedArtDirectionOverride;
  styleOverrideMode?: "replace" | "layered";
  styleOverrideSource?: string;
  themeLayer: string;
  styleReferenceLayer: string;
} {
  const { input, theme, category, stature, styleReferenceMode } = params;
  const styleOverride = (input.styleOverride || "").trim();
  const parsedStyleOverride = parseArtDirectionOverride(styleOverride);
  const themeFields = toThemeFieldOverrides(parsedStyleOverride.fields);

  const baseThemeLayer = theme
    ? composeThemeLayer(
        theme,
        stature?.materialFocus ?? category?.materialFocus,
        parsedStyleOverride.layered ? themeFields : {},
      )
    : composeFieldsOnly(themeFields);

  const layeredTheme = [baseThemeLayer, parsedStyleOverride.remainder]
    .filter(Boolean)
    .join(". ");

  const neutralFallbackLayer =
    !theme && !styleOverride && input.useNeutralThemeFallback
      ? formatNeutralEditorialLayer()
      : "";

  const themeLayer = parsedStyleOverride.layered
    ? layeredTheme
    : styleOverride || baseThemeLayer || neutralFallbackLayer;

  return {
    styleOverride,
    parsedStyleOverride,
    styleOverrideMode: styleOverride
      ? parsedStyleOverride.layered
        ? "layered"
        : "replace"
      : undefined,
    styleOverrideSource: styleOverride ? input.styleOverrideSource : undefined,
    themeLayer,
    styleReferenceLayer: buildOverriddenStyleReference(
      theme,
      styleReferenceMode,
      styleOverride,
      parsedStyleOverride.fields.style,
    ),
  };
}

/**
 * Resolves the complete deterministic Art Direction brief from entity, vault,
 * and user overrides.
 */
export function resolveArtDirectionBrief(
  input: ArtDirectionBriefInput,
): ArtDirectionBrief {
  const styleReferenceMode = input.styleReferenceMode || "named";
  const categoryId = resolveCategoryId(input.category);
  const themeId = resolveThemeId(input.theme);
  const category = getCategory(categoryId);
  const theme = getTheme(themeId);

  const { statureId, statureSource, stature } = resolveStatureSelection(input);
  const includeCamera = input.includeCamera !== false;
  const includeNegatives = input.includeNegatives !== false;

  const camera = includeCamera
    ? resolveCamera(
        category,
        theme,
        stature,
        input.cameraVariant,
        input.opticsOverrides,
      )
    : undefined;

  const themeResolved = resolveThemeLayerAndOverride({
    input,
    theme,
    category,
    stature,
    styleReferenceMode,
  });

  const themeResolutionSource = resolveThemeSource(
    themeResolved.styleOverride,
    input.styleOverrideSource,
    themeId,
    input.hasContextSignals,
  );

  const figureInFrame =
    camera?.figureInFrame ?? category?.includesFigures ?? false;

  return {
    categoryId,
    category,
    themeId,
    theme,
    themeResolutionSource,
    statureId,
    statureSource,
    stature,
    camera,
    cameraFormatted: formatOptics(camera),
    cameraVariant: input.cameraVariant,
    opticsOverrides: input.opticsOverrides,
    includeCamera,
    includeNegatives,
    styleReferenceMode,
    styleOverridden: Boolean(themeResolved.styleOverride),
    ...themeResolved,
    categoryLayer: buildCategoryLayer(category, categoryId, themeId, stature),
    figureInFrame,
    negativeTerms: includeNegatives
      ? composeNegativeTerms(categoryId, {
          figureInFrame,
          extraTerms: stature?.negativePrompt,
        })
      : [],
    warnings: camera ? validateOptics(camera) : [],
    neutralStyleBrief: NEUTRAL_EDITORIAL_STYLE_BRIEF,
  };
}
