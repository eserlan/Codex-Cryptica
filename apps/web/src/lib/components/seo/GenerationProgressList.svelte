<script lang="ts">
  import type { OneShotProgressStep } from "generator-engine/one-shot-staged";

  type ProgressVariant = "surface" | "chrome";

  let {
    steps,
    variant = "surface",
  }: {
    steps: OneShotProgressStep[];
    variant?: ProgressVariant;
  } = $props();

  const ICONS: Record<
    ProgressVariant,
    Record<OneShotProgressStep["status"], string>
  > = {
    surface: {
      done: "icon-[lucide--check] text-theme-primary",
      active: "icon-[lucide--loader-2] animate-spin text-theme-primary",
      pending: "icon-[lucide--circle] text-theme-muted/60",
      fallback: "icon-[lucide--triangle-alert] text-theme-warning",
      skipped: "icon-[lucide--minus] text-theme-muted",
    },
    chrome: {
      done: "icon-[lucide--check] text-chrome-accent",
      active: "icon-[lucide--loader-2] animate-spin text-chrome-accent",
      pending: "icon-[lucide--circle] text-chrome-muted",
      fallback: "icon-[lucide--triangle-alert] text-chrome-accent",
      skipped: "icon-[lucide--minus] text-chrome-muted",
    },
  };

  const TONES = {
    surface: {
      list: "",
      activeText: "text-theme-text",
      mutedText: "text-theme-muted",
    },
    chrome: {
      list: "text-chrome-text",
      activeText: "text-chrome-text",
      mutedText: "text-chrome-muted",
    },
  } as const;

  const NOTES: Partial<Record<OneShotProgressStep["status"], string>> = {
    fallback: "used a template",
    skipped: "skipped",
  };

  const icons = $derived(ICONS[variant]);
  const tones = $derived(TONES[variant]);
</script>

<ol
  class="flex flex-col gap-1.5 text-xs {tones.list}"
  data-testid="generation-progress"
>
  {#each steps as step (step.id)}
    <li
      class="flex items-center gap-2 {step.status === 'active'
        ? `${tones.activeText} font-bold`
        : step.status === 'pending'
          ? tones.mutedText
          : ''}"
      aria-current={step.status === "active" ? "step" : undefined}
    >
      <span class="{icons[step.status]} h-3.5 w-3.5 shrink-0" aria-hidden="true"
      ></span>
      <span>
        {step.label}{#if step.detail}<span class={tones.mutedText}>
            · {step.detail}</span
          >{/if}{#if NOTES[step.status] && !step.detail}<span
            class={tones.mutedText}
          >
            · {NOTES[step.status]}</span
          >{/if}
      </span>
      <span class="sr-only">({step.status})</span>
    </li>
  {/each}
</ol>
