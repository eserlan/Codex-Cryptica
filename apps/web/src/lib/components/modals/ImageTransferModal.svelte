<script lang="ts">
  import ModalShell from "#lib/components/ui/ModalShell.svelte";
  import { chatBridgeStore } from "#lib/stores/chat-bridge.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import type { TransferSessionRecord } from "chat-bridge-engine";

  const dialog = $derived(modalUIStore.imageTransferDialog);
  const transferId = $derived(dialog.transferId);

  const client = $derived(chatBridgeStore.clientName);

  let isDragOver = $state(false);
  let activeSubmissions = $state(0);
  const isSubmitting = $derived(activeSubmissions > 0);
  let localError = $state<string | null>(null);
  let fileInput: HTMLInputElement | undefined = $state();

  const transfer = $derived.by(() => {
    void chatBridgeStore.pendingImageTransfers;
    return transferId ? chatBridgeStore.getImageTransfer(transferId) : null;
  });

  $effect(() => {
    void transferId;
    isDragOver = false;
    localError = null;
  });

  const subtitle = $derived.by(() => {
    if (!transfer) return `Upload a local image for your ${client} connection.`;
    const intent =
      transfer.intent === "replace" ? "Replace image" : "Add image";
    const target = transfer.entityTitle || transfer.entityId || "this entry";
    return `${intent} for ${target}`;
  });

  const isValidating = $derived(
    isSubmitting || transfer?.state === "validating",
  );
  const hints = $derived(
    [transfer?.roleHint, transfer?.labelHint].filter(Boolean) as string[],
  );
  const showCancelButton = $derived(
    transfer?.state === "awaiting_upload" || transfer?.state === "validating",
  );
  const dropzoneClass = $derived(
    isDragOver
      ? "border-theme-primary bg-theme-primary/10"
      : "border-theme-text/80 bg-theme-bg",
  );
  const uploadIconClass = $derived(
    isValidating
      ? "icon-[lucide--loader-2] h-8 w-8 animate-spin text-theme-text"
      : "icon-[lucide--image-up] h-8 w-8 text-theme-text",
  );
  const uploadHeading = $derived(
    isValidating
      ? "Validating image locally..."
      : "Drop a PNG, JPEG, or WebP image here",
  );

  type ViewPanel =
    | { kind: "upload" }
    | {
        kind: "ready";
        dimensions: string;
        formatSize: string;
        shaPrefix: string;
      }
    | { kind: "notice"; isError: boolean; testId: string; message: string };

  function buildNoticePanel(
    record: TransferSessionRecord | null,
    err: string | null,
  ): ViewPanel {
    if (!record) {
      return {
        kind: "notice",
        isError: true,
        testId: "image-transfer-missing",
        message: `This image transfer request is expired, cancelled, or belongs to another pairing session. Ask ${client} to start a new image transfer.`,
      };
    }
    if (record.state === "failed" || err) {
      return {
        kind: "notice",
        isError: true,
        testId: "image-transfer-error",
        message: err || record.errorMessage || "Image validation failed.",
      };
    }
    return {
      kind: "notice",
      isError: false,
      testId: "image-transfer-terminal",
      message: `This image transfer is ${record.state}.`,
    };
  }

  function buildReadyPanel(record: TransferSessionRecord): ViewPanel | null {
    if (record.state !== "ready" || !record.asset) return null;
    const { width, height, mimeType, bytes, sourceSha256 } = record.asset;
    return {
      kind: "ready",
      dimensions: `${width} × ${height} px`,
      formatSize: `${mimeType.replace("image/", "").toUpperCase()} • ${formatBytes(bytes)}`,
      shaPrefix: `${sourceSha256.slice(0, 12)}…`,
    };
  }

  const panel = $derived.by<ViewPanel>(() => {
    if (transfer?.state === "awaiting_upload" || isValidating) {
      return { kind: "upload" };
    }
    return (
      (transfer && buildReadyPanel(transfer)) ||
      buildNoticePanel(transfer, localError)
    );
  });

  function formatBytes(bytes: number): string {
    if (bytes >= 1024 * 1024)
      return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KiB`;
    return `${bytes} B`;
  }

  function handleDismiss() {
    chatBridgeStore.dismissImageTransferDialog(transferId ?? undefined);
  }

  function handleCloseButton() {
    if (transfer?.state === "awaiting_upload") handleDismiss();
    else modalUIStore.closeImageTransfer();
  }

  function handleCancelTransfer() {
    if (transferId) chatBridgeStore.cancelImageTransfer(transferId);
    else modalUIStore.closeImageTransfer();
  }

  async function processFile(file: File | undefined | null) {
    const targetTransferId = transferId;
    if (!file || !targetTransferId || isSubmitting) return;
    localError = null;
    activeSubmissions += 1;
    try {
      const result = await chatBridgeStore.submitImageTransferFile(
        targetTransferId,
        file,
      );
      if (!result.ok && transferId === targetTransferId) {
        localError = result.message;
      }
    } catch {
      if (transferId === targetTransferId) {
        localError = "Could not read the selected file. Please try again.";
      }
    } finally {
      activeSubmissions = Math.max(0, activeSubmissions - 1);
    }
  }

  function handleFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    void processFile(file);
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    isDragOver = false;
    void processFile(event.dataTransfer?.files?.[0]);
  }
</script>

<ModalShell
  open={dialog.open}
  onClose={handleDismiss}
  labelledBy="image-transfer-modal-title"
  describedBy="image-transfer-modal-desc"
  maxWidthClass="max-w-md"
  class="flex flex-col rounded-xl border border-theme-border bg-theme-surface text-left font-sans text-theme-text"
>
  <div
    class="flex items-start justify-between gap-3 border-b border-theme-border px-5 py-4"
  >
    <div class="min-w-0">
      <h2
        id="image-transfer-modal-title"
        class="text-sm font-bold uppercase tracking-wider text-theme-text"
      >
        Local Image Handoff
      </h2>
      <p id="image-transfer-modal-desc" class="mt-1 text-xs text-theme-text">
        {subtitle}
      </p>
    </div>
    <button
      type="button"
      onclick={handleDismiss}
      class="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-md border border-theme-text/75 bg-theme-surface text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      aria-label="Close image handoff dialog"
    >
      <span aria-hidden="true" class="icon-[lucide--x] h-4 w-4"></span>
    </button>
  </div>

  <div class="space-y-4 px-5 py-4" aria-live="polite">
    {#if panel.kind === "upload"}
      {#if hints.length > 0}
        <div class="flex flex-wrap gap-2 text-xs text-theme-text">
          {#each hints as hint (hint)}
            <span
              class="rounded border border-theme-border bg-theme-bg px-2 py-0.5"
            >
              {hint}
            </span>
          {/each}
        </div>
      {/if}

      <input
        bind:this={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        class="sr-only"
        onchange={handleFileChange}
        aria-label="Choose PNG, JPEG, or WebP image file"
        data-testid="image-transfer-file-input"
      />

      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        ondragover={(event) => {
          event.preventDefault();
          isDragOver = true;
        }}
        ondragleave={() => (isDragOver = false)}
        ondrop={handleDrop}
        data-testid="image-transfer-dropzone"
        class="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-6 text-center transition {dropzoneClass}"
      >
        <span aria-hidden="true" class={uploadIconClass}></span>
        <div class="space-y-1">
          <p class="text-sm font-semibold text-theme-text">{uploadHeading}</p>
          <p class="text-xs text-theme-text">
            Up to 10 MiB raw (5 MiB stored) • Max 25 MP / 8,192 px
          </p>
        </div>
        <button
          type="button"
          disabled={isValidating}
          onclick={() => fileInput?.click()}
          data-testid="image-transfer-choose-btn"
          class="min-h-10 rounded-lg bg-theme-primary px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-on-primary transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
        >
          Choose image file
        </button>
      </div>

      <p class="text-xs text-theme-text">
        Bytes stay strictly in your browser and never pass through {client} or the
        relay.
      </p>
    {:else if panel.kind === "ready"}
      <div
        data-testid="image-transfer-ready"
        class="space-y-2 rounded-lg border border-theme-border bg-theme-bg p-4 text-sm text-theme-text"
      >
        <div class="flex items-center gap-2 font-semibold">
          <span
            aria-hidden="true"
            class="icon-[lucide--check-circle] h-5 w-5 shrink-0 text-theme-text"
          ></span>
          <span>Image validated and ready for {client}</span>
        </div>
        <dl class="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 text-xs">
          <dt class="font-semibold">Dimensions</dt>
          <dd>{panel.dimensions}</dd>
          <dt class="font-semibold">Format & size</dt>
          <dd>{panel.formatSize}</dd>
          <dt class="font-semibold">SHA-256</dt>
          <dd class="font-mono">{panel.shaPrefix}</dd>
        </dl>
      </div>
    {:else}
      <div
        role={panel.isError ? "alert" : undefined}
        data-testid={panel.testId}
        class="flex items-start gap-2.5 rounded-lg border border-theme-border bg-theme-bg p-3.5 text-sm text-theme-text"
      >
        {#if panel.isError}
          <span
            aria-hidden="true"
            class="icon-[lucide--alert-circle] mt-0.5 h-5 w-5 shrink-0 text-theme-text"
          ></span>
        {/if}
        <span>{panel.message}</span>
      </div>
    {/if}
  </div>

  <div
    class="flex justify-end gap-2 border-t border-theme-border bg-theme-surface px-5 py-3"
  >
    {#if showCancelButton}
      <button
        type="button"
        disabled={isSubmitting}
        onclick={handleCancelTransfer}
        data-testid="image-transfer-cancel-btn"
        class="min-h-10 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-not-allowed"
      >
        Cancel transfer
      </button>
    {/if}
    <button
      type="button"
      onclick={handleCloseButton}
      data-testid="image-transfer-done-btn"
      class="min-h-10 rounded-lg border border-theme-text/75 bg-theme-surface px-4 py-2 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
    >
      {panel.kind === "ready" ? "Done" : "Close"}
    </button>
  </div>
</ModalShell>
