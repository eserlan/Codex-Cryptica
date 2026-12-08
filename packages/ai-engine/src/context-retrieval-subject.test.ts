import { describe, expect, it } from "vitest";
import {
  findExplicitSubject,
  isFollowUp,
  selectPrimaryEntityId,
} from "./context-retrieval-subject";

describe("retrieval subjects", () => {
  it("keeps index order while ignoring drafts and hidden guest subjects", () => {
    const vault: any = {
      isGuest: true,
      defaultVisibility: "visible",
      entities: {},
      titleAndAliasIndex: [
        { entityId: "draft", lowercaseText: "queen", status: "draft" },
        { entityId: "hidden", lowercaseText: "queen", labels: ["hidden"] },
        { entityId: "first", lowercaseText: "queen" },
        { entityId: "longer", lowercaseText: "queen of pagen" },
      ],
    };
    expect(findExplicitSubject("Queen of Pagen", vault)).toBe("first");
    expect(findExplicitSubject("unknown", vault)).toBeUndefined();
  });

  it("prefers the longest fallback title and uses word boundaries for short names", () => {
    const vault: any = {
      entities: {
        short: { id: "short", title: "Al" },
        long: { id: "long", title: "Al the Wise" },
        escaped: { id: "escaped", title: "A+" },
      },
    };
    expect(findExplicitSubject("Al the Wise", vault)).toBe("long");
    expect(findExplicitSubject("Palace", vault)).toBeUndefined();
    expect(findExplicitSubject("A+b", vault)).toBe("escaped");
  });

  it("recognises existing follow-ups without treating a new subject as a pronoun", () => {
    for (const query of ["More", "and the king?", "what about them?", "his?"])
      expect(isFollowUp(query)).toBe(true);
    expect(isFollowUp("what about Pagen?")).toBe(false);
  });

  it("preserves pin, subject, focus and high-confidence search priority", () => {
    const vault: any = { entities: {}, selectedEntityId: "active" };
    const inputs = {
      vault,
      pinned: ["pin"],
      explicitSubject: "subject",
      focusIds: ["focus"],
      results: [{ id: "hit", score: 1 }],
      isFollowUp: true,
      lastEntityId: "last",
    };
    expect(selectPrimaryEntityId(inputs)).toBe("pin");
    expect(selectPrimaryEntityId({ ...inputs, pinned: [] })).toBe("subject");
    expect(
      selectPrimaryEntityId({
        ...inputs,
        pinned: [],
        explicitSubject: undefined,
      }),
    ).toBe("focus");
    expect(
      selectPrimaryEntityId({
        ...inputs,
        pinned: [],
        explicitSubject: undefined,
        focusIds: [],
      }),
    ).toBe("hit");
  });

  it("does not fall back to the active file after a hidden follow-up subject", () => {
    const vault: any = {
      isGuest: true,
      defaultVisibility: "visible",
      selectedEntityId: "active",
      entities: {
        last: { labels: ["hidden"] },
        active: { labels: ["visible"] },
      },
    };
    const inputs = {
      vault,
      pinned: [],
      focusIds: [],
      results: [{ id: "hit", score: 0.3 }],
      isFollowUp: true,
      lastEntityId: "last",
    };
    expect(selectPrimaryEntityId(inputs)).toBeUndefined();
    expect(selectPrimaryEntityId({ ...inputs, isFollowUp: false })).toBe(
      "active",
    );
    vault.entities.active.labels = ["hidden"];
    expect(selectPrimaryEntityId({ ...inputs, isFollowUp: false })).toBe("hit");
  });
});
