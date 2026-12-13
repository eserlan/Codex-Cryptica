import { describe, expect, it } from "vitest";
import { GENERATOR_CATALOGUE } from "#lib/content/generator-catalogue.js";
import {
  FALLBACK_EMPTY_STATE,
  GENERATOR_EMPTY_COPY,
  RANDOM_EMPTY_STATE,
  resolveGeneratorEmptyState,
} from "./generator-empty-state.js";
import { slugMeta } from "./generator-page-meta.js";

describe("generator empty states (#5862)", () => {
  it("has non-blank, unique copy and the catalogue icon for every canonical entry", () => {
    const headings = new Set<string>();
    const descriptions = new Set<string>();
    for (const entry of GENERATOR_CATALOGUE) {
      const copy = GENERATOR_EMPTY_COPY[entry.slug];
      expect(copy, entry.slug).toBeTruthy();
      expect(copy.heading.trim().length).toBeGreaterThan(0);
      expect(copy.description.trim().length).toBeGreaterThan(0);
      headings.add(copy.heading);
      descriptions.add(copy.description);
      const state = resolveGeneratorEmptyState(entry.slug);
      expect(state.icon).toBe(entry.icon);
      expect(state.heading).toBe(copy.heading);
    }
    expect(headings.size).toBe(GENERATOR_CATALOGUE.length);
    expect(descriptions.size).toBe(GENERATOR_CATALOGUE.length);
  });

  it("has no orphan copy entries", () => {
    const slugs = new Set<string>(GENERATOR_CATALOGUE.map((e) => e.slug));
    for (const key of Object.keys(GENERATOR_EMPTY_COPY)) {
      expect(slugs.has(key), key).toBe(true);
    }
  });

  it("resolves the legacy adventure alias to the canonical copy", () => {
    const alias = slugMeta["adventure-idea-generator"].canonicalPath;
    const slug = alias.split("/").filter(Boolean).pop();
    expect(resolveGeneratorEmptyState(slug)).toEqual(
      resolveGeneratorEmptyState("adventure-generator"),
    );
  });

  it("covers the random route with the dice icon", () => {
    const state = resolveGeneratorEmptyState("random");
    expect(state).toBe(RANDOM_EMPTY_STATE);
    expect(state.icon).toContain("dices");
  });

  it("falls back to neutral copy for unknown or missing slugs", () => {
    expect(resolveGeneratorEmptyState("idea-developer")).toBe(
      FALLBACK_EMPTY_STATE,
    );
    expect(resolveGeneratorEmptyState(undefined)).toBe(FALLBACK_EMPTY_STATE);
  });
});
