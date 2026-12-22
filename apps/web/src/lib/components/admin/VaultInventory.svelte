<script lang="ts">
  /**
   * Operator console at `/admin/vaults` (spec 162 FR-024, extended by
   * docs/plans/admin-world-console.mini-spec.md): private Cloud Backups,
   * published worlds, copyright reports and the audit log.
   *
   * The admin token lives in component state only and is never written to
   * storage. The token alone never reads a private backup's content: that
   * needs the owner's vault key, entered in the backup panel.
   */
  import { beforeNavigate } from "$app/navigation";
  import AdminAuditLog from "./AdminAuditLog.svelte";
  import ArtworkCuration from "./ArtworkCuration.svelte";
  import BackupDetailPanel from "./BackupDetailPanel.svelte";
  import PublishedWorldPanel from "./PublishedWorldPanel.svelte";
  import ReportsInbox from "./ReportsInbox.svelte";
  import RuntimeConfigView from "./RuntimeConfigView.svelte";
  import SharedResultsView from "./SharedResultsView.svelte";
  import VaultInventoryTable from "./VaultInventoryTable.svelte";
  import {
    AdminConsoleService,
    type SuspensionMode,
  } from "#lib/services/admin/admin-console.js";
  import { AdminSharesService } from "#lib/services/admin/admin-shares.js";
  import { ArtworkAliasesService } from "#lib/services/admin/artwork-aliases.js";
  import { ArtworkCatalogueService } from "#lib/services/admin/artwork-catalogue.js";
  import { ArtworkGapsService } from "#lib/services/admin/artwork-gaps.js";
  import { ArtworkStudioService } from "#lib/services/admin/artwork-studio.js";
  import { RuntimeConfigService } from "#lib/services/admin/runtime-config.js";
  import {
    VaultInventoryError,
    VaultInventoryService,
    formatMegabytes,
    summarise,
    type VaultInventoryKind,
    type VaultInventoryRow,
  } from "#lib/services/admin/vault-inventory.js";

  let {
    service = new VaultInventoryService(),
    consoleService = new AdminConsoleService(),
    sharesService = new AdminSharesService(),
    gapsService = new ArtworkGapsService(),
    catalogueService = new ArtworkCatalogueService(),
    studioService = new ArtworkStudioService(),
    aliasesService = new ArtworkAliasesService(),
    configService = new RuntimeConfigService(),
  }: {
    service?: VaultInventoryService;
    consoleService?: AdminConsoleService;
    sharesService?: AdminSharesService;
    gapsService?: ArtworkGapsService;
    catalogueService?: ArtworkCatalogueService;
    studioService?: ArtworkStudioService;
    aliasesService?: ArtworkAliasesService;
    configService?: RuntimeConfigService;
  } = $props();

  type Tab =
    | VaultInventoryKind
    | "shares"
    | "reports"
    | "artwork"
    | "flags"
    | "log";

  const tabs: { id: Tab; label: string; icon: string }[] = [
    {
      id: "backups",
      label: "Cloud Backups",
      icon: "icon-[lucide--hard-drive]",
    },
    { id: "published", label: "Published", icon: "icon-[lucide--globe]" },
    {
      id: "shares",
      label: "Shared Results",
      icon: "icon-[lucide--share-2]",
    },
    { id: "reports", label: "Reports", icon: "icon-[lucide--flag]" },
    { id: "artwork", label: "Artwork", icon: "icon-[lucide--image]" },
    { id: "flags", label: "Flags", icon: "icon-[lucide--toggle-right]" },
    { id: "log", label: "Log", icon: "icon-[lucide--scroll-text]" },
  ];

  let token = $state("");
  let activeToken = $state("");
  let loading = $state(false);
  let error = $state("");
  let loaded = $state(false);
  let activeTab = $state<Tab>("backups");
  let rows = $state<Record<VaultInventoryKind, VaultInventoryRow[]>>({
    backups: [],
    published: [],
  });
  let selected = $state<VaultInventoryRow | null>(null);
  let panelBusy = $state(false);
  let notice = $state("");

  const LEAVE_NOTICE = "Finish the pending action before leaving this page.";

  beforeNavigate((navigation) => {
    if (!panelBusy) return;
    notice = LEAVE_NOTICE;
    navigation.cancel();
  });

  function setPanelBusy(busy: boolean) {
    panelBusy = busy;
    // The "finish first" notice is stale once the action settles.
    if (!busy && notice === LEAVE_NOTICE) notice = "";
  }

  const inventoryTab = $derived(
    activeTab === "backups" || activeTab === "published" ? activeTab : null,
  );
  const totals = $derived(summarise(inventoryTab ? rows[inventoryTab] : []));

  async function load() {
    const secret = token.trim();
    if (!secret || loading || panelBusy) return;
    loading = true;
    error = "";
    loaded = false;
    selected = null;
    rows = { backups: [], published: [] };
    try {
      await Promise.all(
        (["backups", "published"] as const).map((kind) =>
          service.fetchAll(kind, secret, (page) => (rows[kind] = page)),
        ),
      );
      activeToken = secret;
      loaded = true;
    } catch (cause) {
      error =
        cause instanceof VaultInventoryError
          ? cause.message
          : "Could not load the inventory.";
    } finally {
      loading = false;
    }
  }

  function switchTab(tab: Tab) {
    if (panelBusy) return;
    activeTab = tab;
    selected = null;
    notice = "";
  }

  function tabLabel(tab: (typeof tabs)[number]) {
    return tab.id === "backups" || tab.id === "published"
      ? `${tab.label} (${rows[tab.id].length})`
      : tab.label;
  }

  function removeRow(kind: VaultInventoryKind, id: string, audited: boolean) {
    rows[kind] = rows[kind].filter((row) => row.id !== id);
    selected = null;
    notice = audited
      ? "Deleted."
      : "Deleted, but the audit log could not record it.";
  }

  function setSuspension(id: string, mode: SuspensionMode | null) {
    rows.published = rows.published.map((row) =>
      row.id === id ? { ...row, suspension: mode } : row,
    );
  }

  function openWorld(publishId: string) {
    if (panelBusy) return;
    activeTab = "published";
    notice = "";
    selected = rows.published.find((row) => row.id === publishId) ?? {
      id: publishId,
      title: publishId,
      sizeBytes: 0,
      entityCount: null,
      createdAt: null,
      lastActiveAt: null,
    };
  }
</script>

{#snippet tokenForm()}
  <form
    class="flex max-w-md gap-2"
    onsubmit={(event) => {
      event.preventDefault();
      void load();
    }}
  >
    <input
      type="password"
      bind:value={token}
      placeholder="Admin token"
      aria-label="Admin token"
      autocomplete="off"
      class="flex-1 rounded border border-theme-text bg-theme-bg px-3 py-2 text-theme-text placeholder:text-theme-text focus:border-theme-primary focus:outline-none"
    />
    <button
      type="submit"
      disabled={loading || panelBusy || !token.trim()}
      class="rounded bg-theme-primary px-4 py-2 font-bold text-theme-on-primary disabled:cursor-not-allowed"
    >
      {loading ? "Loading…" : "Load"}
    </button>
  </form>
{/snippet}

{#snippet tabBar()}
  <div class="mt-8 flex gap-1 border-b border-theme-border">
    {#each tabs as tab (tab.id)}
      {@const active = activeTab === tab.id}
      <button
        type="button"
        disabled={panelBusy}
        aria-pressed={active}
        aria-label={tabLabel(tab)}
        title={tab.label}
        class="-mb-px inline-flex items-center gap-1 border-b-2 px-3 py-2 font-bold {active
          ? 'border-theme-primary text-theme-text'
          : 'border-transparent text-theme-text hover:underline'}"
        onclick={() => switchTab(tab.id)}
      >
        <span class="{tab.icon} h-4 w-4" aria-hidden="true"></span>
        {#if tab.id === "backups" || tab.id === "published"}
          <span class="text-xs">{rows[tab.id].length}</span>
        {/if}
      </button>
    {/each}
  </div>
{/snippet}

{#snippet panel(kind: VaultInventoryKind, row: VaultInventoryRow)}
  {#key row.id}
    {#if kind === "backups"}
      <BackupDetailPanel
        service={consoleService}
        token={activeToken}
        {row}
        onclose={() => {
          if (!panelBusy) selected = null;
        }}
        onbusychange={setPanelBusy}
        ondeleted={(id, auditFailed) => removeRow("backups", id, !auditFailed)}
      />
    {:else}
      <PublishedWorldPanel
        service={consoleService}
        token={activeToken}
        {row}
        onclose={() => {
          if (!panelBusy) selected = null;
        }}
        onbusychange={setPanelBusy}
        onsuspension={setSuspension}
        ondeleted={(id, auditFailed) =>
          removeRow("published", id, !auditFailed)}
      />
    {/if}
  {/key}
{/snippet}

{#snippet inventory(kind: VaultInventoryKind)}
  <p class="mt-3 text-xs text-theme-text" data-testid="inventory-summary">
    {totals.count} vaults · {formatMegabytes(totals.totalBytes)} · {totals.totalEntities}
    entities{loading ? " · loading…" : ""}
  </p>
  {#if notice}
    <p class="mt-2 text-theme-text" role="status">{notice}</p>
  {/if}
  {#if selected}
    {@render panel(kind, selected)}
  {/if}
  {#if rows[kind].length === 0 && !loading}
    <p class="mt-6 text-theme-text">Nothing stored here yet.</p>
  {:else}
    <VaultInventoryTable
      rows={rows[kind]}
      showStatus={kind === "published"}
      selectedId={selected?.id ?? null}
      onselect={(row) => {
        if (panelBusy) return;
        notice = "";
        selected = row;
      }}
    />
  {/if}
{/snippet}

{#snippet activeSection()}
  {#if inventoryTab}
    {@render inventory(inventoryTab)}
  {:else if loaded && activeTab === "shares"}
    <SharedResultsView
      service={sharesService}
      token={activeToken}
      onbusychange={setPanelBusy}
    />
  {:else if loaded && activeTab === "reports"}
    {#if notice}
      <p class="mt-2 text-theme-text" role="status">{notice}</p>
    {/if}
    <ReportsInbox
      service={consoleService}
      token={activeToken}
      onopenworld={openWorld}
      onbusychange={setPanelBusy}
    />
  {:else if loaded && activeTab === "artwork"}
    <ArtworkCuration
      {gapsService}
      {catalogueService}
      {studioService}
      {aliasesService}
      token={activeToken}
    />
  {:else if loaded && activeTab === "flags"}
    <RuntimeConfigView
      service={configService}
      token={activeToken}
      onbusychange={setPanelBusy}
    />
  {:else if loaded && activeTab === "log"}
    <AdminAuditLog service={consoleService} token={activeToken} />
  {/if}
{/snippet}

<div class="mx-auto max-w-5xl px-4 py-12 font-mono text-sm text-theme-text">
  <h1 class="mb-1 text-lg font-bold tracking-wide">Vault Inventory</h1>
  <p class="mb-6 text-xs text-theme-text">
    What is stored in R2: titles, sizes, entity counts and last activity.
    Private backup contents open only with the owner's vault key. Users are told
    about this list on the Cloud Backup consent screen. See
    <code>docs/deployment/cloud-backup-support-access.md</code>.
  </p>

  {@render tokenForm()}

  {#if error}
    <p class="mt-4 text-theme-text" role="alert" data-testid="inventory-error">
      {error}
    </p>
  {/if}

  {#if loaded || loading}
    {@render tabBar()}
    {@render activeSection()}
  {/if}
</div>
