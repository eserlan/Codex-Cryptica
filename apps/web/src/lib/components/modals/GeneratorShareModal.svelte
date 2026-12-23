<script lang="ts">
  import ModalShell from "#lib/components/ui/ModalShell.svelte";
  import { basePath } from "#lib/utils/base-path.js";
  import {
    isPublicApprovedShare,
    type GeneratorShareFlowState,
    type PreparedShareData,
    type ShareFlowOptions,
  } from "#lib/services/sharing/generator-share-flow.svelte.js";

  const cleanBase = basePath();

  let {
    open,
    state: flowState,
    subject,
    shareData,
    onConfirm,
    onCopyLink,
    onClose,
  }: {
    open: boolean;
    state: GeneratorShareFlowState;
    subject?: string;
    shareData?: PreparedShareData;
    onConfirm: (options?: ShareFlowOptions) => void;
    onCopyLink: (url: string) => void;
    onClose: () => void;
  } = $props();

  let isPublic = $state(false);

  $effect(() => {
    if (!open) {
      isPublic = false;
    }
  });

  const label = $derived(subject || "this");
  const galleryHref = $derived(
    isPublicApprovedShare(shareData)
      ? `${cleanBase}/shares${
          shareData?.generatorId
            ? `?generator=${encodeURIComponent(shareData.generatorId)}`
            : ""
        }`
      : null,
  );
</script>

<ModalShell
  {open}
  onClose={flowState === "loading" ? () => {} : onClose}
  dismissible={flowState !== "loading"}
  labelledBy="share-heading"
  maxWidthClass="max-w-sm"
  class="rounded-xl border border-theme-border bg-theme-surface p-6"
  closeAriaLabel="Close"
  fadeDuration={120}
  scaleDuration={150}
>
  {#if flowState === "confirm"}
    <h2
      id="share-heading"
      class="text-sm font-bold uppercase tracking-wider text-theme-text"
    >
      Share Result
    </h2>
    <p class="mt-1 text-xs leading-relaxed text-theme-muted">
      Create a shareable link for {label}.
    </p>
    <label
      for="share-public-opt-in"
      class="mt-4 flex cursor-pointer items-start gap-3 rounded-lg border border-theme-border bg-theme-bg p-3 text-left"
    >
      <input
        id="share-public-opt-in"
        type="checkbox"
        bind:checked={isPublic}
        class="mt-0.5 h-4 w-4 shrink-0 rounded border-theme-text/60 accent-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      />
      <span class="min-w-0">
        <span class="block text-xs font-bold text-theme-text">
          List in the public community gallery
        </span>
        <span class="mt-0.5 block text-xs leading-relaxed text-theme-text">
          Off by default — only people with the link can view it. Check to share
          it on /shares.
        </span>
      </span>
    </label>
    <div class="mt-4 flex justify-end gap-2">
      <button
        type="button"
        onclick={onClose}
        class="px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-muted transition hover:text-theme-text"
      >
        Cancel
      </button>
      <button
        type="button"
        onclick={() => onConfirm({ isPublic })}
        class="rounded-md bg-theme-primary px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-on-primary transition hover:brightness-110"
        data-testid="share-confirm-button"
      >
        Create Link
      </button>
    </div>
  {:else if flowState === "loading"}
    <div class="flex items-start gap-4">
      <span
        class="icon-[lucide--loader-2] h-6 w-6 shrink-0 animate-spin text-theme-primary"
        aria-hidden="true"
      ></span>
      <div>
        <h2
          id="share-heading"
          class="text-sm font-bold uppercase tracking-wider text-theme-text"
        >
          Creating Link…
        </h2>
        <p class="mt-1 text-xs leading-relaxed text-theme-muted">
          Setting up your share.
        </p>
      </div>
    </div>
  {:else}
    <div class="flex items-start gap-4">
      <span
        class="icon-[lucide--check-circle-2] h-6 w-6 shrink-0 text-theme-primary"
        aria-hidden="true"
      ></span>
      <div class="min-w-0">
        <h2
          id="share-heading"
          class="text-sm font-bold uppercase tracking-wider text-theme-text"
        >
          Link Ready
        </h2>
        <p class="mt-1 text-xs leading-relaxed text-theme-muted">
          Share this link with others.
        </p>
        {#if shareData}
          <div class="mt-3 flex flex-col gap-2">
            <a
              href={shareData.url}
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-2 rounded-md bg-theme-primary px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-bg transition hover:opacity-90"
              data-testid="share-open-link"
            >
              <span
                class="icon-[lucide--external-link] h-3 w-3"
                aria-hidden="true"
              ></span>
              Open Link
            </a>
            <button
              type="button"
              onclick={() => onCopyLink(shareData.url)}
              class="inline-flex items-center justify-center gap-2 rounded-md border border-theme-border px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-surface-hover"
              data-testid="share-copy-button"
            >
              <span class="icon-[lucide--copy] h-3 w-3" aria-hidden="true"
              ></span>
              Copy Link
            </button>
            {#if galleryHref}
              <a
                href={galleryHref}
                class="inline-flex items-center justify-center gap-2 rounded-md border border-theme-border px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-theme-text transition hover:bg-theme-surface-hover"
                data-testid="share-gallery-link"
              >
                <span
                  class="icon-[lucide--images] h-3.5 w-3.5"
                  aria-hidden="true"
                ></span>
                Browse the public gallery
              </a>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  {/if}
</ModalShell>
