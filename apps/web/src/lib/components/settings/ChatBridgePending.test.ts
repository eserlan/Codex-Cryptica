/** @vitest-environment jsdom */

import { render, screen, waitFor } from "@testing-library/svelte";
import type { BridgeState, ChangeReceipt } from "chat-bridge-engine";
import { describe, expect, it, vi } from "vitest";
import ChatBridgePending from "./ChatBridgePending.svelte";

const BASE_BRIDGE_STATE: BridgeState = {
  status: "paired",
  grant: { vaultId: "vault-open", expiresAt: Date.now() + 60_000 },
  pairingCode: "secret-pairing-code-999",
  codeExpiresAt: Date.now() + 60_000,
  client: "ChatGPT",
  canWrite: true,
  paused: false,
  endReason: null,
};

function renderPending(
  overrides: {
    isGuest?: boolean;
    activeVaultId?: string | null;
    vaultName?: string;
    waiting?: number;
    problemsCount?: number;
    sessionStatus?: BridgeState["status"];
    paused?: boolean;
    cloudStatus?: "off" | "idle" | "syncing" | "error";
    cloudAutoState?:
      | "idle"
      | "pending"
      | "saving"
      | "saved"
      | "offline"
      | "retrying"
      | "conflict";
    lastPushedAt?: string | null;
    pendingSummary?: Array<{ vaultId: string; waiting: number; held: number }>;
    recentReceipts?: ChangeReceipt[];
    diagnosticsInput?: {
      isDev?: boolean;
      isStagingEnv?: boolean;
      relayOverrideUrl?: string | null;
      location?: { hostname: string; pathname: string };
    };
    loadPendingSummary?: () => Promise<
      Array<{ vaultId: string; waiting: number; held: number }>
    >;
    loadRecentReceipts?: (vaultId: string) => Promise<ChangeReceipt[]>;
  } = {},
) {
  const {
    isGuest = false,
    activeVaultId = "vault-open",
    vaultName = "Dalespire",
    waiting = 0,
    problemsCount = 0,
    sessionStatus = "paired",
    paused = false,
    cloudStatus = "off",
    cloudAutoState = "idle",
    lastPushedAt = null,
    pendingSummary = [],
    recentReceipts = [],
    diagnosticsInput = {
      isDev: false,
      isStagingEnv: false,
      relayOverrideUrl: null,
      location: { hostname: "codexcryptica.com", pathname: "/app" },
    },
    loadPendingSummary = vi.fn(async () => pendingSummary),
    loadRecentReceipts = vi.fn(async () => recentReceipts),
  } = overrides;

  const problems = Array.from({ length: problemsCount }, (_, i) => ({
    kind: "entry" as const,
    requestId: `prob-${i}`,
    payload: "",
    title: "Hidden Entry",
    problem: "ended",
    id: `entry-${i}`,
    command: {
      name: "create_entity" as const,
      requestId: `prob-${i}`,
      title: "Hidden Entry",
    },
  }));

  return render(ChatBridgePending, {
    props: {
      vault: { activeVaultId, vaultName, isGuest },
      changes: { waiting, problems },
      bridge: {
        state: { ...BASE_BRIDGE_STATE, status: sessionStatus, paused },
      },
      cloudBackup: {
        status: cloudStatus,
        autoState: cloudAutoState,
        lastPushedAt,
      },
      diagnosticsInput,
      loadPendingSummary,
      loadRecentReceipts,
    },
  });
}

describe("ChatBridgePending", () => {
  it("is hidden for guests", () => {
    renderPending({ isGuest: true, waiting: 2 });
    expect(screen.queryByTestId("chat-bridge-pending")).toBeNull();
  });

  it("shows open-vault counts and other-vault pending counts without leaking closed-vault titles or ids", async () => {
    const { container } = renderPending({
      activeVaultId: "vault-open",
      vaultName: "Dalespire",
      waiting: 2,
      problemsCount: 1,
      pendingSummary: [
        { vaultId: "vault-open", waiting: 2, held: 1 },
        { vaultId: "vault-secret-closed-name", waiting: 3, held: 1 },
        { vaultId: "vault-another-closed", waiting: 1, held: 0 },
      ],
    });

    await waitFor(() => {
      const statusText = (
        screen.getByTestId("chat-bridge-pending-summary").textContent ?? ""
      ).replace(/\s+/g, " ");
      expect(statusText).toContain("Open vault: 2 waiting, 1 held.");
      expect(statusText).toContain(
        "Other vaults on this device: 4 waiting, 1 held across 2 vaults.",
      );
    });

    expect(container.textContent).not.toContain("vault-secret-closed-name");
    expect(container.textContent).not.toContain("vault-another-closed");
    expect(container.textContent).not.toContain("secret-pairing-code-999");
  });

  it("renders recent requestId outcomes without secrets or entity titles", async () => {
    const hash = "b".repeat(64);
    const { container } = renderPending({
      recentReceipts: [
        {
          requestId: "req-applied-1",
          payloadHash: hash,
          kind: "edit",
          outcome: "applied",
          at: 1_700_000_000_000,
          grantId: "grant-secret-id",
        },
        {
          requestId: "req-conflict-2",
          payloadHash: hash,
          kind: "labels",
          outcome: "conflicted",
          at: 1_700_000_010_000,
        },
      ],
    });

    await waitFor(() => {
      const list = screen.getByTestId("chat-bridge-recent-outcomes");
      expect(list.textContent).toContain("req-applied-1");
      expect(list.textContent).toContain("applied");
      expect(list.textContent).toContain("req-conflict-2");
      expect(list.textContent).toContain("conflicted");
    });

    expect(container.textContent).not.toContain("grant-secret-id");
    expect(container.textContent).not.toContain(hash);
  });

  it("separates Saved on this device from Cloud backup status", async () => {
    renderPending({
      waiting: 1,
      cloudStatus: "idle",
      cloudAutoState: "saved",
      lastPushedAt: "2027-01-01T12:00:00.000Z",
    });

    await waitFor(() => {
      const localText = (
        screen.getByTestId("chat-bridge-local-status").textContent ?? ""
      ).replace(/\s+/g, " ");
      const cloudText = (
        screen.getByTestId("chat-bridge-cloud-status").textContent ?? ""
      ).replace(/\s+/g, " ");
      expect(localText).toContain("Saved on this device");
      expect(localText).toContain("1 waiting");
      expect(localText).toContain("not uploaded to Cloud backup");
      expect(cloudText).toContain("Cloud backup");
      expect(cloudText).toContain("On");
      expect(cloudText).toContain("Last backed up");
    });
  });

  it("shows non-secret connection diagnostics and surfaces a role=alert warning on relay mismatch", async () => {
    const { container } = renderPending({
      activeVaultId: "vault-open",
      vaultName: "Dalespire",
      sessionStatus: "paired",
      diagnosticsInput: {
        isDev: false,
        isStagingEnv: false,
        relayOverrideUrl: "https://cc-mcp-staging.espen-erlandsen.workers.dev",
        location: { hostname: "codexcryptica.com", pathname: "/app" },
      },
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("production");
    expect(alert.textContent).toContain(
      "https://cc-mcp-staging.espen-erlandsen.workers.dev",
    );

    const diagnostics = screen.getByTestId("chat-bridge-diagnostics");
    expect(diagnostics.textContent).toContain("Dalespire");
    expect(diagnostics.textContent).toContain("vault-open");
    expect(diagnostics.textContent).toContain("production");
    expect(diagnostics.textContent).toContain(
      "https://cc-mcp-staging.espen-erlandsen.workers.dev",
    );
    expect(diagnostics.textContent).toContain("paired");
    expect(container.textContent).not.toContain("secret-pairing-code-999");
  });

  it("surfaces a role=alert notice when reading local pending status fails", async () => {
    renderPending({
      loadPendingSummary: vi.fn(async () => {
        throw new Error("IDB read failed");
      }),
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Could not load local pending changes");
  });

  it("clears Vault A receipts when switching to Vault B and listRecentReceipts rejects", async () => {
    const hash = "a".repeat(64);
    const loadRecentReceipts = vi.fn(async (vaultId: string) => {
      if (vaultId === "vault-a") {
        return [
          {
            requestId: "req-vault-a-1",
            payloadHash: hash,
            kind: "edit" as const,
            outcome: "applied" as const,
            at: 1_700_000_000_000,
          },
          {
            requestId: "req-vault-a-2",
            payloadHash: hash,
            kind: "labels" as const,
            outcome: "conflicted" as const,
            at: 1_700_000_010_000,
          },
        ];
      }
      throw new Error("IDB read failed for Vault B");
    });

    const { container, rerender } = renderPending({
      activeVaultId: "vault-a",
      vaultName: "Dalespire",
      loadRecentReceipts,
    });

    await waitFor(() => {
      const list = screen.getByTestId("chat-bridge-recent-outcomes");
      expect(list.textContent).toContain("req-vault-a-1");
      expect(list.textContent).toContain("applied");
      expect(list.textContent).toContain("req-vault-a-2");
      expect(list.textContent).toContain("conflicted");
    });

    await rerender({
      vault: {
        activeVaultId: "vault-b",
        vaultName: "Irondeep",
        isGuest: false,
      },
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "Could not load local pending changes or recent outcomes.",
    );
    expect(screen.queryByTestId("chat-bridge-recent-outcomes")).toBeNull();
    expect(container.textContent).not.toContain("req-vault-a-1");
    expect(container.textContent).not.toContain("req-vault-a-2");
    expect(container.textContent).not.toContain("applied");
    expect(container.textContent).not.toContain("conflicted");
  });
});
