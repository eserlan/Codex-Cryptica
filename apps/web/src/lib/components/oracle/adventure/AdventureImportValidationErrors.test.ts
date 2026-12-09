/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/svelte";
import {
  buildAdventureRepairPrompt,
  preflightAdventureJson,
} from "@codex/adventure-engine";
import sample from "../../../../../static/schemas/adventure-json/examples/minimal.v1.json";
import AdventureImportValidationErrors from "./AdventureImportValidationErrors.svelte";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function createInvalidRepairFixture() {
  const broken = structuredClone(sample) as Record<string, unknown> & {
    scenes: Array<Record<string, unknown>>;
  };
  broken.scenes[0]!.locationId = "loc-missing";
  const raw = JSON.stringify(broken);
  const report = preflightAdventureJson(raw);
  const prompt = buildAdventureRepairPrompt(report);
  if (!prompt || report.status === "valid") {
    throw new Error("Expected invalid preflight report");
  }
  return {
    errors: report.findings.map(({ code, message, path, entityId }) => ({
      code,
      message,
      path,
      entityId,
    })),
    prompt,
  };
}

describe("AdventureImportValidationErrors", () => {
  it("does not render Copy repair prompt when repairPrompt is omitted, null, or errors are empty", () => {
    const { errors, prompt } = createInvalidRepairFixture();

    const { rerender } = render(AdventureImportValidationErrors, {
      props: { errors },
    });
    expect(screen.queryByTestId("adventure-copy-repair-prompt")).toBeNull();

    rerender({ errors, repairPrompt: null });
    expect(screen.queryByTestId("adventure-copy-repair-prompt")).toBeNull();

    rerender({ errors: [], repairPrompt: prompt });
    expect(screen.queryByTestId("adventure-copy-repair-prompt")).toBeNull();
  });

  it("renders Copy repair prompt alongside validation errors, copies the exact prompt, and announces success", async () => {
    vi.useFakeTimers();
    const { errors, prompt } = createInvalidRepairFixture();
    const copyToClipboard = vi.fn(async () => true);

    render(AdventureImportValidationErrors, {
      props: {
        errors,
        repairPrompt: prompt,
        copyToClipboard,
      },
    });

    const button = screen.getByRole("button", { name: "Copy repair prompt" });
    expect(screen.getByTestId("adventure-import-error-list")).toBeTruthy();

    await fireEvent.click(button);

    expect(copyToClipboard).toHaveBeenCalledTimes(1);
    expect(copyToClipboard).toHaveBeenCalledWith(prompt);

    const status = screen.getByTestId("adventure-repair-prompt-status");
    expect(status.getAttribute("role")).toBe("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    await waitFor(() => {
      expect(status.textContent?.trim()).toBe(
        "Repair prompt copied to clipboard.",
      );
    });
    expect(button.innerHTML).toContain("icon-[lucide--check]");

    vi.advanceTimersByTime(2200);
    await waitFor(() => {
      expect(status.textContent?.trim()).toBe("");
    });
    expect(button.innerHTML).toContain("icon-[lucide--copy]");
  });

  it("shows accessible error feedback without throwing when clipboard fails or rejects", async () => {
    const { errors, prompt } = createInvalidRepairFixture();
    const copyFalse = vi.fn(async () => false);

    const { rerender } = render(AdventureImportValidationErrors, {
      props: {
        errors,
        repairPrompt: prompt,
        copyToClipboard: copyFalse,
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Copy repair prompt" }),
    );
    const status = screen.getByTestId("adventure-repair-prompt-status");
    await waitFor(() => {
      expect(status.textContent?.trim()).toContain(
        "Could not copy repair prompt",
      );
    });
    expect(
      screen.getByRole("button", { name: "Copy repair prompt" }).innerHTML,
    ).toContain("icon-[lucide--copy]");

    const copyThrow = vi.fn(async () => {
      throw new Error("Permission denied");
    });
    await rerender({
      errors,
      repairPrompt: `${prompt}\n`,
      copyToClipboard: copyThrow,
    });
    expect(status.textContent?.trim()).toBe("");

    await fireEvent.click(
      screen.getByRole("button", { name: "Copy repair prompt" }),
    );
    await waitFor(() => {
      expect(status.textContent?.trim()).toContain(
        "Could not copy repair prompt",
      );
    });
  });
});
