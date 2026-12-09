<script lang="ts">
  import { onMount } from "svelte";
  import { basePath } from "#lib/utils/base-path.js";
  import SeoHead from "#lib/components/seo/SeoHead.svelte";
  import { buildAbsoluteUrl } from "#lib/seo/site.js";
  import {
    MAGIC_EVALUATION_DIMENSIONS,
    buildWorksheetMarkdown,
    clearWorksheetDraft,
    createBlankWorksheetDraft,
    hasWorksheetContent,
    loadWorksheetDraft,
    saveWorksheetDraft,
    type MagicWorksheetDraft,
  } from "#lib/content/resources/magic-system-evaluation-worksheet.js";
  import {
    buildMagicWorksheetBreadcrumbJsonLd,
    buildMagicWorksheetJsonLd,
  } from "#lib/content/resources/json-ld.js";
  import MagicSystemWorksheetForm from "#lib/components/resources/MagicSystemWorksheetForm.svelte";
  import MagicSystemWorkedExample from "#lib/components/resources/MagicSystemWorkedExample.svelte";
  import { createDynamicCopier } from "#lib/components/resources/worksheet-copier.svelte.js";

  const cleanBase = basePath();

  const TITLE = "Magic System Evaluation Worksheet";
  const DESCRIPTION =
    "Free, reusable, copyable and print-friendly self-assessment worksheet across ten dimensions for evaluating hard, soft, or hybrid magic systems locally without an account or AI.";

  let draft = $state<MagicWorksheetDraft>(createBlankWorksheetDraft());
  let includeExampleInPrint = $state(false);
  let resetNotice = $state("");
  let canSaveLocally = false;

  onMount(() => {
    draft = loadWorksheetDraft();
    canSaveLocally = true;
  });

  const hasContent = $derived(hasWorksheetContent(draft));

  const worksheetCopier = createDynamicCopier(
    () =>
      buildWorksheetMarkdown($state.snapshot(draft) as MagicWorksheetDraft, {
        includePrompts: true,
      }),
    {
      successMessage: "Worksheet Markdown copied to clipboard.",
      errorMessage:
        "Clipboard copy is unavailable. Select and copy the Markdown manually below.",
    },
  );

  const copyLabel = $derived(
    worksheetCopier.label(
      "Copy as Markdown",
      "Copied Markdown",
      "Copy failed — select below",
    ),
  );

  function handleDraftChange() {
    resetNotice = "";
    if (canSaveLocally) {
      saveWorksheetDraft($state.snapshot(draft) as MagicWorksheetDraft);
    }
  }

  function handleReset() {
    draft = createBlankWorksheetDraft();
    clearWorksheetDraft();
    worksheetCopier.clearFallback();
    resetNotice = "Worksheet cleared to a blank template.";
  }

  function handlePrint() {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
  }

  const PAIRED_GUIDES = [
    {
      href: "/answers/how-do-you-create-a-magic-system",
      title: "How do you create a magic system?",
      summary:
        "Build sources, limits, costs, and institutional ripples from scratch.",
    },
    {
      href: "/answers/how-common-should-magic-be-in-a-fantasy-world",
      title: "How common should magic be in a fantasy world?",
      summary:
        "Audit aptitude, training bottlenecks, service capacity, and regional access.",
    },
    {
      href: "/answers/how-does-magic-change-society-in-a-fantasy-world",
      title: "How does magic change society in a fantasy world?",
      summary:
        "Trace magic through schooling, work, faith, law, war, and status.",
    },
    {
      href: "/answers/how-does-magic-affect-politics-and-government",
      title: "How does magic affect politics and government?",
      summary:
        "Test courts, licensing, counters, policing, and succession against your rules.",
    },
    {
      href: "/answers/how-does-magic-create-social-classes-and-inequality",
      title: "How does magic create social classes and inequality?",
      summary:
        "Examine how reagent wealth, dynasties, and guilds stratify society.",
    },
    {
      href: "/answers/how-should-magic-have-been-discovered-in-my-world",
      title: "How should magic have been discovered in my world?",
      summary:
        "Connect how mortals learned magic to who guards or forbids it now.",
    },
    {
      href: "/answers/how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
      title: "Handling divination magic in mysteries",
      summary:
        "Check whether information spells preserve agency and real uncertainty.",
    },
    {
      href: "/answers/how-to-keep-character-death-meaningful-with-resurrection",
      title: "Keeping death meaningful when resurrection exists",
      summary:
        "Test revival rules, access, and social stakes before play begins.",
    },
  ] as const;

  const RELATED_TOOLS = [
    {
      href: "/generators/magic-item",
      title: "Magic item generator",
      summary:
        "Draft enchanted relics and catalysts with flaws that fit your rules.",
    },
    {
      href: "/generators/tome",
      title: "Tome & forbidden book generator",
      summary:
        "Create grimoires and research logs with provenance, claims, and risks.",
    },
    {
      href: "/tools/idea-developer",
      title: "RPG Idea Developer",
      summary:
        "Challenge or refine a campaign premise while keeping its core intact.",
    },
    {
      href: "/worldbuilding-tool",
      title: "Codex Cryptica worldbuilding tool",
      summary:
        "Keep magical rules, guilds, and counters linked inside a local vault.",
    },
  ] as const;
</script>

<SeoHead
  title="{TITLE} | Codex Cryptica"
  description={DESCRIPTION}
  canonicalUrl={buildAbsoluteUrl(
    "/resources/magic-system-evaluation-worksheet",
  )}
  keywords={[
    "magic system evaluation worksheet",
    "magic system self assessment",
    "magic system audit checklist",
    "worldbuilding magic worksheet",
  ]}
  jsonLd={[
    buildMagicWorksheetJsonLd(MAGIC_EVALUATION_DIMENSIONS),
    buildMagicWorksheetBreadcrumbJsonLd(),
  ]}
/>

<div
  class="bg-theme-bg text-theme-text font-body selection:bg-theme-primary selection:text-theme-on-primary print:bg-white print:text-black"
  style:background-image="var(--bg-texture-overlay)"
>
  <div
    class="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-20 lg:px-8 print:max-w-none print:px-0 print:py-0"
  >
    <nav aria-label="Breadcrumb" class="mb-8 print:hidden">
      <a
        href="{cleanBase}/explore"
        class="inline-flex items-center gap-2 font-mono text-xs text-theme-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      >
        <span class="icon-[lucide--arrow-left] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Explore
      </a>
    </nav>

    <header class="mb-8 max-w-3xl print:mb-6">
      <p
        class="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-theme-text print:text-black"
      >
        Free Printable &amp; Copyable Resource · Local Only
      </p>
      <h1
        class="font-header text-3xl font-bold tracking-tight text-theme-text sm:text-5xl print:text-3xl print:text-black"
      >
        {TITLE}
      </h1>
      <p
        class="mt-4 text-lg leading-relaxed text-theme-text print:text-sm print:text-black"
      >
        Audit a hard, soft, or hybrid magic system against your own intended
        design goals. Fill it out in this browser (saved only on your device),
        copy clean Markdown into your notes, or print a clean copy to PDF —
        usable completely offline without an account or AI.
      </p>
    </header>

    <!-- Primary Worksheet Toolbar -->
    <div
      class="mb-8 rounded-xl border border-theme-border bg-theme-surface p-4 sm:p-5 print:hidden"
      data-testid="worksheet-toolbar"
    >
      <div class="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onclick={worksheetCopier.copy}
          class="inline-flex min-h-11 items-center gap-2 rounded-xl bg-theme-primary px-5 py-2.5 text-sm font-semibold text-theme-on-primary transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        >
          <span
            class="{worksheetCopier.state === 'copied'
              ? 'icon-[lucide--check]'
              : 'icon-[lucide--copy]'} h-4 w-4"
            aria-hidden="true"
          ></span>
          {copyLabel}
        </button>

        <button
          type="button"
          onclick={handlePrint}
          class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-theme-text/75 bg-theme-bg px-4 py-2.5 text-sm font-semibold text-theme-text transition-colors hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
        >
          <span class="icon-[lucide--printer] h-4 w-4" aria-hidden="true"
          ></span>
          Print / Save as PDF
        </button>

        {#if hasContent}
          <button
            type="button"
            onclick={handleReset}
            class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-theme-text/75 bg-theme-bg px-4 py-2.5 text-sm font-semibold text-theme-text transition-colors hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
          >
            <span class="icon-[lucide--rotate-ccw] h-4 w-4" aria-hidden="true"
            ></span>
            Reset worksheet
          </button>
        {/if}

        <label
          class="ml-auto inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-theme-text"
        >
          <input
            type="checkbox"
            bind:checked={includeExampleInPrint}
            class="h-4 w-4 accent-current"
          />
          <span>Include worked example when printing</span>
        </label>
      </div>

      <p class="mt-3 text-sm text-theme-text">
        <strong>How to use this:</strong> there is
        <strong>no universal pass score</strong>. Write down evidence from real
        scenes or table rulings, mark
        <strong>N/A</strong> wherever a dimension does not serve your magic's intent
        (for example, explicit costs or progression tiers in a soft mystery system),
        and leave with 1 to 3 concrete revisions.
      </p>

      <div class="sr-only" role="status" aria-live="polite">
        {worksheetCopier.announcement || resetNotice}
      </div>

      {#if worksheetCopier.state === "error"}
        <p class="mt-3 text-sm font-semibold text-theme-text" role="alert">
          Could not write directly to the clipboard. Use the manual Markdown box
          below to copy your worksheet.
        </p>
      {/if}

      {#if worksheetCopier.manualFallbackText}
        <div
          class="mt-3 rounded-lg border border-theme-border bg-theme-bg p-4"
          data-testid="worksheet-copy-fallback"
        >
          <label
            for="worksheet-manual-copy"
            class="block text-sm font-semibold text-theme-text"
          >
            Manual Markdown copy
          </label>
          <textarea
            id="worksheet-manual-copy"
            readonly
            rows="8"
            class="mt-2 w-full rounded border border-theme-text/75 bg-theme-surface p-2 font-mono text-xs text-theme-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
            onfocus={(e) => e.currentTarget.select()}
            >{worksheetCopier.manualFallbackText}</textarea
          >
          <button
            type="button"
            onclick={worksheetCopier.clearFallback}
            class="mt-2 rounded border border-theme-text/75 bg-theme-surface px-3 py-1.5 text-sm text-theme-text hover:border-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
          >
            Close
          </button>
        </div>
      {/if}
    </div>

    <div class="lg:grid lg:grid-cols-12 lg:gap-x-12 xl:gap-x-16 print:block">
      <div class="min-w-0 lg:col-span-8 print:w-full">
        <MagicSystemWorksheetForm bind:draft onChange={handleDraftChange} />
        <MagicSystemWorkedExample includeInPrint={includeExampleInPrint} />
      </div>

      <!-- Paired Worldbuilding Guides & Tools -->
      <aside
        class="mt-10 lg:col-span-4 lg:mt-0 lg:self-start lg:sticky lg:top-24 print:hidden"
        aria-labelledby="worksheet-next-steps"
        data-testid="worksheet-next-steps"
      >
        <div
          class="rounded-xl border border-theme-border bg-theme-surface p-5 shadow-sm"
          style:background-image="var(--bg-texture-overlay)"
        >
          <h2
            id="worksheet-next-steps"
            class="font-header text-xl font-bold text-theme-text"
          >
            Dig deeper into problem dimensions
          </h2>
          <p class="mt-2 text-base leading-relaxed text-theme-text">
            When the worksheet flags a gap in prevalence, courts, access, or
            information spells, these guides cover how to fix it.
          </p>

          <ul class="mt-4 list-none border-l border-theme-border">
            {#each PAIRED_GUIDES as guide (guide.href)}
              <li>
                <a
                  href="{cleanBase}{guide.href}"
                  class="group -ml-px block border-l border-transparent py-1.5 pl-3 transition-colors hover:border-theme-primary"
                >
                  <span
                    class="block font-header text-base font-bold leading-snug text-theme-text underline-offset-4 group-hover:underline"
                  >
                    {guide.title}
                  </span>
                  <span class="block text-sm leading-snug text-theme-text">
                    {guide.summary}
                  </span>
                </a>
              </li>
            {/each}
          </ul>

          <h3
            class="mt-6 border-t border-theme-border pt-4 font-header text-lg font-bold text-theme-text"
          >
            Put revisions into your campaign
          </h3>
          <ul class="mt-3 list-none border-l border-theme-border">
            {#each RELATED_TOOLS as tool (tool.href)}
              <li>
                <a
                  href="{cleanBase}{tool.href}"
                  class="group -ml-px block border-l border-transparent py-1.5 pl-3 transition-colors hover:border-theme-primary"
                >
                  <span
                    class="block font-header text-base font-bold leading-snug text-theme-text underline-offset-4 group-hover:underline"
                  >
                    {tool.title}
                  </span>
                  <span class="block text-sm leading-snug text-theme-text">
                    {tool.summary}
                  </span>
                </a>
              </li>
            {/each}
          </ul>
        </div>
      </aside>
    </div>
  </div>
</div>

<style>
  @page {
    margin: 1.5cm;
  }

  @media print {
    :global(html body) {
      background: Canvas;
      color: CanvasText;
      background-image: none;
    }

    :global(header.chrome-shield),
    :global(footer.chrome-shield),
    :global(footer.chrome-shield + div.flex) {
      display: none;
    }
  }
</style>
