<script lang="ts">
  import LoadMore from "./LoadMore.svelte";
  /** Every change made from this console, newest first. Read-only. */
  import {
    AdminConsoleError,
    type AdminConsoleService,
  } from "#lib/services/admin/admin-console.js";
  import type { AdminAuditEntry } from "schema";

  let { service, token }: { service: AdminConsoleService; token: string } =
    $props();

  let entries = $state<AdminAuditEntry[]>([]);
  let cursor = $state<string | null>(null);
  let loading = $state(false);
  let error = $state("");

  const actionLabels: Record<AdminAuditEntry["action"], string> = {
    "backup.delete": "Deleted backup",
    "backup.reissue-code": "Reissued code",
    "published.delist": "Delisted",
    "published.disable": "Disabled",
    "published.restore": "Restored",
    "published.delete": "Deleted world",
    "report.resolve": "Resolved report",
    "report.reopen": "Reopened report",
    "artwork.identity": "Enriched portrait identity",
    "artwork.prompt": "Enhanced artwork prompt",
    "artwork.generate": "Generated artwork",
    "artwork.upload": "Published artwork",
    "artwork.candidate-ignore": "Ignored candidate word",
    "artwork.candidate-add": "Marked candidate word as added",
    "artwork.candidate-reset": "Restored candidate word",
    "artwork.vocabulary-edit": "Edited artwork vocabulary",
    "artwork.tags-edit": "Edited artwork tags",
    "artwork.release-publish": "Published artwork vocabulary release",
    "artwork.release-rollback": "Rolled back artwork vocabulary release",
    "artwork.catalogue-add": "Added artwork to the catalogue draft",
    "artwork.catalogue-update": "Updated artwork in the catalogue draft",
    "artwork.catalogue-withdraw": "Withdrew artwork in the catalogue draft",
    "artwork.catalogue-reinstate": "Reinstated artwork in the catalogue draft",
    "artwork.catalogue-remove": "Removed artwork from the catalogue draft",
    "artwork.gap-status": "Updated artwork gap status",
    "artwork.alias": "Updated artwork cue alias",
    "share.revoke": "Revoked share",
    "share.approve": "Approved share",
    "share.hide": "Hidden share",
    "share.feature": "Featured share",
    "share.unfeature": "Unfeatured share",
    "config.flag": "Changed flag",
    "config.variable": "Changed variable",
  };

  async function load(next: string | null) {
    loading = true;
    error = "";
    try {
      const page = await service.listAudit(token, next);
      entries = next ? [...entries, ...page.entries] : page.entries;
      cursor = page.cursor;
    } catch (cause) {
      error =
        cause instanceof AdminConsoleError
          ? cause.message
          : "Could not load the log.";
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void load(null);
  });
</script>

<div class="mt-3" data-testid="audit-log">
  {#if error}
    <p class="text-theme-text" role="alert">{error}</p>
  {/if}
  {#if entries.length === 0 && !loading && !error}
    <p class="mt-3 text-theme-text">Nothing recorded yet.</p>
  {/if}
  <table class="w-full border-collapse text-left">
    <tbody>
      {#each entries as entry (entry.id)}
        <tr class="border-b border-theme-border/40" data-testid="audit-row">
          <td class="px-2 py-1 whitespace-nowrap text-theme-text">
            {entry.at.slice(0, 16).replace("T", " ")}
          </td>
          <td class="px-2 py-1 font-bold">{actionLabels[entry.action]}</td>
          <td class="px-2 py-1">
            {entry.target.title ?? entry.target.id}
            <span class="text-xs text-theme-text">{entry.target.kind}</span>
          </td>
          <td class="px-2 py-1 text-theme-text">
            {entry.reason ?? ""}
            {#if entry.change}<span
                class="break-words"
                data-testid="audit-change"
                >{entry.change.from} → {entry.change.to}</span
              >{/if}
            {#if entry.actor}<span data-testid="audit-actor"
                >by {entry.actor}</span
              >{/if}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
  <LoadMore {loading} hasMore={cursor !== null} onmore={() => load(cursor)} />
</div>
