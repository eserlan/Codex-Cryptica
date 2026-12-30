/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import type { ClientConnectionRecord, VaultGrantRecord } from "schema";
import { describe, expect, it, vi } from "vitest";
import ChatBridgeAddVaultDialog from "./ChatBridgeAddVaultDialog.svelte";
import ChatBridgeConnections from "./ChatBridgeConnections.svelte";

const CONN_ID = "conn-1";
const NOW = Date.now();

function makeConnections(): {
  connections: ClientConnectionRecord[];
  grants: VaultGrantRecord[];
} {
  return {
    connections: [
      {
        connectionId: CONN_ID,
        sessionKey: `${CONN_ID}.${"a".repeat(64)}`,
        clientId: "client-1",
        clientName: "ChatGPT",
        oauthScopeCeiling: "read_write",
        createdAt: NOW - 10_000,
        expiresAt: NOW + 86_400_000,
        version: 1,
      },
    ],
    grants: [
      {
        grantId: "grant-a",
        connectionId: CONN_ID,
        vaultId: "vault-a",
        scope: "read",
        createdAt: NOW - 10_000,
        updatedAt: NOW - 10_000,
        expiresAt: NOW + 86_400_000,
        consentVersion: 1,
        imagesConsented: true,
        version: 1,
      },
      {
        grantId: "grant-b",
        connectionId: CONN_ID,
        vaultId: "vault-b",
        scope: "read_write",
        createdAt: NOW - 5_000,
        updatedAt: NOW - 5_000,
        expiresAt: NOW + 86_400_000,
        consentVersion: 1,
        imagesConsented: true,
        version: 1,
      },
    ],
  };
}

function setup({
  multiVaultEnabled = true,
  corrupt = false,
}: { multiVaultEnabled?: boolean; corrupt?: boolean } = {}) {
  const { connections, grants } = makeConnections();
  const grantsStore = {
    activeConnections: corrupt ? [] : connections,
    corrupt,
    syncError: null,
    grantsForConnection: (id: string) =>
      corrupt ? [] : grants.filter((g) => g.connectionId === id),
    addGrant: vi.fn(async () => null),
    updateGrantScope: vi.fn(async () => null),
    revokeGrant: vi.fn(async () => null),
    disconnectConnection: vi.fn(async () => null),
    resetCorruptRegistry: vi.fn(async () => {}),
  };
  const vaults = {
    availableVaults: [
      { id: "vault-a", name: "Dalespire" },
      { id: "vault-b", name: "Saltmarsh" },
      { id: "vault-c", name: "Irondeep" },
    ] as never,
  };
  const onDisconnectConnection = vi.fn();
  render(ChatBridgeConnections, {
    props: {
      grantsStore,
      vaults,
      multiVaultEnabled,
      onDisconnectConnection,
    },
  });
  return { grantsStore, onDisconnectConnection };
}

describe("ChatBridgeConnections", () => {
  it("renders connections, vault grants, scope toggles, per-grant revoke, and connection disconnect", async () => {
    const { grantsStore, onDisconnectConnection } = setup({
      multiVaultEnabled: true,
    });

    expect(screen.getByText("ChatGPT")).toBeTruthy();
    expect(screen.getByText("Dalespire")).toBeTruthy();
    expect(screen.getByText("Saltmarsh")).toBeTruthy();

    const scopeSelect = screen.getByLabelText(
      "Access level for Dalespire",
    ) as HTMLSelectElement;
    expect(scopeSelect.value).toBe("read");
    await fireEvent.change(scopeSelect, { target: { value: "read_write" } });
    expect(grantsStore.updateGrantScope).toHaveBeenCalledWith(
      "grant-a",
      "read_write",
      1,
    );

    const revokeButtons = screen.getAllByRole("button", { name: "Revoke" });
    await fireEvent.click(revokeButtons[0]);
    expect(grantsStore.revokeGrant).toHaveBeenCalledWith(
      "grant-a",
      "user_revoked",
    );

    await fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(grantsStore.disconnectConnection).toHaveBeenCalledWith(
      CONN_ID,
      "connection_disconnected",
    );
    expect(onDisconnectConnection).toHaveBeenCalledWith(CONN_ID);
  });

  it("hides Add vault button when multiVaultEnabled is false", () => {
    setup({ multiVaultEnabled: false });
    expect(screen.queryByRole("button", { name: "Add vault" })).toBeNull();
  });

  it("opens Add vault dialog with read-only default and never focuses submit button", async () => {
    const { grantsStore } = setup({ multiVaultEnabled: true });

    await fireEvent.click(screen.getByRole("button", { name: "Add vault" }));

    const heading = screen.getByRole("heading", {
      name: "Authorise another vault",
    });
    expect(document.activeElement).toBe(heading);

    const submit = screen.getByRole("button", {
      name: "Authorise vault",
    }) as HTMLButtonElement;
    expect(document.activeElement).not.toBe(submit);

    const readRadio = screen.getByRole("radio", {
      name: /Read only/,
    }) as HTMLInputElement;
    const rwRadio = screen.getByRole("radio", {
      name: /Read & write/,
    }) as HTMLInputElement;
    expect(readRadio.checked).toBe(true);
    expect(rwRadio.checked).toBe(false);

    // Only ungranted vault-c (Irondeep) is offered
    const vaultSelect = screen.getByLabelText("Vault") as HTMLSelectElement;
    expect(
      [...vaultSelect.options].map((option) => option.textContent),
    ).toEqual(["Irondeep"]);

    await fireEvent.click(submit);
    expect(grantsStore.addGrant).toHaveBeenCalledWith({
      connectionId: CONN_ID,
      vaultId: "vault-c",
      scope: "read",
      consentVersion: 1,
      imagesConsented: true,
    });
  });

  it("refuses authorisation inside an iframe", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(ChatBridgeAddVaultDialog, {
      props: {
        clientName: "ChatGPT",
        oauthScopeCeiling: "read_write",
        availableVaults: [{ id: "vault-c", name: "Irondeep" }],
        isFramed: true,
        onConfirm,
        onCancel,
      },
    });

    expect(screen.getByRole("alert").textContent).toContain("own tab");
    expect(
      screen.queryByRole("button", { name: "Authorise vault" }),
    ).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows fail-closed alert and reset button when registry is corrupt", async () => {
    const { grantsStore } = setup({ corrupt: true });
    expect(screen.getByRole("alert").textContent).toContain(
      "could not be verified",
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Reset & disconnect all" }),
    );
    expect(grantsStore.resetCorruptRegistry).toHaveBeenCalledOnce();
  });
});
