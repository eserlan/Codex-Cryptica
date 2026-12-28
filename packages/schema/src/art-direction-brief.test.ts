import { describe, expect, it } from "vitest";
import {
  NEUTRAL_EDITORIAL_STYLE_BRIEF,
  resolveArtDirectionBrief,
} from "./art-direction-brief";
import { composeImagePrompt } from "./art-direction-composer";

describe("resolveArtDirectionBrief", () => {
  it("resolves theme precedence: entity-override > inherited-override > explicit-theme > context-inferred > neutral-editorial", () => {
    expect(
      resolveArtDirectionBrief({
        category: "character",
        theme: "fantasy",
        styleOverride: "ink wash on rice paper",
        hasContextSignals: true,
      }).themeResolutionSource,
    ).toBe("entity-override");

    expect(
      resolveArtDirectionBrief({
        category: "character",
        theme: "fantasy",
        styleOverride: "woven bronze",
        styleOverrideSource: "inherited",
        hasContextSignals: true,
      }).themeResolutionSource,
    ).toBe("inherited-override");

    expect(
      resolveArtDirectionBrief({
        category: "character",
        theme: "scifi",
        hasContextSignals: true,
      }).themeResolutionSource,
    ).toBe("explicit-theme");

    expect(
      resolveArtDirectionBrief({
        category: "character",
        theme: "workspace",
        hasContextSignals: true,
      }).themeResolutionSource,
    ).toBe("context-inferred");

    expect(
      resolveArtDirectionBrief({
        category: "character",
        theme: "workspace",
        hasContextSignals: false,
      }).themeResolutionSource,
    ).toBe("neutral-editorial");
  });

  it("does not force medieval fantasy for workspace theme and provides neutral brief when opted in", () => {
    const brief = resolveArtDirectionBrief({
      category: "character",
      theme: "workspace",
      useNeutralThemeFallback: true,
    });

    expect(brief.themeId).toBeUndefined();
    expect(brief.themeResolutionSource).toBe("neutral-editorial");
    expect(brief.themeLayer).toContain(NEUTRAL_EDITORIAL_STYLE_BRIEF.medium);
    expect(brief.themeLayer).not.toMatch(/medieval|parchment|oil on oak/i);

    const legacy = composeImagePrompt({
      subject: "a courier in a patched waterproof coat",
      category: "character",
      theme: "workspace",
    });
    expect(legacy.layers.theme).toBe("");
  });

  it("supports replace and layered style overrides", () => {
    const replaced = resolveArtDirectionBrief({
      category: "character",
      theme: "fantasy",
      styleOverride: "gouache illustration with cool slate shadows",
    });
    expect(replaced.styleOverridden).toBe(true);
    expect(replaced.styleOverrideMode).toBe("replace");
    expect(replaced.themeLayer).toBe(
      "gouache illustration with cool slate shadows",
    );
    expect(replaced.styleReferenceLayer).toBe("");

    const layered = resolveArtDirectionBrief({
      category: "character",
      theme: "fantasy",
      styleOverride:
        "Palette: charcoal and copper\nTradition: woodcut broadside",
    });
    expect(layered.styleOverridden).toBe(true);
    expect(layered.styleOverrideMode).toBe("layered");
    expect(layered.themeLayer).toContain("charcoal and copper");
    expect(layered.themeLayer).toContain("painterly oil rendering");
    expect(layered.styleReferenceLayer).toBe(
      "in the tradition of woodcut broadside",
    );
  });

  it("resolves stature precedence: explicit > labels > inferred", () => {
    const explicitWins = resolveArtDirectionBrief({
      category: "character",
      stature: "renowned",
      statureLabels: ["deity"],
      inferredStature: "mythic",
    });
    expect(explicitWins.statureId).toBe("renowned");
    expect(explicitWins.statureSource).toBe("explicit");

    const labelWins = resolveArtDirectionBrief({
      category: "character",
      statureLabels: ["legendary"],
      inferredStature: "divine",
    });
    expect(labelWins.statureId).toBe("mythic");
    expect(labelWins.statureSource).toBe("labels");

    const inferred = resolveArtDirectionBrief({
      category: "character",
      inferredStature: "divine",
    });
    expect(inferred.statureId).toBe("divine");
    expect(inferred.statureSource).toBe("inferred");
  });

  it("resolves camera variants, styleReferenceMode, and negativeTerms", () => {
    const portrait = resolveArtDirectionBrief({
      category: "character",
      theme: "modern",
      cameraVariant: "portrait",
      styleReferenceMode: "name-free",
    });
    expect(portrait.camera?.shotSize).toBe("medium-close");
    expect(portrait.camera?.aspectRatio).toBe("4:5");
    expect(portrait.cameraFormatted).toContain(
      "medium close-up from the chest up",
    );
    expect(portrait.cameraFormatted).toContain("Kodak Portra 400");
    expect(portrait.styleReferenceLayer).not.toContain("in the tradition of");
    expect(portrait.figureInFrame).toBe(true);
    expect(portrait.negativeTerms).toContain("extra fingers");

    const disabled = resolveArtDirectionBrief({
      category: "location",
      theme: "scifi",
      styleReferenceMode: "disabled",
      includeNegatives: false,
    });
    expect(disabled.styleReferenceLayer).toBe("");
    expect(disabled.figureInFrame).toBe(false);
    expect(disabled.negativeTerms).toEqual([]);
  });
});
