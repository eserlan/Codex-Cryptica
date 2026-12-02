/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

vi.mock("#lib/services/publishing/PublishingService.svelte.js", () => ({
  publishingService: {
    getPublishPreview: vi.fn().mockResolvedValue({
      included: {
        entityCount: 1,
        relationshipCount: 0,
        mapCount: 0,
        canvasCount: 0,
        assetCount: 0,
      },
      excluded: {
        entityCount: 0,
        relationshipCount: 0,
        mapCount: 0,
        canvasCount: 0,
      },
    }),
  },
}));

import PublishPreviewModal from "./PublishPreviewModal.svelte";

function setup() {
  render(PublishPreviewModal, {
    show: true,
    vaultId: "vault-1",
    onConfirm: vi.fn(),
  });
}

describe("PublishPreviewModal accessibility", () => {
  it("uses its heading as the dialog's accessible name", () => {
    setup();

    expect(
      screen.getByRole("dialog", { name: "Publish Guest Snapshot" }),
    ).toBeTruthy();
  });
});
