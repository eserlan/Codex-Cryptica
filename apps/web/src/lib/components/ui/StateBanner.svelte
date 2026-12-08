<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import Button from "./Button.svelte";

  type BannerVariant = "loading" | "error" | "warning" | "info" | "undo";

  interface Props extends HTMLAttributes<HTMLDivElement> {
    variant?: BannerVariant;
    message?: string;
    actionLabel?: string;
    onAction?: () => void;
    actionTestId?: string;
    secondaryActionLabel?: string;
    onSecondaryAction?: () => void;
    secondaryActionTestId?: string;
    onDismiss?: () => void;
    dismissLabel?: string;
    class?: string;
    children?: Snippet;
  }

  let {
    variant = "info",
    message,
    actionLabel,
    onAction,
    actionTestId,
    secondaryActionLabel,
    onSecondaryAction,
    secondaryActionTestId,
    onDismiss,
    dismissLabel = "Dismiss",
    role,
    class: className = "",
    children,
    ...rest
  }: Props = $props();

  const containerClasses: Record<BannerVariant, string> = {
    loading: "border-theme-border bg-theme-surface text-theme-text",
    error: "border-red-500/50 bg-red-500/10 text-theme-text",
    warning: "border-amber-500/50 bg-amber-500/10 text-theme-text",
    info: "border-theme-primary/40 bg-theme-surface text-theme-text",
    undo: "border-theme-border bg-theme-surface text-theme-text",
  };

  const iconClasses: Record<BannerVariant, string> = {
    loading: "icon-[lucide--loader-2] animate-spin text-theme-primary",
    error: "icon-[lucide--alert-circle] text-red-600 dark:text-red-400",
    warning: "icon-[lucide--alert-triangle] text-amber-700 dark:text-amber-400",
    info: "icon-[lucide--info] text-theme-primary",
    undo: "icon-[lucide--rotate-ccw] text-theme-primary",
  };

  const resolvedRole = $derived(
    role ?? (variant === "error" || variant === "warning" ? "alert" : "status"),
  );

  const primaryActionVariant = $derived(
    variant === "error"
      ? "danger"
      : variant === "warning"
        ? "warning"
        : "secondary",
  );
</script>

<div
  role={resolvedRole}
  class="flex flex-wrap items-center gap-2.5 rounded-lg border px-3 py-2.5 font-body text-sm {containerClasses[
    variant
  ]} {className}"
  {...rest}
>
  <span class="{iconClasses[variant]} h-4 w-4 shrink-0" aria-hidden="true"
  ></span>

  <div class="min-w-0 flex-1 text-xs leading-relaxed sm:text-sm">
    {#if message}
      <p>{message}</p>
    {/if}
    {@render children?.()}
  </div>

  {#if (actionLabel && onAction) || (secondaryActionLabel && onSecondaryAction) || onDismiss}
    <div class="flex shrink-0 items-center gap-2">
      {#if actionLabel && onAction}
        <Button
          size="sm"
          variant={primaryActionVariant}
          onclick={onAction}
          data-testid={actionTestId}
        >
          {actionLabel}
        </Button>
      {/if}
      {#if secondaryActionLabel && onSecondaryAction}
        <Button
          size="sm"
          variant="secondary"
          onclick={onSecondaryAction}
          data-testid={secondaryActionTestId}
        >
          {secondaryActionLabel}
        </Button>
      {/if}
      {#if onDismiss}
        <button
          type="button"
          class="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-theme-text/75 text-theme-text transition-colors hover:bg-theme-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary md:min-h-8 md:min-w-8"
          aria-label={dismissLabel}
          title={dismissLabel}
          onclick={onDismiss}
        >
          <span class="icon-[lucide--x] h-4 w-4" aria-hidden="true"></span>
        </button>
      {/if}
    </div>
  {/if}
</div>
