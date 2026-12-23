<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";

  const cleanBase = basePath();
  let {
    relatedLinks,
    galleryHref = undefined,
  }: {
    relatedLinks: { href: string; label: string }[];
    galleryHref?: string;
  } = $props();
</script>

{#if relatedLinks.length > 0 || galleryHref}
  <section
    class="border-t border-theme-border/40 px-6 py-12 text-center bg-theme-surface/5"
    style="content-visibility: auto; contain-intrinsic-size: auto 180px;"
  >
    <div class="max-w-4xl mx-auto">
      {#if relatedLinks.length > 0}
        <h2
          class="font-header font-bold text-base md:text-sm uppercase tracking-widest text-theme-text mb-6"
        >
          More RPG Worldbuilding Tools
        </h2>
        <div class="flex flex-wrap justify-center gap-3">
          {#each relatedLinks as link (link.href)}
            <a
              href="{cleanBase}{link.href}"
              class="px-4 py-2 bg-theme-surface/30 border border-theme-border/40 hover:border-theme-primary/60 text-base md:text-sm leading-snug font-bold uppercase tracking-wider text-theme-text rounded-full shadow-sm hover:bg-theme-surface/50 transition-all flex items-center gap-1.5 min-w-0 max-w-full"
            >
              <span>{link.label}</span>
              <span
                class="icon-[lucide--arrow-right] w-3.5 h-3.5 shrink-0"
                aria-hidden="true"
              ></span>
            </a>
          {/each}
        </div>
      {/if}
      {#if galleryHref}
        <div
          class="flex justify-center {relatedLinks.length > 0 ? 'mt-6' : ''}"
        >
          <a
            href="{cleanBase}{galleryHref}"
            class="px-4 py-2 bg-theme-surface/30 border border-theme-border/40 hover:border-theme-primary/60 text-base md:text-sm leading-snug font-bold uppercase tracking-wider text-theme-text rounded-full shadow-sm hover:bg-theme-surface/50 transition-all flex items-center gap-1.5 min-w-0 max-w-full"
          >
            <span
              class="icon-[lucide--images] h-4 w-4 shrink-0"
              aria-hidden="true"
            ></span>
            <span>See what others made</span>
          </a>
        </div>
      {/if}
    </div>
  </section>
{/if}
