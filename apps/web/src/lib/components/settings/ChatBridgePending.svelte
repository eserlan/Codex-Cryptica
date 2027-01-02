<script lang="ts">
  import { untrack } from "svelte";
  import type { ChangeReceipt } from "chat-bridge-engine";
  import {
    buildChatBridgeDiagnostics,
    type ChatBridgeDiagnosticsInput,
  } from "#lib/config/chat-bridge-diagnostics.js";
  import { chatBridgeChanges } from "#lib/stores/chat-bridge-changes.svelte.js";
  import {
    listPendingSummary,
    listRecentReceipts,
    type VaultPendingSummary,
  } from "#lib/stores/chat-bridge-receipts.js";
  import { chatBridgeStore } from "#lib/stores/chat-bridge.svelte.js";
  import { cloudBackupStore } from "#lib/stores/cloud-backup.svelte.js";
  import { vault as defaultVault } from "#lib/stores/vault.svelte.js";
  import { entityDb } from "#lib/utils/entity-db.js";

  type CloudBackupView = Pick<
    typeof cloudBackupStore,
    "status" | "autoState" | "lastPushedAt"
  >;

  let {
    vault = defaultVault,
    changes = chatBridgeChanges,
    bridge = chatBridgeStore,
    cloudBackup = cloudBackupStore,
    settings = entityDb.appSettings,
    diagnosticsInput,
    loadPendingSummary,
    loadRecentReceipts,
  }: {
    vault?: Pick<typeof defaultVault, "vaultName" | "isGuest"> &
      Partial<Pick<typeof defaultVault, "activeVaultId">>;
    changes?: Pick<typeof chatBridgeChanges, "waiting" | "problems">;
    bridge?: Pick<typeof chatBridgeStore, "state">;
    cloudBackup?: CloudBackupView;
    settings?: typeof entityDb.appSettings;
    diagnosticsInput?: Omit<
      ChatBridgeDiagnosticsInput,
      "activeVaultId" | "activeVaultName" | "sessionStatus" | "paused"
    >;
    loadPendingSummary?: () => Promise<VaultPendingSummary[]>;
    loadRecentReceipts?: (vaultId: string) => Promise<ChangeReceipt[]>;
  } = $props();

  const KIND_LABELS: Record<ChangeReceipt["kind"], string> = {
    edit: "edit",
    labels: "labels",
    aliases: "aliases",
    move: "move",
    entry: "entry",
    link: "relationship",
    relationship: "relationship change",
    "image-transfer": "image",
  };

  const AUTO_CLOUD_TEXT: Partial<Record<CloudBackupView["autoState"], string>> =
    {
      conflict: "Paused — another device updated this backup.",
      offline: "Offline — changes will sync later.",
      saving: "Saving to cloud…",
      pending: "Changes waiting to sync to cloud.",
      retrying: "Last cloud sync failed.",
    };

  function formatCloudBackup(view: CloudBackupView): string {
    if (view.status === "off") {
      return "Off — this vault is not backed up to Codex Cryptica Cloud.";
    }
    const summary =
      view.status === "error"
        ? "Last cloud sync failed."
        : (AUTO_CLOUD_TEXT[view.autoState] ??
          (view.status === "syncing"
            ? "Saving to cloud…"
            : "On — synced automatically."));
    const when = view.lastPushedAt ? new Date(view.lastPushedAt) : null;
    const lastBackup =
      when && !Number.isNaN(when.getTime())
        ? `Last backed up ${when.toLocaleString()}.`
        : "Not yet backed up.";
    return `${summary} ${lastBackup}`;
  }

  let pendingSummary = $state.raw<VaultPendingSummary[]>([]);
  let loadedReceipts = $state.raw<{
    vaultId: string;
    items: ChangeReceipt[];
  } | null>(null);
  let loadError = $state<string | null>(null);
  const activeVaultId = $derived(vault.activeVaultId ?? null);
  const visibleReceipts = $derived(
    activeVaultId && loadedReceipts?.vaultId === activeVaultId
      ? loadedReceipts.items
      : [],
  );

  $effect(() => {
    if (vault.isGuest) {
      loadedReceipts = null;
      return;
    }
    const targetVaultId = activeVaultId;
    if (
      !targetVaultId ||
      untrack(
        () =>
          loadedReceipts !== null && loadedReceipts.vaultId !== targetVaultId,
      )
    ) {
      loadedReceipts = null;
    }
    void changes.waiting;
    void changes.problems.length;
    const readSummary =
      loadPendingSummary ?? (() => listPendingSummary(settings));
    const readReceipts =
      loadRecentReceipts ?? ((id: string) => listRecentReceipts(settings, id));

    let cancelled = false;
    void (async () => {
      try {
        const [summary, receipts] = await Promise.all([
          readSummary(),
          targetVaultId ? readReceipts(targetVaultId) : Promise.resolve([]),
        ]);
        if (cancelled) return;
        pendingSummary = summary;
        loadedReceipts = targetVaultId
          ? { vaultId: targetVaultId, items: receipts }
          : null;
        loadError = null;
      } catch (error) {
        if (cancelled) return;
        loadedReceipts = null;
        if (error instanceof Error && error.name === "MissingAPIError") {
          pendingSummary = [];
          loadError = null;
          return;
        }
        loadError = "Could not load local pending changes or recent outcomes.";
      }
    })();

    return () => {
      cancelled = true;
    };
  });

  const activeSummary = $derived(
    activeVaultId
      ? pendingSummary.find((row) => row.vaultId === activeVaultId)
      : undefined,
  );
  const openWaiting = $derived(
    Math.max(changes.waiting, activeSummary?.waiting ?? 0),
  );
  const openHeld = $derived(
    Math.max(changes.problems.length, activeSummary?.held ?? 0),
  );
  const otherVaultText = $derived.by(() => {
    const others = pendingSummary.filter(
      (row) => row.vaultId !== activeVaultId,
    );
    if (others.length === 0) return "Other vaults on this device: 0 waiting.";
    const waiting = others.reduce((sum, row) => sum + row.waiting, 0);
    const held = others.reduce((sum, row) => sum + row.held, 0);
    const noun = others.length === 1 ? "vault" : "vaults";
    return `Other vaults on this device: ${waiting} waiting, ${held} held across ${others.length} ${noun}.`;
  });
  const localStatusText = $derived(
    openWaiting + openHeld === 0
      ? "All chat changes are saved to this vault on this device."
      : `${openWaiting} waiting and ${openHeld} held locally — not uploaded to Cloud backup until applied.`,
  );
  const cloudStatusText = $derived(formatCloudBackup(cloudBackup));
  const diagnostics = $derived(
    buildChatBridgeDiagnostics({
      activeVaultId,
      activeVaultName: vault.vaultName ?? null,
      sessionStatus: bridge.state.status,
      paused: Boolean(bridge.state.paused),
      ...diagnosticsInput,
    }),
  );
  const alerts = $derived(
    [
      diagnostics.mismatchWarning
        ? {
            testId: "chat-bridge-mismatch-alert",
            text: diagnostics.mismatchWarning,
          }
        : null,
      loadError ? { testId: "chat-bridge-load-error", text: loadError } : null,
    ].filter((item): item is { testId: string; text: string } => item !== null),
  );
  const diagnosticRows = $derived([
    {
      label: "Active vault",
      value: diagnostics.activeVaultName ?? "None",
      valueClass: "",
    },
    {
      label: "Active vault ID",
      value: diagnostics.activeVaultId ?? "None",
      valueClass: "break-all font-mono",
    },
    {
      label: "Environment",
      value: diagnostics.environment,
      valueClass: "font-mono",
    },
    {
      label: "Relay origin",
      value: diagnostics.relayOrigin,
      valueClass: "break-all font-mono",
    },
    {
      label: "Session status",
      value: diagnostics.sessionStatus,
      valueClass: "font-mono",
    },
  ]);
</script>

{#if !vault.isGuest}
  <section
    data-testid="chat-bridge-pending"
    aria-labelledby="chat-bridge-pending-heading"
    class="space-y-3 rounded-lg border border-chrome-border bg-chrome-surface p-4 text-sm text-chrome-text"
  >
    <h4
      id="chat-bridge-pending-heading"
      class="text-sm font-semibold text-chrome-text"
    >
      Pending changes &amp; device status
    </h4>

    {#each alerts as alert (alert.testId)}
      <div
        role="alert"
        data-testid={alert.testId}
        class="flex items-start gap-2 rounded border border-chrome-danger bg-chrome-bg p-3 text-xs text-chrome-danger"
      >
        <span
          class="icon-[lucide--shield-alert] mt-0.5 h-4 w-4 shrink-0"
          aria-hidden="true"
        ></span>
        <p>{alert.text}</p>
      </div>
    {/each}

    <div
      role="status"
      data-testid="chat-bridge-pending-summary"
      class="space-y-1 text-xs text-chrome-text"
    >
      <p>Open vault: {openWaiting} waiting, {openHeld} held.</p>
      <p class="text-chrome-muted">{otherVaultText}</p>
    </div>

    <div class="grid gap-3 sm:grid-cols-2">
      <div
        data-testid="chat-bridge-local-status"
        class="space-y-1 rounded border border-chrome-border bg-chrome-bg p-3 text-xs"
      >
        <div class="flex items-center gap-1.5 font-semibold text-chrome-text">
          <span
            class="icon-[lucide--hard-drive] h-4 w-4 shrink-0"
            aria-hidden="true"
          ></span>
          <span>Saved on this device</span>
        </div>
        <p class="text-chrome-muted">{localStatusText}</p>
      </div>

      <div
        data-testid="chat-bridge-cloud-status"
        class="space-y-1 rounded border border-chrome-border bg-chrome-bg p-3 text-xs"
      >
        <div class="flex items-center gap-1.5 font-semibold text-chrome-text">
          <span class="icon-[lucide--cloud] h-4 w-4 shrink-0" aria-hidden="true"
          ></span>
          <span>Cloud backup</span>
        </div>
        <p class="text-chrome-muted">{cloudStatusText}</p>
      </div>
    </div>

    {#if visibleReceipts.length > 0}
      <div class="space-y-1.5">
        <p class="text-xs font-semibold text-chrome-text">
          Recent chat-change outcomes
        </p>
        <ul
          data-testid="chat-bridge-recent-outcomes"
          class="space-y-1 text-xs text-chrome-muted"
        >
          {#each visibleReceipts as receipt, index (`${receipt.requestId}:${receipt.at}:${index}`)}
            <li
              class="flex flex-wrap items-center justify-between gap-2 rounded border border-chrome-border bg-chrome-bg px-2.5 py-1.5"
            >
              <span class="font-mono text-chrome-text">{receipt.requestId}</span
              >
              <span>
                {KIND_LABELS[receipt.kind]} · {receipt.outcome} · {new Date(
                  receipt.at,
                ).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    <details data-testid="chat-bridge-diagnostics">
      <summary
        class="flex min-h-11 cursor-pointer items-center gap-2 py-2 text-xs font-semibold text-chrome-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
      >
        <span
          class="icon-[lucide--activity] h-4 w-4 shrink-0"
          aria-hidden="true"
        ></span>
        <span>Connection diagnostics</span>
      </summary>
      <dl
        class="mt-1 space-y-1.5 rounded border border-chrome-border bg-chrome-bg p-3 text-xs text-chrome-text"
      >
        {#each diagnosticRows as row (row.label)}
          <div class="flex flex-wrap justify-between gap-2">
            <dt class="text-chrome-muted">{row.label}</dt>
            <dd class={row.valueClass}>{row.value}</dd>
          </div>
        {/each}
      </dl>
    </details>
  </section>
{/if}
