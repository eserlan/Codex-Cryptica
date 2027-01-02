import { describe, expect, it } from "vitest";
import {
  noteSummaryBodyFields,
  noteSummaryReferences,
} from "./chat-bridge-note-summary";

describe("shared note summaries", () => {
  it("preserves graph and image presence without inventing a parent", () => {
    const connections = [{ target: "other", label: "knows" }];
    expect(
      noteSummaryReferences({ image: "", parent: "", connections }),
    ).toEqual({ image: "", parent: "", connections });
    expect(noteSummaryReferences({ parent: null })).toEqual({});
    expect(noteSummaryReferences({})).toEqual({});
  });
  it("includes bodies only after they have been loaded", () => {
    expect(noteSummaryBodyFields({ textLoaded: true }, true)).toEqual({
      content: "",
      lore: "",
    });
    expect(
      noteSummaryBodyFields(
        { textLoaded: false, content: "stale preview" },
        true,
      ),
    ).toEqual({});
  });
  it("uses saved description flags for inactive snapshots and computes loaded descriptions", () => {
    expect(
      noteSummaryBodyFields(
        { textLoaded: false, hasDescription: false },
        false,
      ),
    ).toEqual({ hasDescription: false });
    expect(
      noteSummaryBodyFields(
        { textLoaded: true, lore: "Secret history" },
        false,
      ),
    ).toEqual({ hasDescription: true });
    expect(
      noteSummaryBodyFields({ textLoaded: true, content: " " }, false),
    ).toEqual({ hasDescription: false });
    expect(
      noteSummaryBodyFields(
        { textLoaded: false, summary: "Preview only" },
        false,
      ),
    ).toEqual({});
  });
});
