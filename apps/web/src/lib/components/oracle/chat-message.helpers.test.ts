import { describe, expect, it, vi } from "vitest";
import {
  canOverrideTarget,
  getTargetEntityId,
  isLoreMessage,
  LORE_THRESHOLD,
  renderMessageHtml,
  resolveIsLore,
  shouldShowActions,
  shouldShowCreateAction,
} from "./chat-message.helpers";

describe("chat-message helpers", () => {
  it("prefers archive target over entity and active target ids", () => {
    expect(
      getTargetEntityId(
        { archiveTargetId: "archive", entityId: "entity" },
        "active",
      ),
    ).toBe("archive");
    expect(
      getTargetEntityId(
        { archiveTargetId: null, entityId: "entity" },
        "active",
      ),
    ).toBe("entity");
    expect(
      getTargetEntityId({ archiveTargetId: null, entityId: null }, "active"),
    ).toBe("active");
  });

  it("detects lore intent from the previous user message or length", () => {
    expect(
      isLoreMessage({ id: "assistant-1", content: "brief" }, [
        { id: "user-1", role: "user", content: "please write a chronicle" },
        { id: "assistant-1", role: "assistant", content: "brief" },
      ]),
    ).toBe(false);

    expect(
      isLoreMessage({ id: "assistant-2", content: "brief" }, [
        { id: "user-2", role: "user", content: "go deep dive into the lore" },
        { id: "assistant-2", role: "assistant", content: "brief" },
      ]),
    ).toBe(true);

    expect(
      isLoreMessage({ id: "assistant-3", content: "x".repeat(401) }, [
        { id: "assistant-3", role: "assistant", content: "x".repeat(401) },
      ]),
    ).toBe(true);
  });

  it("resolves lore intent directly from content and previous message without scanning", () => {
    // Previous user short-form keywords override long responses
    expect(
      resolveIsLore("x".repeat(LORE_THRESHOLD + 50), {
        role: "user",
        content: "Give me a quick BLURB",
      }),
    ).toBe(false);
    expect(
      resolveIsLore("x".repeat(LORE_THRESHOLD + 50), {
        role: "user",
        content: "Write a short desc",
      }),
    ).toBe(false);

    // Previous user long-form keywords override short responses
    expect(
      resolveIsLore("short", { role: "user", content: "EXPANSIVE history" }),
    ).toBe(true);
    expect(
      resolveIsLore("short", { role: "user", content: "Detailed account" }),
    ).toBe(true);

    // Non-user previous messages do not apply user-intent keywords
    expect(
      resolveIsLore("short", {
        role: "assistant",
        content: "deep dive lore",
      }),
    ).toBe(false);
    expect(
      resolveIsLore("x".repeat(LORE_THRESHOLD), {
        role: "system",
        content: "blurb",
      }),
    ).toBe(true);

    // Missing prevMessage falls back to length threshold
    expect(resolveIsLore("x".repeat(LORE_THRESHOLD - 1))).toBe(false);
    expect(resolveIsLore("x".repeat(LORE_THRESHOLD), null)).toBe(true);
    expect(resolveIsLore(undefined)).toBe(false);
  });

  it("gates action visibility and create affordances", () => {
    expect(
      shouldShowActions(
        { role: "assistant", type: "text", content: "hello" },
        { title: "Hello", wasSplit: false },
        false,
      ),
    ).toBe(true);
    expect(
      shouldShowActions(
        { role: "assistant", type: "wizard", content: "hello" },
        { title: "Hello", wasSplit: false },
        false,
      ),
    ).toBe(false);
    expect(shouldShowCreateAction({ title: "New Entity" }, false, false)).toBe(
      true,
    );
    expect(canOverrideTarget("target", "active")).toBe(true);
    expect(canOverrideTarget("target", "target")).toBe(false);
  });

  it("renders and sanitizes message html when browser mode is enabled", async () => {
    const parser = {
      parse: vi
        .fn()
        .mockResolvedValue('<p><a href="javascript:alert(1)">x</a></p>'),
    };
    const domPurify = {
      sanitize: vi
        .fn()
        .mockImplementation((html) => html.replace("javascript:alert(1)", "#")),
    };

    await expect(
      renderMessageHtml("hello", parser, true, domPurify),
    ).resolves.toBe('<p><a href="#">x</a></p>');
    expect(parser.parse).toHaveBeenCalledWith("hello");
    expect(domPurify.sanitize).toHaveBeenCalled();
  });
});
