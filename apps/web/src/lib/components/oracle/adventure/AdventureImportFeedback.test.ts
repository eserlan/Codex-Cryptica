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
import AdventureImportFeedback from "./AdventureImportFeedback.svelte";

afterEach(() => cleanup());

describe("AdventureImportFeedback", () => {
  it("renders Copy repair prompt inside the error alert only when repairPrompt is provided", async () => {
    const report = preflightAdventureJson("{bad");
    const prompt = buildAdventureRepairPrompt(report)!;
    const copyToClipboard = vi.fn(async () => true);

    const { rerender } = render(AdventureImportFeedback, {
      props: {
        importing: false,
        importError: "Adventure JSON could not be parsed.",
        importValidationErrors: [{ code: "INVALID_JSON", message: "Bad JSON" }],
        repairPrompt: prompt,
        copyToClipboard,
      },
    });

    expect(screen.getByRole("alert")).toBeTruthy();
    await fireEvent.click(
      screen.getByRole("button", { name: "Copy repair prompt" }),
    );
    expect(copyToClipboard).toHaveBeenCalledWith(prompt);
    await waitFor(() => {
      expect(
        screen.getByTestId("adventure-repair-prompt-status").textContent,
      ).toContain("Repair prompt copied to clipboard.");
    });

    await rerender({
      importing: false,
      importError: "Converted adventure failed Adventure JSON validation.",
      importValidationErrors: [
        {
          code: "SCHEMA_VALIDATION_ERROR",
          message: "Invalid converted output",
        },
      ],
      repairPrompt: null,
      copyToClipboard,
    });
    expect(screen.queryByTestId("adventure-copy-repair-prompt")).toBeNull();
  });
});
