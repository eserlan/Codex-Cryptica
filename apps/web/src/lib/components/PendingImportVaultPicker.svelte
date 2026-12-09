<script lang="ts">
  import ModalShell from "#lib/components/ui/ModalShell.svelte";
  import type { VaultPickerOption } from "#lib/services/seo/import-handler.js";

  let {
    vaults,
    draftTitle,
    draftCount,
    isSubmitting = false,
    errorMessage = null,
    onSelectVault,
    onCancel,
  }: {
    vaults: VaultPickerOption[];
    draftTitle: string;
    draftCount: number;
    isSubmitting?: boolean;
    errorMessage?: string | null;
    onSelectVault: (vaultId: string) => void;
    onCancel: () => void;
  } = $props();

  let selectedVaultId = $state<string | null>(null);

  const summaryCopy = $derived(
    draftCount > 1
      ? `You have ${draftCount} vaults available and none is active. Choose which vault should receive these ${draftCount} generated entries.`
      : `You have multiple vaults available and none is active. Choose which vault should receive "${draftTitle}".`,
  );

  const canSubmit = $derived(Boolean(selectedVaultId) && !isSubmitting);
  const submitButtonClass = $derived(
    canSubmit
      ? "bg-theme-primary text-theme-on-primary"
      : "border border-theme-text bg-theme-surface text-theme-text",
  );

  function optionSurfaceClass(optionId: string): string {
    return selectedVaultId === optionId
      ? "border-2 border-theme-primary bg-theme-surface text-theme-text"
      : "border border-theme-border-interactive bg-theme-bg text-theme-text hover:border-theme-primary";
  }

  function formatLastOpened(ts: number | undefined): string | null {
    if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) return null;
    return new Date(ts).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  function formatVaultMetadata(option: VaultPickerOption): string | null {
    const parts: string[] = [];
    if (typeof option.entityCount === "number") {
      parts.push(
        `${option.entityCount} ${option.entityCount === 1 ? "entry" : "entries"}`,
      );
    }
    const lastOpened = formatLastOpened(option.lastOpenedAt);
    if (lastOpened) {
      parts.push(`Last opened ${lastOpened}`);
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  }

  function handleModalClose() {
    if (!isSubmitting) onCancel();
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    onSelectVault(selectedVaultId!);
  }
</script>

<ModalShell
  open={true}
  onClose={handleModalClose}
  dismissible={!isSubmitting}
  labelledBy="pending-import-vault-picker-title"
  describedBy="pending-import-vault-picker-description"
  maxWidthClass="max-w-lg"
  zIndexClass="z-[90]"
  backdropClass="bg-black/50 backdrop-blur-sm"
  closeAriaLabel="Cancel vault selection"
  class="flex flex-col rounded-xl border border-theme-border bg-theme-surface text-theme-text"
>
  <form
    data-testid="pending-import-vault-picker"
    class="flex flex-col"
    onsubmit={handleSubmit}
  >
    <div
      class="flex items-center justify-between gap-3 border-b border-theme-border bg-theme-bg p-4"
    >
      <div class="flex items-center gap-2.5">
        <span
          class="icon-[lucide--database] h-5 w-5 shrink-0 text-theme-primary"
          aria-hidden="true"
        ></span>
        <h2
          id="pending-import-vault-picker-title"
          class="font-header text-lg font-bold text-theme-text"
        >
          Choose a vault
        </h2>
      </div>
      <button
        type="button"
        onclick={onCancel}
        disabled={isSubmitting}
        class="rounded-lg p-1.5 text-theme-text hover:bg-theme-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-text disabled:cursor-not-allowed disabled:opacity-100"
        title="Cancel vault selection"
        aria-label="Cancel vault selection"
      >
        <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
      </button>
    </div>

    <div class="space-y-4 p-4">
      <p
        id="pending-import-vault-picker-description"
        class="text-sm leading-relaxed text-theme-text"
      >
        {summaryCopy}
      </p>

      <fieldset class="space-y-2" disabled={isSubmitting}>
        <legend class="sr-only">Available vaults</legend>
        {#each vaults as option (option.id)}
          {@const metadata = formatVaultMetadata(option)}
          <label
            class="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-theme-text {optionSurfaceClass(
              option.id,
            )}"
          >
            <div class="min-w-0 flex-1">
              <div class="truncate font-bold text-theme-text">
                {option.name}
              </div>
              {#if metadata}
                <div class="mt-0.5 text-xs text-theme-text">
                  {metadata}
                </div>
              {/if}
            </div>
            <input
              type="radio"
              name="pending-import-vault"
              value={option.id}
              bind:group={selectedVaultId}
              class="h-4 w-4 shrink-0 cursor-pointer accent-theme-primary"
            />
          </label>
        {/each}
      </fieldset>

      {#if errorMessage}
        <div
          role="alert"
          class="flex items-start gap-2 rounded-xl border border-theme-danger/40 bg-theme-danger/10 p-3 text-xs text-theme-text"
        >
          <span
            class="icon-[lucide--alert-circle] mt-0.5 h-4 w-4 shrink-0 text-theme-text"
            aria-hidden="true"
          ></span>
          <span>{errorMessage}</span>
        </div>
      {/if}
    </div>

    <div
      class="flex flex-wrap items-center justify-end gap-2 border-t border-theme-border bg-theme-bg p-4"
    >
      <button
        type="button"
        onclick={onCancel}
        disabled={isSubmitting}
        class="rounded-lg border border-theme-text bg-theme-surface px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-text hover:bg-theme-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-text disabled:cursor-not-allowed disabled:opacity-100"
      >
        Cancel
      </button>
      <button
        type="submit"
        disabled={!canSubmit}
        aria-busy={isSubmitting}
        class="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold uppercase tracking-wider focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-text disabled:cursor-not-allowed disabled:opacity-100 {submitButtonClass}"
      >
        {#if isSubmitting}
          <span
            class="icon-[lucide--loader-2] h-3.5 w-3.5 animate-spin"
            aria-hidden="true"
          ></span>
          Adding...
        {:else}
          Add to vault
        {/if}
      </button>
    </div>
  </form>
</ModalShell>
