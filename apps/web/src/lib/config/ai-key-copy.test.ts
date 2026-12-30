import { describe, expect, it } from "vitest";
import seoPages from "./seo-pages.ts?raw";

const sources: Record<string, string> = {
  "./seo-pages.ts": seoPages,
  ...import.meta.glob<string>(
    ["../../routes/**/*.svelte", "../content/help/*.md"],
    { query: "?raw", import: "default", eager: true },
  ),
};

/** A personal key only works with Google Gemini (`DirectAIClient`). */
const WRONG_KEY = /OpenAI\/Luna|local Luna|(?:OpenAI|Luna) (?:API )?key/i;

describe("public copy about AI keys", () => {
  it("never asks for an OpenAI or Luna key", () => {
    const wrong = Object.keys(sources).filter((f) =>
      WRONG_KEY.test(sources[f]),
    );

    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(wrong).toEqual([]);
  });

  it.each(["ai-rpg-campaign-manager", "free-rpg-campaign-manager"])(
    "names Google Gemini and the free shared AI on /%s",
    (slug) => {
      const page = sources[`../../routes/(marketing)/${slug}/+page.svelte`];

      expect(page).toContain("Google Gemini API key");
      expect(page).toContain("free shared AI");
    },
  );
});
