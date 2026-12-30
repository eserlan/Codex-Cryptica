import { describe, expect, it } from "vitest";
import { shortenText, wrapText } from "./label-layer";

const measure = (text: string) => text.length * 10;

describe("wrapText", () => {
  it("breaks between words, and leaves long words whole", () => {
    expect(wrapText("The Black Iron Tavern", 100, measure)).toEqual([
      "The Black",
      "Iron",
      "Tavern",
    ]);
    expect(wrapText("Extraordinarily", 50, measure)).toEqual([
      "Extraordinarily",
    ]);
    expect(wrapText("  ", 50, measure)).toEqual([]);
  });
});

describe("shortenText", () => {
  it("cuts only text that is too long", () => {
    expect(shortenText("ally", 100, measure)).toBe("ally");
    expect(shortenText("participant of", 80, measure)).toBe("partici…");
    expect(shortenText("ally", 5, measure)).toBe("…");
  });
});
