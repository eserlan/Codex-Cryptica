<script lang="ts">
  /**
   * Minimal Cue Aliases management card (#5991) inside ArtworkCuration.
   * Lets operators map synonym cues (e.g. warrior -> fighter) directly in D1
   * so /api/artwork-catalogue resolves them live without code deploys.
   */
  import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
  import {
    validateCueAliasDraft,
    type ArtworkAliasesService,
    type ArtworkCueAliasRow,
  } from "#lib/services/admin/artwork-aliases.js";

  let {
    aliasesService,
    token,
    reviewer,
    items,
    loading = false,
    loadError = "",
    onrefresh,
  }: {
    aliasesService: ArtworkAliasesService;
    token: string;
    reviewer: string;
    items: readonly ArtworkCueAliasRow[];
    loading?: boolean;
    loadError?: string;
    onrefresh: () => Promise<void>;
  } = $props();

  let aliasInput = $state("");
  let canonicalInput = $state("");
  let saving = $state(false);
  let busyAlias = $state<string | null>(null);
  let actionError = $state("");
  let auditNotice = $state("");

  const isBusy = $derived(saving || busyAlias !== null);
  const errorText = $derived(actionError || loadError);

  function toErrorMessage(cause: unknown, fallback: string): string {
    return cause instanceof AdminConsoleError ? cause.message : fallback;
  }

  async function submitAlias(event: SubmitEvent) {
    event.preventDefault();
    if (isBusy) return;

    actionError = "";
    auditNotice = "";
    const validated = validateCueAliasDraft(aliasInput, canonicalInput);
    if (!validated.ok) {
      actionError = validated.error;
      return;
    }

    saving = true;
    try {
      const res = await aliasesService.upsert(
        token,
        validated.alias,
        validated.canonicalCue,
        reviewer,
      );
      aliasInput = "";
      canonicalInput = "";
      if (res.auditFailed) {
        auditNotice = "Alias saved, but the audit entry could not be recorded.";
      }
      await onrefresh();
    } catch (cause) {
      actionError = toErrorMessage(cause, "Could not save cue alias.");
    } finally {
      saving = false;
    }
  }

  async function deleteAlias(alias: string) {
    if (isBusy) return;
    busyAlias = alias;
    actionError = "";
    auditNotice = "";
    try {
      const res = await aliasesService.remove(token, alias, reviewer);
      if (res.auditFailed) {
        auditNotice =
          "Alias deleted, but the audit entry could not be recorded.";
      }
      await onrefresh();
    } catch (cause) {
      actionError = toErrorMessage(cause, "Could not delete cue alias.");
    } finally {
      busyAlias = null;
    }
  }
</script>

{#snippet aliasRow(item: ArtworkCueAliasRow)}
  <li
    class="flex flex-wrap items-center justify-between gap-2 rounded border border-theme-border bg-theme-bg px-2.5 py-1.5"
    data-testid="cue-alias-row"
  >
    <div class="flex flex-wrap items-center gap-2">
      <code class="font-mono font-bold text-theme-text">{item.alias}</code>
      <span
        class="icon-[lucide--arrow-right] h-3.5 w-3.5 text-theme-text"
        aria-hidden="true"
      ></span>
      <code class="font-mono text-theme-text">{item.canonicalCue}</code>
      {#if item.updatedBy}
        <span class="text-theme-text">by {item.updatedBy}</span>
      {/if}
    </div>

    <button
      type="button"
      disabled={isBusy}
      aria-label={`Delete alias ${item.alias}`}
      onclick={() => void deleteAlias(item.alias)}
      class="inline-flex items-center gap-1 rounded border border-theme-text px-2 py-1 text-theme-text hover:underline disabled:cursor-not-allowed"
    >
      <span class="icon-[lucide--trash-2] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Delete
    </button>
  </li>
{/snippet}

<section
  class="mt-2 flex flex-col gap-3 rounded border border-theme-border bg-theme-surface p-3 text-xs"
  data-testid="artwork-cue-aliases-card"
>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-1.5">
      <span
        class="icon-[lucide--arrow-right-left] h-4 w-4 text-theme-text"
        aria-hidden="true"
      ></span>
      <h3 class="text-sm font-bold text-theme-text">
        Cue Aliases ({items.length})
      </h3>
    </div>
    <button
      type="button"
      disabled={loading}
      onclick={() => void onrefresh()}
      class="inline-flex items-center gap-1 rounded border border-theme-text px-2.5 py-1 font-bold text-theme-text hover:underline disabled:cursor-not-allowed"
    >
      <span class="icon-[lucide--refresh-cw] h-3.5 w-3.5" aria-hidden="true"
      ></span>
      Refresh aliases
    </button>
  </div>

  <p class="text-theme-text">
    Map an unmapped synonym cue to an existing canonical cue (single-hop).
  </p>

  <form
    onsubmit={(event) => void submitAlias(event)}
    class="flex flex-wrap items-end gap-2"
  >
    <label class="flex min-w-36 flex-1 flex-col gap-1">
      <span>Alias cue</span>
      <input
        type="text"
        bind:value={aliasInput}
        placeholder="e.g. warrior"
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>

    <label class="flex min-w-36 flex-1 flex-col gap-1">
      <span>Canonical cue</span>
      <input
        type="text"
        bind:value={canonicalInput}
        placeholder="e.g. fighter"
        class="rounded border border-theme-text bg-theme-bg px-2 py-1 text-theme-text"
      />
    </label>

    <button
      type="submit"
      disabled={isBusy}
      class="inline-flex items-center gap-1 rounded bg-theme-primary px-3 py-1.5 font-bold text-theme-on-primary hover:underline disabled:cursor-not-allowed"
    >
      <span class="icon-[lucide--plus] h-3.5 w-3.5" aria-hidden="true"></span>
      {saving ? "Saving…" : "Save alias"}
    </button>
  </form>

  {#if errorText}
    <p
      class="rounded border border-theme-danger bg-theme-bg px-3 py-2 font-medium text-theme-text"
      role="alert"
    >
      {errorText}
    </p>
  {/if}

  {#if auditNotice}
    <p
      class="rounded border border-theme-border bg-theme-bg px-3 py-2 text-theme-text"
      role="status"
    >
      {auditNotice}
    </p>
  {/if}

  {#if loading && items.length === 0}
    <p class="text-theme-text">Loading cue aliases…</p>
  {:else if items.length === 0}
    <p
      class="rounded border border-theme-border bg-theme-bg p-3 text-theme-text"
    >
      No custom cue aliases configured yet.
    </p>
  {:else}
    <ul class="flex flex-col gap-1.5" data-testid="cue-aliases-list">
      {#each items as item (item.alias)}
        {@render aliasRow(item)}
      {/each}
    </ul>
  {/if}
</section>
