/** @vitest-environment jsdom */

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  trackEvent,
  trackPublicGeneratorAction,
  trackPublicGeneratorCtaImpression,
  initCodexAnalyticsBridge,
  resetCodexAnalyticsBridge,
} from "./zaraz-analytics";
import { attributionStore } from "./attribution";

describe("trackEvent", () => {
  beforeEach(() => {
    attributionStore.reset();
  });

  it("no-ops silently when window.zaraz is absent", () => {
    expect(() => trackEvent("seo_entry", {}, {})).not.toThrow();
  });

  it("no-ops silently when zaraz.track is not a function", () => {
    expect(() =>
      trackEvent("seo_entry", {}, { zaraz: { track: "not-a-fn" } }),
    ).not.toThrow();
  });

  it("calls zaraz.track with the given properties when zaraz is present", () => {
    const track = vi.fn();
    trackEvent(
      "generator_started",
      { generator_type: "npc" },
      { zaraz: { track } },
    );

    expect(track).toHaveBeenCalledWith(
      "generator_started",
      expect.objectContaining({ generator_type: "npc" }),
    );
  });

  it("merges current first-touch and latest-touch attribution into every event", () => {
    attributionStore.captureIfAttributed(
      new URL("https://codexcryptica.com/generators/npc?utm_source=reddit"),
    );
    const track = vi.fn();

    trackEvent("seo_entry", {}, { zaraz: { track } });

    const [, properties] = track.mock.calls[0];
    expect(properties.first_touch).toEqual(
      expect.objectContaining({ utm_source: "reddit" }),
    );
    expect(properties.latest_touch).toEqual(
      expect.objectContaining({ utm_source: "reddit" }),
    );
  });

  it("adds flat AI acquisition fields for destination-tool segmentation", () => {
    attributionStore.captureIfAttributed(
      new URL("https://codexcryptica.com/answers/example"),
      "https://perplexity.ai/search/example",
    );
    const track = vi.fn();

    trackEvent(
      "generator_completed",
      { generator_type: "npc" },
      { zaraz: { track } },
    );

    const [, properties] = track.mock.calls[0];
    expect(properties).toEqual(
      expect.objectContaining({
        acquisition_channel: "ai_referral",
        acquisition_provider: "perplexity",
        acquisition_source: "perplexity",
        acquisition_landing_path: "/answers/example",
      }),
    );
  });

  it("adds organic-search fields, and no AI fields, for a search referral", () => {
    attributionStore.captureIfAttributed(
      new URL("https://codexcryptica.com/answers/example"),
      "https://www.google.com/search?q=campaign",
    );
    const track = vi.fn();

    trackEvent("seo_entry", {}, { zaraz: { track } });

    const [, properties] = track.mock.calls[0];
    expect(properties).toEqual(
      expect.objectContaining({
        acquisition_channel: "organic_search",
        acquisition_search_engine: "google",
        acquisition_landing_path: "/answers/example",
      }),
    );
    expect(properties).not.toHaveProperty("acquisition_provider");
    expect(properties).not.toHaveProperty("acquisition_source");
  });

  it("does not project a persisted organic touch into a later session", () => {
    localStorage.setItem(
      "codex-cryptica-attribution-latest",
      JSON.stringify({
        channel: "organic_search",
        search_engine: "google",
        landing_path: "/answers/example",
        at: Date.now(),
      }),
    );
    const track = vi.fn();

    trackEvent("seo_entry", {}, { zaraz: { track } });

    const [, properties] = track.mock.calls[0];
    expect(properties.latest_touch).toEqual(
      expect.objectContaining({ channel: "organic_search" }),
    );
    expect(properties).not.toHaveProperty("acquisition_channel");
    expect(properties).not.toHaveProperty("acquisition_search_engine");
    expect(properties).not.toHaveProperty("acquisition_landing_path");
  });

  it("adds no acquisition fields for an unclassified visit", () => {
    attributionStore.captureIfAttributed(
      new URL("https://codexcryptica.com/answers/example"),
      "https://example.org/post",
    );
    const track = vi.fn();

    trackEvent("seo_entry", {}, { zaraz: { track } });

    const [, properties] = track.mock.calls[0];
    expect(properties).not.toHaveProperty("acquisition_channel");
    expect(properties).not.toHaveProperty("acquisition_provider");
  });

  it("does not add AI acquisition fields for malformed persisted attribution", () => {
    localStorage.setItem(
      "codex-cryptica-attribution-latest",
      JSON.stringify({
        channel: "ai_referral",
        provider: 42,
        source: null,
        landing_path: undefined,
        at: Date.now(),
      }),
    );
    const track = vi.fn();

    trackEvent("seo_entry", {}, { zaraz: { track } });

    const [, properties] = track.mock.calls[0];
    expect(properties).not.toHaveProperty("acquisition_channel");
    expect(properties).not.toHaveProperty("acquisition_provider");
    expect(properties).not.toHaveProperty("acquisition_source");
    expect(properties).not.toHaveProperty("acquisition_landing_path");
  });

  it("omits attribution properties entirely when none is on record", () => {
    const track = vi.fn();
    trackEvent("seo_entry", {}, { zaraz: { track } });

    const [, properties] = track.mock.calls[0];
    expect(properties).not.toHaveProperty("first_touch");
    expect(properties).not.toHaveProperty("latest_touch");
  });

  it("never throws even if zaraz.track itself throws", () => {
    const track = vi.fn(() => {
      throw new Error("blocked");
    });

    expect(() =>
      trackEvent("seo_entry", {}, { zaraz: { track } }),
    ).not.toThrow();
  });
});

describe("trackPublicGeneratorAction", () => {
  it("emits the action with public-generator metadata", () => {
    const track = vi.fn();

    trackPublicGeneratorAction(
      "copy",
      { generator_type: "npc", copy_target: "markdown" },
      { zaraz: { track } },
    );

    expect(track).toHaveBeenCalledWith(
      "public_generator_action_clicked",
      expect.objectContaining({
        action: "copy",
        generator_type: "npc",
        copy_target: "markdown",
      }),
    );
  });

  it("does not allow metadata to override the action", () => {
    const track = vi.fn();

    trackPublicGeneratorAction(
      "copy",
      { action: "open_codex", generator_type: "npc" },
      { zaraz: { track } },
    );

    expect(track).toHaveBeenCalledWith(
      "public_generator_action_clicked",
      expect.objectContaining({ action: "copy" }),
    );
  });

  it("attaches low-cardinality placement and variant to save_to_codex clicks", () => {
    const track = vi.fn();

    trackPublicGeneratorAction(
      "save_to_codex",
      {
        generator_type: "star-system",
        placement: "result_actions",
        variant: "near_result_compact",
        is_hub_batch: false,
        item_count: 1,
      },
      { zaraz: { track } },
    );

    expect(track).toHaveBeenCalledWith("public_generator_action_clicked", {
      action: "save_to_codex",
      generator_type: "star-system",
      placement: "result_actions",
      variant: "near_result_compact",
      is_hub_batch: false,
      item_count: 1,
    });
  });
});

describe("trackPublicGeneratorCtaImpression", () => {
  beforeEach(() => {
    attributionStore.reset();
  });

  it("emits public_generator_cta_impression with low-cardinality fields and attribution", () => {
    attributionStore.captureIfAttributed(
      new URL("https://codexcryptica.com/generators/star-system"),
      "https://www.google.com/search?q=star+system+generator",
    );
    const track = vi.fn();

    trackPublicGeneratorCtaImpression(
      {
        generatorType: "star-system",
        placement: "result_actions",
        variant: "near_result_compact",
      },
      { zaraz: { track } },
    );

    expect(track).toHaveBeenCalledTimes(1);
    const [eventName, properties] = track.mock.calls[0];
    expect(eventName).toBe("public_generator_cta_impression");
    expect(properties).toEqual(
      expect.objectContaining({
        generator_type: "star-system",
        placement: "result_actions",
        variant: "near_result_compact",
        acquisition_channel: "organic_search",
        acquisition_search_engine: "google",
        acquisition_landing_path: "/generators/star-system",
      }),
    );
  });

  it("strips any unexpected extra fields so result IDs or generated content cannot leak", () => {
    const track = vi.fn();
    const unsafeInput = {
      generatorType: "star-system",
      placement: "benefits_card",
      variant: "benefits_card_compact",
      resultId: "secret-result-id-123",
      title: "Kepler-99",
      content: "Generated lore text",
    };

    trackPublicGeneratorCtaImpression(unsafeInput as never, {
      zaraz: { track },
    });

    const [, properties] = track.mock.calls[0];
    expect(properties).toEqual({
      generator_type: "star-system",
      placement: "benefits_card",
      variant: "benefits_card_compact",
    });
    const serialized = JSON.stringify(properties);
    expect(serialized).not.toContain("secret-result-id-123");
    expect(serialized).not.toContain("Kepler-99");
    expect(serialized).not.toContain("Generated lore text");
  });

  it("no-ops silently when window.zaraz is unavailable", () => {
    expect(() =>
      trackPublicGeneratorCtaImpression(
        {
          generatorType: "star-system",
          placement: "result_actions",
          variant: "near_result_compact",
        },
        {},
      ),
    ).not.toThrow();
  });
});

describe("initCodexAnalyticsBridge", () => {
  beforeEach(() => {
    resetCodexAnalyticsBridge();
    attributionStore.reset();
  });

  it("defines window.__codexAnalytics.track, reaching zaraz.track", () => {
    const track = vi.fn();
    const win: any = { zaraz: { track } };

    initCodexAnalyticsBridge(win);
    win.__codexAnalytics.track("onboarding_funnel", { step: "vault_created" });

    expect(track).toHaveBeenCalledWith(
      "onboarding_funnel",
      expect.objectContaining({ step: "vault_created" }),
    );
  });

  it("is idempotent — a second call does not throw or double-wrap", () => {
    const win: any = { zaraz: { track: vi.fn() } };
    initCodexAnalyticsBridge(win);
    const firstTrack = win.__codexAnalytics.track;

    initCodexAnalyticsBridge(win);

    expect(win.__codexAnalytics.track).toBe(firstTrack);
  });

  it("is a no-op when no window-like object is available", () => {
    expect(() => initCodexAnalyticsBridge(undefined)).not.toThrow();
  });
});

describe("resetCodexAnalyticsBridge", () => {
  beforeEach(() => {
    resetCodexAnalyticsBridge();
  });

  it("removes window.__codexAnalytics.track so in-app calls stop reaching zaraz", () => {
    const track = vi.fn();
    const win: any = { zaraz: { track } };

    initCodexAnalyticsBridge(win);
    win.__codexAnalytics.track("onboarding_funnel", { step: "vault_created" });
    expect(track).toHaveBeenCalledTimes(1);

    resetCodexAnalyticsBridge(win);

    expect(win.__codexAnalytics.track).toBeUndefined();
  });

  it("re-defines the hook if initCodexAnalyticsBridge is called again after a reset", () => {
    const track = vi.fn();
    const win: any = { zaraz: { track } };

    initCodexAnalyticsBridge(win);
    resetCodexAnalyticsBridge(win);
    initCodexAnalyticsBridge(win);
    win.__codexAnalytics.track("onboarding_funnel", { step: "vault_created" });

    expect(track).toHaveBeenCalledTimes(1);
  });
});
