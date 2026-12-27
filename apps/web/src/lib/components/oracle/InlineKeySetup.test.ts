/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { setKey } = vi.hoisted(() => ({ setKey: vi.fn() }));
vi.mock("#lib/stores/oracle.svelte.js", () => ({ oracle: { setKey } }));

import InlineKeySetup from "./InlineKeySetup.svelte";

const enterKey = async (value: string) => {
  const input = screen.getByLabelText<HTMLInputElement>("Gemini API key");
  await fireEvent.input(input, { target: { value } });
  await fireEvent.click(
    screen.getByRole("button", { name: "Activate Oracle" }),
  );
  return input;
};

describe("InlineKeySetup", () => {
  beforeEach(() => {
    setKey.mockReset();
    Element.prototype.animate = vi.fn(() => ({ cancel: vi.fn() })) as never;
  });

  it("asks for a Gemini key and links to where Gemini keys are made", () => {
    const { container } = render(InlineKeySetup);

    expect(screen.getByRole("heading").textContent).toMatch(/Gemini/);
    expect(screen.getByRole("link").getAttribute("href")).toContain(
      "aistudio.google.com",
    );
    expect(container.innerHTML).not.toMatch(/OpenAI|Luna/);
  });

  it("saves the trimmed key and clears the field", async () => {
    setKey.mockResolvedValue(undefined);
    render(InlineKeySetup);

    const input = await enterKey("  my-key ");

    expect(setKey).toHaveBeenCalledWith("my-key");
    await waitFor(() => expect(input.value).toBe(""));
  });

  it("keeps the key in the field when saving fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    setKey.mockRejectedValue(new Error("storage full"));
    render(InlineKeySetup);

    const input = await enterKey("my-key");

    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(input.value).toBe("my-key");
    error.mockRestore();
  });
});
