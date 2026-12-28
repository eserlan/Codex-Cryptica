<script lang="ts">
  import { onDestroy } from "svelte";
  import { stripExcerptSyntax, type RecentActivity } from "@codex/vault-engine";
  import { vault } from "#lib/stores/vault.svelte.js";
  import { categories } from "#lib/stores/categories.svelte.js";
  import { getIconClass } from "#lib/utils/icon.js";
  import { renderMarkdown } from "#lib/utils/markdown.js";
  import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
  import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
  import { systemClock } from "#lib/utils/runtime-deps.js";

  let { activity }: { activity: RecentActivity } = $props();
  let imageUrl = $state("");
  let clickTimer: ReturnType<typeof setTimeout> | null = null;

  const relativeTime = $derived.by(() => {
    const diffMs = systemClock.now() - activity.lastModified;
    const diffMinutes = Math.round(diffMs / 60000);
    const diffHours = Math.round(diffMinutes / 60);
    const diffDays = Math.round(diffHours / 24);

    const formatter = new Intl.RelativeTimeFormat(undefined, {
      numeric: "auto",
    });

    if (Math.abs(diffMinutes) < 60)
      return formatter.format(-diffMinutes, "minute");
    if (Math.abs(diffHours) < 24) return formatter.format(-diffHours, "hour");
    return formatter.format(-diffDays, "day");
  });

  const excerpt = $derived(
    (activity.excerpt ? stripExcerptSyntax(activity.excerpt) : "") ||
      "No excerpt available yet.",
  );
  const renderedExcerpt = $derived(
    excerpt ? renderMarkdown(excerpt, { inline: true }) : "",
  );
  const category = $derived(
    activity.type ? categories.getCategory(activity.type) : undefined,
  );

  const openInGraph = () => {
    onboardingStore.dismissWorldPage();
    vault.selectedEntityId = activity.id;
  };

  const openInZenMode = () => {
    onboardingStore.dismissWorldPage();
    vault.selectedEntityId = activity.id;
    modalUIStore.openZenMode(activity.id);
  };

  const handleCardClick = (event: MouseEvent) => {
    if (event.detail > 1) return;
    if (clickTimer) clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      openInGraph();
      clickTimer = null;
    }, 320);
  };

  const handleCardDoubleClick = () => {
    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = null;
    }
    openInZenMode();
  };

  onDestroy(() => {
    if (clickTimer) clearTimeout(clickTimer);
  });

  $effect(() => {
    const imagePath = activity.thumbnail || activity.image || "";
    let stale = false;

    if (!imagePath) {
      imageUrl = "";
      return;
    }

    void vault.resolveImageUrl(imagePath).then((url) => {
      if (!stale) imageUrl = url;
    });

    return () => {
      stale = true;
    };
  });
</script>

<article
  class="group relative overflow-hidden rounded-2xl border border-theme-border/80 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.08),transparent_48%),linear-gradient(180deg,color-mix(in_srgb,var(--color-theme-surface)_82%,black),color-mix(in_srgb,var(--color-theme-bg)_92%,black))] max-md:bg-none max-md:bg-theme-surface text-theme-text shadow-[0_12px_40px_rgba(0,0,0,0.18)] transition-all hover:-translate-y-0.5 hover:border-theme-primary/55 hover:shadow-[0_18px_48px_rgba(0,0,0,0.24)]"
  data-testid="entity-card"
>
  {#if imageUrl}
    <div
      class="bg-cover bg-center max-md:h-36 md:absolute md:inset-0 md:scale-105"
      data-testid="entity-card-image"
      style={`background-image: url("${imageUrl}")`}
    ></div>
    <div
      class="max-md:hidden absolute inset-0 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--color-theme-primary)_8%,transparent),rgba(2,6,23,0.14),rgba(2,6,23,0.68))]"
    ></div>
    <div
      class="max-md:hidden absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.08),transparent_46%)]"
    ></div>
    <div
      class="max-md:hidden absolute inset-0 border border-theme-border/40"
    ></div>
  {:else}
    <div
      class="max-md:hidden absolute inset-0 bg-[radial-gradient(circle_at_top,color-mix(in_srgb,var(--color-theme-primary)_18%,transparent),transparent_52%),linear-gradient(180deg,color-mix(in_srgb,var(--color-theme-surface)_78%,black),color-mix(in_srgb,var(--color-theme-bg)_94%,black))]"
      data-testid="entity-card-placeholder"
    ></div>
    <div
      class="max-md:hidden absolute inset-0 bg-[linear-gradient(transparent_0,color-mix(in_srgb,var(--color-theme-primary)_12%,transparent)_1px,transparent_1px),linear-gradient(90deg,transparent_0,color-mix(in_srgb,var(--color-theme-primary)_12%,transparent)_1px,transparent_1px)] bg-[size:20px_20px] opacity-40"
    ></div>
    <div
      class="max-md:hidden absolute inset-x-0 top-[12%] h-[58%] flex items-center justify-center"
    >
      <div
        class="flex h-28 w-28 items-center justify-center rounded-full border border-theme-primary/30 bg-[color-mix(in_srgb,var(--color-theme-primary)_14%,transparent)] text-theme-primary/75 shadow-[0_0_60px_color-mix(in_srgb,var(--color-theme-primary)_18%,transparent)] backdrop-blur-sm"
      >
        <span
          class="{getIconClass(category?.icon)} h-14 w-14"
          data-testid="entity-card-placeholder-icon"
        ></span>
      </div>
    </div>
  {/if}

  <button
    type="button"
    class={`absolute inset-0 z-30 h-full w-full cursor-pointer text-left focus:outline-none ${imageUrl ? "" : ""}`}
    aria-label={`Open ${activity.title} in the graph`}
    onclick={handleCardClick}
    ondblclick={handleCardDoubleClick}
  >
    <span class="sr-only">Open {activity.title} in the graph</span>
  </button>

  <div
    class="relative z-20 flex flex-col justify-between max-md:gap-2 max-md:p-4 md:h-full md:min-h-[17rem]"
  >
    <div class="md:p-3">
      <header
        class="flex items-center justify-between gap-3 rounded-2xl border border-theme-primary/15 bg-[color-mix(in_srgb,var(--color-theme-bg)_74%,transparent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] max-md:panel-flat md:px-3 md:py-2 md:backdrop-blur-md"
      >
        <div
          class="min-w-0 flex items-center gap-1.5 text-theme-primary/90 flex-1"
        >
          <span
            class="{getIconClass(
              category?.icon,
            )} h-3.5 w-3.5 shrink-0 drop-shadow-[0_0_0.35px_currentColor]"
            data-testid="entity-card-category-icon"
          ></span>
          <h3
            class="min-w-0 font-header text-sm md:text-base uppercase tracking-[0.14em] text-theme-text max-md:line-clamp-2 md:truncate"
          >
            {activity.title}
          </h3>
        </div>
        <span class="shrink-0 text-micro text-theme-muted whitespace-nowrap">
          {relativeTime}
        </span>
      </header>
    </div>

    <div class="md:p-3">
      <div
        class="rounded-xl border border-theme-border/50 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--color-theme-bg)_78%,transparent),color-mix(in_srgb,var(--color-theme-surface)_76%,transparent))] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] max-md:panel-flat max-md:bg-none md:p-3 md:backdrop-blur-md"
      >
        <p
          class="text-sm leading-relaxed md:min-h-[4.5rem] text-theme-text/95 line-clamp-3 md:line-clamp-4"
        >
          {@html renderedExcerpt}
        </p>

        {#if (activity.labels || []).length > 0}
          <div class="mt-3 flex flex-wrap md:mt-4 gap-2">
            {#each activity.labels || [] as label}
              <span
                class="rounded-full border border-theme-primary/20 bg-[color-mix(in_srgb,var(--color-theme-primary)_10%,var(--color-theme-bg))] px-2 py-1 text-micro uppercase tracking-[0.16em] text-theme-secondary backdrop-blur-sm"
              >
                {label}
              </span>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  </div>
</article>
