<script lang="ts">
  import LoadMore from "./LoadMore.svelte";
  /**
   * Copyright reports, newest first. The reporter's contact details appear
   * only when a report is expanded. Resolving never changes the report.
   */
  import {
    AdminConsoleError,
    type AdminConsoleService,
    type AdminReport,
  } from "#lib/services/admin/admin-console.js";

  let {
    service,
    token,
    onopenworld,
    onbusychange,
  }: {
    service: AdminConsoleService;
    token: string;
    onopenworld: (publishId: string) => void;
    onbusychange?: (busy: boolean) => void;
  } = $props();

  let reports = $state<AdminReport[]>([]);
  let cursor = $state<string | null>(null);
  let indexing = $state(false);
  let loading = $state(false);
  let error = $state("");
  let expanded = $state<string | null>(null);
  let busyId = $state<string | null>(null);
  let confirming = $state<string | null>(null);
  let auditWarning = $state(false);

  async function load(next: string | null) {
    loading = true;
    error = "";
    try {
      const page = await service.listReports(token, next);
      if (next) {
        // A report already shown is never listed twice.
        const seen = new Set(reports.map((report) => report.reportId));
        reports = [
          ...reports,
          ...page.reports.filter((report) => !seen.has(report.reportId)),
        ];
      } else {
        reports = page.reports;
      }
      cursor = page.cursor;
      indexing = page.indexing === true;
    } catch (cause) {
      error =
        cause instanceof AdminConsoleError
          ? cause.message
          : "Could not load reports.";
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void load(null);
  });

  async function toggle(report: AdminReport) {
    if (busyId) return;
    const status = report.status === "resolved" ? "open" : "resolved";
    busyId = report.reportId;
    onbusychange?.(true);
    error = "";
    try {
      const result = await service.setReportStatus(
        token,
        report.reportId,
        status,
      );
      report.status = result.status;
      auditWarning = result.auditFailed === true;
      confirming = null;
    } catch (cause) {
      error =
        cause instanceof AdminConsoleError
          ? cause.message
          : "Could not update the report.";
    } finally {
      busyId = null;
      onbusychange?.(false);
    }
  }
</script>

{#snippet reportBody(report: AdminReport)}
  <dl class="mt-2 grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-xs">
    <dt class="text-theme-text">Reported URL</dt>
    <dd class="break-all">{report.vaultUrl}</dd>
    <dt class="text-theme-text">Rights holder</dt>
    <dd>{report.rightsHolder ?? "—"}</dd>
    <dt class="text-theme-text">Contact</dt>
    <dd class="break-all">{report.reporterContact}</dd>
    <dt class="text-theme-text">Material</dt>
    <dd class="whitespace-pre-line">{report.material ?? "—"}</dd>
    <dt class="text-theme-text">Details</dt>
    <dd class="whitespace-pre-line">{report.details ?? "—"}</dd>
  </dl>
{/snippet}

{#snippet reportRow(report: AdminReport)}
  {@const open = expanded === report.reportId}
  <li class="border-b border-theme-border/40 py-2" data-testid="report-row">
    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-expanded={open}
        class="inline-flex items-center gap-1 font-bold hover:underline"
        onclick={() => (expanded = open ? null : report.reportId)}
      >
        <span
          class="{open
            ? 'icon-[lucide--chevron-down]'
            : 'icon-[lucide--chevron-right]'} h-3 w-3"
          aria-hidden="true"
        ></span>
        {report.receivedAt.slice(0, 16).replace("T", " ")}
      </button>
      <span
        class={report.status === "resolved"
          ? "text-theme-text"
          : "font-bold text-theme-text"}
      >
        {report.status === "resolved" ? "Resolved" : "Open"}
      </span>
      <span class="text-xs text-theme-text">{report.vaultState}</span>
      {#if report.publishId}
        <button
          type="button"
          class="text-xs text-theme-text underline"
          onclick={() => onopenworld(report.publishId!)}
        >
          Open world
        </button>
      {/if}
      <button
        type="button"
        disabled={busyId === report.reportId}
        class="ml-auto rounded border border-theme-text px-2 py-0.5 text-xs hover:underline disabled:cursor-not-allowed disabled:border-dashed"
        onclick={() => (confirming = report.reportId)}
      >
        {report.status === "resolved" ? "Reopen" : "Mark resolved"}
      </button>
    </div>
    {#if confirming === report.reportId}
      <div
        class="mt-2 flex items-center gap-2"
        data-testid="report-confirmation"
      >
        <span class="text-xs">Change this report's status?</span>
        <button
          type="button"
          disabled={busyId === report.reportId}
          class="rounded border border-theme-text px-2 py-0.5 text-xs hover:underline disabled:cursor-not-allowed"
          onclick={() => toggle(report)}
        >
          Confirm
        </button>
        <button
          type="button"
          disabled={busyId === report.reportId}
          class="rounded px-2 py-0.5 text-xs text-theme-text hover:underline"
          onclick={() => (confirming = null)}
        >
          Cancel
        </button>
      </div>
    {/if}
    {#if open}
      {@render reportBody(report)}
    {/if}
  </li>
{/snippet}

<div class="mt-3" data-testid="reports-inbox">
  {#if error}
    <p class="text-theme-text" role="alert">{error}</p>
  {/if}
  {#if auditWarning}
    <p class="inline-flex items-center gap-1" role="status">
      <span class="icon-[lucide--triangle-alert] h-4 w-4" aria-hidden="true"
      ></span>
      Done, but the audit log could not record it.
    </p>
  {/if}
  {#if indexing}
    <p class="mt-2 text-xs text-theme-text" role="status">
      Indexing older reports… load more to continue.
    </p>
  {/if}
  {#if reports.length === 0 && !loading && !error && !indexing}
    <p class="mt-3 text-theme-text">No reports.</p>
  {/if}
  <ul>
    {#each reports as report (report.reportId)}
      {@render reportRow(report)}
    {/each}
  </ul>
  <LoadMore
    {loading}
    hasMore={cursor !== null || indexing}
    onmore={() => load(indexing ? null : cursor)}
  />
</div>
