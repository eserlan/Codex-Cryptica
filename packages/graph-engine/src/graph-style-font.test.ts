import { describe, expect, it } from "vitest";
import { sanitizeFontForCytoscape } from "./graph-style-font";

describe("Cytoscape font names", () => {
  it("uses the first font without quotes or surrounding whitespace", () => {
    expect(sanitizeFontForCytoscape('  "Alegreya Sans", serif')).toBe(
      "Alegreya Sans",
    );
  });

  it.each([undefined, "", " '', serif"])(
    "falls back when the first font is empty: %s",
    (font) => {
      expect(sanitizeFontForCytoscape(font)).toBe("sans-serif");
    },
  );
});
