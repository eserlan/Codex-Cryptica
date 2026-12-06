<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "warning";
  type ButtonSize = "sm" | "md";

  interface Props extends HTMLButtonAttributes {
    variant?: ButtonVariant;
    size?: ButtonSize;
    loading?: boolean;
    class?: string;
    children?: Snippet;
  }

  let {
    variant = "secondary",
    size = "md",
    type = "button",
    disabled = false,
    loading = false,
    onclick,
    class: className = "",
    children,
    ...rest
  }: Props = $props();

  function handleClick(
    event: MouseEvent & { currentTarget: EventTarget & HTMLButtonElement },
  ) {
    if (disabled || loading) return;
    onclick?.(event);
  }

  const variantClasses: Record<ButtonVariant, string> = {
    primary:
      "border border-theme-primary bg-theme-primary/15 text-theme-text hover:bg-theme-primary/25",
    secondary:
      "border border-theme-border bg-theme-surface text-theme-text hover:border-theme-primary/50 hover:bg-theme-primary/10",
    ghost:
      "border border-transparent bg-transparent text-theme-text hover:bg-theme-primary/10",
    danger: "border border-red-600 bg-red-600 text-white hover:bg-red-700",
    warning:
      "border border-amber-700 bg-amber-700 text-white hover:bg-amber-800",
  };

  const sizeClasses: Record<ButtonSize, string> = {
    sm: "min-h-11 md:min-h-8 px-3 py-1.5 text-xs",
    md: "min-h-11 md:min-h-9 px-3.5 py-2 text-sm",
  };
</script>

<button
  {type}
  disabled={disabled || loading}
  aria-busy={loading || undefined}
  onclick={handleClick}
  class="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-body font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-primary disabled:cursor-not-allowed disabled:opacity-50 {variantClasses[
    variant
  ]} {sizeClasses[size]} {className}"
  {...rest}
>
  {#if loading}
    <span
      class="icon-[lucide--loader-2] h-4 w-4 animate-spin"
      aria-hidden="true"
    ></span>
  {/if}
  {@render children?.()}
</button>
