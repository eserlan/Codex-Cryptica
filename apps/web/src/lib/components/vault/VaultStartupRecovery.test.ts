import { render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import VaultStartupRecovery from "./VaultStartupRecovery.svelte";

describe("VaultStartupRecovery", () => {
  it("renders truthful non-destructive recovery copy without claiming files are untouched", () => {
    render(VaultStartupRecovery, {
      props: {
        mode: "vault-stalled",
        area: "graph",
        phase: "vault_load",
        onRetry: vi.fn(),
      },
    });

    expect(
      screen.getByText(
        /Retry does not clear your browser's stored vault data\. An operation may still be running\./i,
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText(/Your local vault files have not been modified/i),
    ).toBeNull();
  });
});
