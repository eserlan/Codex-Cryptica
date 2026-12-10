<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import FaqSection from "#lib/components/seo/FaqSection.svelte";
  import RelatedLinksSection from "#lib/components/seo/RelatedLinksSection.svelte";
  import SeoHead from "#lib/components/seo/SeoHead.svelte";
  import {
    buildBreadcrumbJsonLd,
    buildFaqJsonLd,
    buildSoftwareApplicationJsonLd,
  } from "#lib/components/seo/generator-json-ld.js";
  import MagicAiCritiquePanel from "#lib/components/seo/magic-evaluator/MagicAiCritiquePanel.svelte";
  import MagicDiagnosticSummary from "#lib/components/seo/magic-evaluator/MagicDiagnosticSummary.svelte";
  import MagicDimensionAssessmentList from "#lib/components/seo/magic-evaluator/MagicDimensionAssessmentList.svelte";
  import MagicSystemProfileForm from "#lib/components/seo/magic-evaluator/MagicSystemProfileForm.svelte";
  import { MagicEvaluatorStore } from "#lib/stores/magic-evaluator.svelte.js";
  import { basePath } from "#lib/utils/base-path.js";

  const canonicalPath = "/tools/magic-system-evaluator";
  const pageTitle =
    "Interactive Magic System Evaluator | Hard, Soft & Hybrid Rubric | Codex Cryptica";
  const metaDescription =
    "Evaluate your magic system against ten worldbuilding dimensions tailored to Hard, Soft, or Hybrid design intent. Works offline without signup, exports Markdown and JSON, and saves linked notes to your local Vault.";
  const introTitle = "Magic System Evaluator";

  const store = new MagicEvaluatorStore();

  onMount(() => {
    store.loadDraft();
  });

  onDestroy(() => {
    store.destroy();
  });

  const faqs = [
    {
      question: "Why is there no overall pass score or percentage grade?",
      answer:
        "A single percentage pretends that a mysterious soft-magic system and a tactical hard-magic ruleset are aiming at the same target. This evaluator checks every dimension against your chosen design intent and story or table goals, surfacing conflicts and open priorities instead of a misleading score.",
    },
    {
      question: "When should I mark a dimension N/A?",
      answer:
        "Mark N/A whenever a mechanical check would work against your design intent. For instance, soft magic built around awe or dread often leaves progression ladders or exploit rules N/A, provided you record why the omission is deliberate.",
    },
    {
      question: "Does the evaluator work offline without an account or AI?",
      answer:
        "Yes. Your design profile, ten-dimension self-assessment, intent-aware diagnostics, priority ranking, Markdown/JSON exports, and local draft saving run entirely in your browser with no account and no AI required.",
    },
    {
      question: "What happens if I use the optional AI second opinion?",
      answer:
        "Nothing leaves your device unless you tick the consent checkbox, have an active connection, and click the button yourself. Your system notes and self-assessment are then sent to Google's Gemini API to suggest possible blind spots and test questions; Codex analytics do not collect your text.",
    },
    {
      question: "What does Save to Vault create?",
      answer:
        "Saving opens Codex Cryptica on your device and creates two linked, editable Vault notes: your Magic System note (rules, goals, and key GM notes) and a child Evaluation & Revision Log note holding your ranked priorities, ten-dimension evidence, and accepted quirks.",
    },
  ];

  const relatedLinks = [
    {
      href: "/answers/how-do-you-create-a-magic-system",
      label: "How to create a magic system",
    },
    {
      href: "/answers/how-does-magic-change-society-in-a-fantasy-world",
      label: "How magic changes society",
    },
    {
      href: "/answers/how-does-magic-affect-politics-and-government",
      label: "Magic, politics and government",
    },
    {
      href: "/answers/how-common-should-magic-be-in-a-fantasy-world",
      label: "How common should magic be?",
    },
    {
      href: "/generators/magic-item",
      label: "Magic item generator",
    },
    {
      href: "/tools",
      label: "All prep tools",
    },
  ];

  const jsonLd = [
    buildSoftwareApplicationJsonLd({ canonicalPath, metaDescription }),
    buildBreadcrumbJsonLd({ canonicalPath, introTitle }),
    buildFaqJsonLd(faqs),
  ];
</script>

<SeoHead
  title={pageTitle}
  description={metaDescription}
  canonicalUrl={canonicalPath}
  keywords={[
    "magic system evaluator",
    "evaluate a magic system",
    "hard soft hybrid magic system checklist",
    "worldbuilding magic system rubric",
  ]}
  {jsonLd}
/>

<div
  class="min-h-screen bg-theme-bg text-theme-text font-body"
  style:background-image="var(--bg-texture-overlay)"
>
  <div
    class="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 py-10 sm:py-12 space-y-10"
  >
    <!-- Hero -->
    <header class="max-w-4xl space-y-4">
      <a
        href="{basePath()}/tools"
        class="inline-flex items-center gap-1.5 rounded text-xs font-semibold uppercase tracking-wider text-theme-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      >
        <span class="icon-[lucide--arrow-left] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        All tools
      </a>

      <p
        class="font-mono text-xs font-bold uppercase tracking-[0.24em] text-theme-text"
      >
        Local-First Worldbuilding Tool
      </p>

      <h1
        class="font-header font-bold text-3xl sm:text-4xl lg:text-5xl tracking-tight text-theme-text"
      >
        {introTitle}
      </h1>

      <div
        class="rounded-xl border border-theme-border/70 bg-theme-surface/50 p-4 sm:p-5 space-y-2 max-w-3xl"
      >
        <h2 class="font-header text-base font-bold text-theme-text">
          Test your rules against your own intent — without a misleading score
        </h2>
        <p class="text-sm sm:text-base leading-relaxed text-theme-text">
          Record what your magic is meant to do, work through ten focused
          dimensions with evidence and open questions, mark deliberate <strong
            >N/A</strong
          > boundaries, and turn weak spots into a ranked revision queue. Works completely
          offline with automatic local draft saving, Markdown and JSON export, and
          two-note Vault saving.
        </p>
      </div>
    </header>

    <!-- Interactive Workbench -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
      <div class="lg:col-span-7 space-y-6 min-w-0">
        <MagicSystemProfileForm {store} />
        <MagicDimensionAssessmentList {store} />
      </div>

      <div class="lg:col-span-5 space-y-6 min-w-0">
        <MagicDiagnosticSummary {store} />
        <MagicAiCritiquePanel {store} />
      </div>
    </div>

    <!-- Practical Method Guide -->
    <section
      aria-labelledby="magic-method-guide-heading"
      class="mx-auto max-w-4xl rounded-2xl border border-theme-border bg-theme-surface/70 p-6 sm:p-8 space-y-4"
    >
      <h2
        id="magic-method-guide-heading"
        class="font-header text-2xl font-bold text-theme-text"
      >
        How to get an honest read on a draft magic system
      </h2>
      <div
        class="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm leading-relaxed text-theme-text"
      >
        <div
          class="rounded-xl border border-theme-border bg-theme-bg p-4 space-y-1.5"
        >
          <h3 class="font-header text-base font-bold text-theme-text">
            1. Start from intent
          </h3>
          <p>
            A hard-magic heist system fails if loopholes break tension; a
            soft-magic horror force fails if you turn its mystery into a
            shopping catalogue. Pick your intent before judging any single rule.
          </p>
        </div>
        <div
          class="rounded-xl border border-theme-border bg-theme-bg p-4 space-y-1.5"
        >
          <h3 class="font-header text-base font-bold text-theme-text">
            2. Require evidence
          </h3>
          <p>
            Do not mark a dimension <strong>Fit</strong> from memory alone.
            Quote the actual constraint, price, or countermeasure in your draft
            — and if none exists yet, mark it <strong>Untested</strong> or
            <strong>Needs revision</strong>.
          </p>
        </div>
        <div
          class="rounded-xl border border-theme-border bg-theme-bg p-4 space-y-1.5"
        >
          <h3 class="font-header text-base font-bold text-theme-text">
            3. Prioritise next edits
          </h3>
          <p>
            Rank the two or three revisions that change actual scenes or play
            first, record accepted quirks you are choosing to keep, and read <a
              href="{basePath()}/answers/how-do-you-create-a-magic-system"
              class="rounded underline font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
              >How to create a magic system</a
            > if you are still shaping core costs.
          </p>
        </div>
      </div>
    </section>
  </div>

  <FaqSection {introTitle} {faqs} />
  <RelatedLinksSection {relatedLinks} />
</div>
