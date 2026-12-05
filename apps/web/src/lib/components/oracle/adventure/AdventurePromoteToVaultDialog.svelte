<script lang="ts">
  import { untrack } from "svelte";
  import type { AdventureSession } from "@codex/adventure-engine";
  import { focusTrap } from "#lib/actions/focusTrap";
  import {
    buildVaultPromotionCandidates,
    executeVaultPromotion,
    type ConflictResolution,
    type VaultPromotionDecision,
    type VaultPromotionDeps,
    type VaultPromotionEntity,
    type VaultPromotionResult,
  } from "#lib/services/adventure/adventure-vault-promotion.js";
  import AdventurePromoteDialogBody from "./AdventurePromoteDialogBody.svelte";

  let {
    open,
    session,
    existingEntities,
    deps,
    readOnly = false,
    readOnlyReason = "A writable Vault is required to save adventure notes.",
    onClose,
    onCompleted,
  }: {
    open: boolean;
    session: AdventureSession;
    existingEntities: VaultPromotionEntity[];
    deps: VaultPromotionDeps;
    readOnly?: boolean;
    readOnlyReason?: string;
    onClose: () => void;
    onCompleted?: (result: VaultPromotionResult) => void;
  } = $props();

  const candidates = $derived(
    buildVaultPromotionCandidates(session, existingEntities),
  );

  let selectedMap = $state<Record<string, boolean>>({});
  let resolutionMap = $state<Record<string, ConflictResolution>>({});
  let busy = $state(false);
  let errorMessage = $state<string | null>(null);

  $effect(() => {
    if (!open) return;
    const currentCandidates = candidates;
    const { prevSelected, prevResolutions } = untrack(() => ({
      prevSelected: selectedMap,
      prevResolutions: resolutionMap,
    }));
    const nextSelected: Record<string, boolean> = {};
    const nextResolutions: Record<string, ConflictResolution> = {};
    for (const candidate of currentCandidates) {
      nextSelected[candidate.key] = prevSelected[candidate.key] ?? true;
      nextResolutions[candidate.key] =
        prevResolutions[candidate.key] ??
        (candidate.conflict ? "merge" : "separate");
    }
    selectedMap = nextSelected;
    resolutionMap = nextResolutions;
    errorMessage = null;
  });

  const selectedCount = $derived(
    candidates.filter((c) => selectedMap[c.key]).length,
  );
  const conflictCount = $derived(
    candidates.filter((c) => selectedMap[c.key] && c.conflict).length,
  );
  const footerSummary = $derived.by(() => {
    if (candidates.length === 0) return "No items ready to save.";
    if (conflictCount === 0) return `${selectedCount} selected`;
    const noun = conflictCount === 1 ? "note" : "notes";
    return `${selectedCount} selected · ${conflictCount} matching existing Vault ${noun}`;
  });
  const closeLabel = $derived(candidates.length === 0 ? "Close" : "Cancel");
  const confirmLabel = $derived(busy ? "Saving…" : "Save to Vault");
  const bannerMessage = $derived(
    errorMessage ?? (readOnly ? readOnlyReason : null),
  );

  function toggleSelected(key: string): void {
    selectedMap = { ...selectedMap, [key]: !selectedMap[key] };
  }

  function setResolution(key: string, resolution: ConflictResolution): void {
    resolutionMap = { ...resolutionMap, [key]: resolution };
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (!open || event.key !== "Escape" || busy) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }

  function formatPromotionError(result: VaultPromotionResult): string | null {
    if (result.interrupted) {
      return "The active adventure or Vault changed mid-save. Remaining items were skipped.";
    }
    if (result.failed.length > 0) {
      const first = result.failed[0];
      return `Saved ${result.created + result.merged} item(s), but ${result.failed.length} failed: ${first?.title} (${first?.reason}).`;
    }
    return null;
  }

  async function handleConfirm(): Promise<void> {
    if (busy || readOnly || selectedCount === 0) return;
    busy = true;
    errorMessage = null;
    const decisions = Object.fromEntries(
      candidates.map((candidate) => [
        candidate.key,
        {
          selected: Boolean(selectedMap[candidate.key]),
          resolution: resolutionMap[candidate.key] ?? "merge",
        } satisfies VaultPromotionDecision,
      ]),
    );

    try {
      const result = await executeVaultPromotion(candidates, decisions, deps);
      onCompleted?.(result);
      const failure = formatPromotionError(result);
      if (failure) {
        errorMessage = failure;
      } else {
        onClose();
      }
    } catch (error) {
      errorMessage =
        error instanceof Error ? error.message : "Could not save to Vault.";
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <div
    class="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    role="presentation"
  >
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="promote-to-vault-title"
      data-testid="adventure-promote-dialog"
      use:focusTrap
      class="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-theme-border bg-theme-surface text-theme-text shadow-xl"
    >
      <header
        class="flex items-start justify-between gap-3 border-b border-theme-border px-5 py-4"
      >
        <div class="space-y-1">
          <h2
            id="promote-to-vault-title"
            class="flex items-center gap-2 font-header text-lg font-bold text-theme-text"
          >
            <span
              aria-hidden="true"
              class="icon-[lucide--book-up] h-5 w-5 text-theme-primary"
            ></span>
            <span>Promote to Vault</span>
          </h2>
          <p class="text-xs text-theme-text">
            Review discoveries and chronicles from “{session.title}” before
            saving them to your Vault.
          </p>
        </div>
        <button
          type="button"
          class="flex min-h-9 min-w-9 items-center justify-center rounded-md border border-theme-text text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
          aria-label="Close Promote to Vault dialog"
          disabled={busy}
          onclick={onClose}
        >
          <span aria-hidden="true" class="icon-[lucide--x] h-4 w-4"></span>
        </button>
      </header>

      {#if bannerMessage}
        <div
          role="alert"
          data-testid={errorMessage ? "promote-error-banner" : undefined}
          class="mx-5 mt-4 flex items-center gap-2 rounded-lg border border-theme-primary/40 bg-theme-bg px-3 py-2 text-xs text-theme-text"
        >
          <span
            aria-hidden="true"
            class="icon-[lucide--alert-triangle] h-4 w-4 shrink-0 text-theme-primary"
          ></span>
          <span>{bannerMessage}</span>
        </div>
      {/if}

      <AdventurePromoteDialogBody
        {candidates}
        {selectedMap}
        {resolutionMap}
        {busy}
        onToggle={toggleSelected}
        onResolutionChange={setResolution}
      />

      <footer
        class="flex flex-wrap items-center justify-between gap-3 border-t border-theme-border px-5 py-3.5"
      >
        <p class="text-xs text-theme-text">{footerSummary}</p>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="inline-flex min-h-9 items-center rounded-md border border-theme-text bg-theme-bg px-3 py-1.5 text-sm font-medium text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
            disabled={busy}
            onclick={onClose}
          >
            {closeLabel}
          </button>
          {#if candidates.length > 0}
            <button
              type="button"
              data-testid="promote-confirm-button"
              class="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-theme-primary px-3.5 py-1.5 text-sm font-semibold text-theme-on-primary transition hover:ring-2 hover:ring-theme-primary/40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
              disabled={busy || readOnly || selectedCount === 0}
              onclick={() => void handleConfirm()}
            >
              <span aria-hidden="true" class="icon-[lucide--check] h-4 w-4"
              ></span>
              <span>{confirmLabel}</span>
            </button>
          {/if}
        </div>
      </footer>
    </div>
  </div>
{/if}
