import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { vault } from "#lib/stores/vault.svelte.js";
import LabelInput from "./LabelInput.svelte";

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    entities: { ada: { labels: [] }, bree: { labels: [] } },
    labelIndex: ["ally", "rival"],
    addLabel: vi.fn(),
  },
}));

const settled = () => new Promise((done) => setTimeout(done));

describe("LabelInput", () => {
  let finish: (added: boolean) => void;
  let fail: (error: Error) => void;
  const box = () => screen.getByRole<HTMLInputElement>("combobox");
  const type = (value: string) => fireEvent.input(box(), { target: { value } });

  beforeEach(() => {
    // jsdom has no animations, which the suggestion list fades with.
    Element.prototype.animate ??= vi.fn(
      () => ({ cancel: vi.fn(), finished: Promise.resolve() }) as any,
    );
    vi.mocked(vault.addLabel)
      .mockReset()
      .mockImplementation(
        () =>
          new Promise((done, failed) => {
            finish = done;
            fail = failed;
          }),
      );
  });

  it.each([
    ["Enter", () => fireEvent.keyDown(box(), { key: "Enter" }), "al"],
    ["Tab", () => fireEvent.keyDown(box(), { key: "Tab" }), "ally"],
    [
      "a click",
      () => fireEvent.click(screen.getByRole("option", { name: "ally" })),
      "ally",
    ],
  ])(
    "keeps what is typed while a label added with %s is saved",
    async (_how, add, label) => {
      render(LabelInput, { entityId: "ada" });
      await type("al");
      await add();
      expect(vault.addLabel).toHaveBeenCalledWith("ada", label);
      expect(box().value).toBe("");

      await type("next");
      finish(true);
      await settled();
      expect(box().value).toBe("next");
    },
  );

  describe("when saving fails", () => {
    /** The error still reaches the app's own error reporting. */
    const failing = async (meanwhile: () => Promise<unknown>) => {
      const reported = vi.fn();
      process.on("unhandledRejection", reported);
      try {
        await type("al");
        await fireEvent.keyDown(box(), { key: "Enter" });
        await meanwhile();
        fail(new Error("disk full"));
        await settled();
        expect(reported).toHaveBeenCalledOnce();
      } finally {
        process.off("unhandledRejection", reported);
      }
    };

    it("puts the label back", async () => {
      render(LabelInput, { entityId: "ada" });
      await failing(async () => {});
      expect(box().value).toBe("al");
    });

    it("leaves newer text alone", async () => {
      render(LabelInput, { entityId: "ada" });
      await failing(() => type("next"));
      expect(box().value).toBe("next");
    });

    it("doesn't put it back on another entity", async () => {
      const { rerender } = render(LabelInput, { entityId: "ada" });
      await failing(() => rerender({ entityId: "bree" }));
      expect(box().value).toBe("");
    });
  });
});
