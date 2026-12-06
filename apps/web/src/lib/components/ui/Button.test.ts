/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { describe, expect, it, vi } from "vitest";
import Button from "./Button.svelte";

const textSnippet = (label: string) =>
  createRawSnippet(() => ({
    render: () => `<span>${label}</span>`,
  }));

describe("Button", () => {
  it("renders sentence-case label with accessible target sizes and fires onclick", async () => {
    const onclick = vi.fn();
    render(Button, {
      variant: "primary",
      size: "sm",
      onclick,
      children: textSnippet("Save changes"),
    });

    const btn = screen.getByRole("button", { name: "Save changes" });
    expect(btn.className).toContain("min-h-11");
    expect(btn.className).toContain("md:min-h-8");
    expect(btn.className).not.toContain("uppercase");
    expect(btn.className).not.toContain("text-micro");

    await fireEvent.click(btn);
    expect(onclick).toHaveBeenCalledOnce();
  });

  it("disables interaction and sets aria-busy when loading", async () => {
    const onclick = vi.fn();
    render(Button, {
      loading: true,
      onclick,
      children: textSnippet("Saving"),
    });

    const btn = screen.getByRole("button", {
      name: "Saving",
    }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect(btn.querySelector(".icon-\\[lucide--loader-2\\]")).toBeTruthy();

    await fireEvent.click(btn);
    expect(onclick).not.toHaveBeenCalled();
  });

  it("does not fire onclick when disabled", async () => {
    const onclick = vi.fn();
    render(Button, {
      variant: "danger",
      disabled: true,
      onclick,
      children: textSnippet("Delete"),
    });

    const btn = screen.getByRole("button", {
      name: "Delete",
    }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    await fireEvent.click(btn);
    expect(onclick).not.toHaveBeenCalled();
  });
});
