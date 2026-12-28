<script lang="ts">
  import type { ResolvedEntityImage } from "schema";
  import {
    ENTITY_IMAGE_ROLE_LABELS,
    buildProvenanceRows,
    isExternalImageReference,
  } from "./entity-image-gallery.js";

  let {
    attachment,
    entityTitle,
    previewUrl,
    isGuest,
    isBusy = false,
    onOpenLightbox,
    onLoadExternal,
    onToggleVisibility,
    onSetPrimary,
    onDetach,
  }: {
    attachment: ResolvedEntityImage;
    entityTitle: string;
    previewUrl: string;
    isGuest: boolean;
    isBusy?: boolean;
    onOpenLightbox: (attachment: ResolvedEntityImage, rect: DOMRect) => void;
    onLoadExternal?: (attachment: ResolvedEntityImage) => void;
    onToggleVisibility: (imageId: string) => void;
    onSetPrimary: (imageId: string) => void;
    onDetach: (imageId: string) => void;
  } = $props();

  let showProvenance = $state(false);

  const roleLabel = $derived(
    ENTITY_IMAGE_ROLE_LABELS[attachment.role ?? "other"] ?? "Other",
  );
  const displayTitle = $derived(attachment.label || roleLabel);
  const isHidden = $derived(attachment.visibility === "hidden");
  const provenanceRows = $derived(buildProvenanceRows(attachment, isGuest));
  const previewAlt = $derived(
    attachment.alt || attachment.label || `${entityTitle} (${roleLabel})`,
  );
  const isExternalPreview = $derived(
    !previewUrl &&
      isExternalImageReference(attachment.thumbnail ?? attachment.image),
  );

  interface CardBadge {
    key: string;
    label: string;
    testId: string;
    icon?: string;
    primary?: boolean;
  }

  const badges = $derived.by<CardBadge[]>(() => {
    const items: CardBadge[] = [
      {
        key: "role",
        label: roleLabel,
        testId: `gallery-role-badge-${attachment.id}`,
      },
    ];
    if (attachment.isPrimary) {
      items.push({
        key: "primary",
        label: "Primary",
        testId: `gallery-primary-badge-${attachment.id}`,
        primary: true,
      });
    }
    if (!isGuest && isHidden) {
      items.push({
        key: "hidden",
        label: "GM only",
        testId: `gallery-hidden-badge-${attachment.id}`,
        icon: "icon-[lucide--eye-off]",
      });
    }
    return items;
  });

  interface CardAction {
    key: string;
    label: string;
    icon: string;
    testId: string;
    ariaLabel?: string;
    ariaPressed?: boolean;
    ariaExpanded?: boolean;
    title?: string;
    disabled?: boolean;
    onclick: () => void;
  }

  const cardActions = $derived.by<CardAction[]>(() => {
    const actions: CardAction[] = [];
    if (isExternalPreview && onLoadExternal) {
      actions.push({
        key: "load-external",
        label: "Load external image",
        icon: "icon-[lucide--download]",
        testId: `gallery-load-external-${attachment.id}`,
        ariaLabel: `Load external image for ${displayTitle}`,
        onclick: () => onLoadExternal(attachment),
      });
    }
    if (provenanceRows.length > 0) {
      actions.push({
        key: "provenance",
        label: "Provenance",
        icon: "icon-[lucide--info]",
        testId: `gallery-provenance-toggle-${attachment.id}`,
        ariaExpanded: showProvenance,
        onclick: () => (showProvenance = !showProvenance),
      });
    }
    if (isGuest) return actions;

    actions.push({
      key: "visibility",
      label: isHidden ? "Show to players" : "Hide from players",
      icon: isHidden ? "icon-[lucide--eye]" : "icon-[lucide--eye-off]",
      testId: `gallery-visibility-toggle-${attachment.id}`,
      ariaLabel: isHidden
        ? `Show ${displayTitle} to players`
        : `Hide ${displayTitle} from players`,
      ariaPressed: isHidden,
      disabled: isBusy,
      onclick: () => onToggleVisibility(attachment.id),
    });

    if (!attachment.isPrimary) {
      actions.push({
        key: "primary",
        label: "Set as primary",
        icon: "icon-[lucide--star]",
        testId: `gallery-set-primary-${attachment.id}`,
        disabled: isBusy,
        onclick: () => onSetPrimary(attachment.id),
      });
    }

    actions.push({
      key: "detach",
      label: "Detach",
      icon: "icon-[lucide--unlink]",
      testId: `gallery-detach-${attachment.id}`,
      title:
        "Unlink this image from the entity without deleting the stored vault file",
      disabled: isBusy,
      onclick: () => onDetach(attachment.id),
    });
    return actions;
  });

  const showProvenancePanel = $derived(
    showProvenance && provenanceRows.length > 0,
  );
  const actionClass =
    "inline-flex items-center gap-1 rounded border border-theme-text/75 bg-theme-bg px-2 py-1 text-xs font-semibold text-theme-text transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-wait";
</script>

{#snippet provenancePanel()}
  <dl
    class="mt-3 grid grid-cols-1 gap-x-4 gap-y-1.5 rounded border border-theme-border bg-theme-bg p-2.5 text-xs text-theme-text sm:grid-cols-2"
    data-testid="gallery-provenance-details-{attachment.id}"
  >
    {#each provenanceRows as row (row.label)}
      <div class={row.fullWidth ? "sm:col-span-2" : undefined}>
        <dt class="font-semibold">{row.label}</dt>
        <dd class={row.ddClass} title={row.title}>
          {#if row.href}
            <a
              href={row.href}
              target="_blank"
              rel="noopener noreferrer"
              class="underline text-theme-text focus-visible:outline-2 focus-visible:outline-theme-text"
            >
              {row.value}
            </a>
          {:else}
            {row.value}
          {/if}
        </dd>
      </div>
    {/each}
  </dl>
{/snippet}

<article
  class="rounded-lg border border-theme-border bg-theme-surface p-3 text-theme-text"
  data-testid="gallery-card-{attachment.id}"
>
  <div class="flex items-start gap-3">
    <button
      type="button"
      onclick={(e) => {
        onOpenLightbox(attachment, e.currentTarget.getBoundingClientRect());
      }}
      disabled={!previewUrl}
      aria-label="Enlarge {displayTitle}"
      data-testid="gallery-image-preview-{attachment.id}"
      class="group relative h-20 w-20 shrink-0 overflow-hidden rounded border border-theme-text/75 bg-theme-bg text-theme-text transition hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text disabled:cursor-wait"
    >
      {#if previewUrl}
        <img
          src={previewUrl}
          alt={previewAlt}
          loading="lazy"
          decoding="async"
          class="h-full w-full object-cover"
        />
      {:else}
        <span class="flex h-full w-full items-center justify-center">
          <span
            aria-hidden="true"
            class="icon-[lucide--image] h-6 w-6 text-theme-text"
          ></span>
        </span>
      {/if}
    </button>

    <div class="min-w-0 flex-1 space-y-1.5">
      <div class="flex flex-wrap items-center gap-1.5">
        {#each badges as badge (badge.key)}
          <span
            class={badge.primary
              ? "rounded bg-theme-primary px-1.5 py-0.5 text-xs font-semibold text-theme-on-primary"
              : "inline-flex items-center gap-1 rounded border border-theme-border bg-theme-bg px-1.5 py-0.5 text-xs font-semibold text-theme-text"}
            data-testid={badge.testId}
          >
            {#if badge.icon}
              <span aria-hidden="true" class="{badge.icon} h-3 w-3"></span>
            {/if}
            {badge.label}
          </span>
        {/each}
      </div>

      <div class="text-sm font-semibold text-theme-text break-words">
        {displayTitle}
      </div>

      {#if attachment.caption}
        <p class="text-xs text-theme-text break-words">
          {attachment.caption}
        </p>
      {/if}

      {#if attachment.alt}
        <p class="text-xs text-theme-text break-words">
          <span class="font-semibold">Alt:</span>
          {attachment.alt}
        </p>
      {/if}

      {#if cardActions.length > 0}
        <div class="flex flex-wrap items-center gap-1.5 pt-1">
          {#each cardActions as act (act.key)}
            <button
              type="button"
              disabled={act.disabled}
              onclick={act.onclick}
              aria-label={act.ariaLabel}
              aria-pressed={act.ariaPressed}
              aria-expanded={act.ariaExpanded}
              title={act.title}
              data-testid={act.testId}
              class={actionClass}
            >
              <span aria-hidden="true" class="{act.icon} h-3.5 w-3.5"></span>
              {act.label}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  </div>

  {#if showProvenancePanel}
    {@render provenancePanel()}
  {/if}
</article>
