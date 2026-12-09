<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";
  import { createCopier } from "./copy-feedback.svelte.js";
  import {
    STAGED_ANCHOR,
    STAGED_ASSEMBLE_SCRIPT,
    STAGED_CHECK_SCRIPT,
    STAGED_COVERAGE_INTRO,
    STAGED_COVERAGE_PROMPT,
    STAGED_FAILURE_MODES,
    STAGED_INVENTORY_PROMPT,
    STAGED_MANIFEST_EXAMPLE,
    STAGED_NEW_CHAT_PROMPT,
    STAGED_PART_INVENTORY_PROMPT,
    STAGED_RECONCILE_INVENTORY_PROMPT,
    STAGED_RECONCILE_SCRIPT,
    STAGED_SAME_CHAT_PROMPT,
  } from "./staged-conversion.js";

  type Stage =
    | { id: "chunk"; title: string; intro: string }
    | {
        id: "inventory" | "coverage";
        title: string;
        intro: string;
        text: string;
        button: string;
        copier: ReturnType<typeof createCopier>;
      };

  type SectionOption =
    | {
        id: "same-chat";
        title: string;
        help: string;
        text: string;
        button: string;
        copier: ReturnType<typeof createCopier>;
      }
    | {
        id: "new-chat";
        title: string;
        help: string;
        steps: string[];
        text: string;
        button: string;
        copier: ReturnType<typeof createCopier>;
      };

  const stages: Stage[] = [
    {
      id: "inventory",
      title: "1. Inventory the source",
      intro:
        "Start a chat, attach the adventure and send this. You get the checkpoint manifest as JSON: the locked metadata, the sections with page ranges, the ids each section owns and one id for each recurring character, faction and place. Save it as manifest.json. Check the page count it reports against the real one.",
      text: STAGED_INVENTORY_PROMPT,
      button: "Copy inventory prompt",
      copier: createCopier(STAGED_INVENTORY_PROMPT),
    },
    {
      id: "chunk",
      title: "2. Convert one section at a time",
      intro:
        "Use the same chat if it still has the complete conversion prompt, manifest and source. For a fresh chat, attach the section and provide all four items in the new-chat handoff. Save the JSON result as the manifest's chunk file; keep the completion delta separate and merge it into your saved manifest.",
    },
    {
      id: "coverage",
      title: "3. Check coverage against the inventory",
      intro: STAGED_COVERAGE_INTRO,
      text: STAGED_COVERAGE_PROMPT,
      button: "Copy coverage prompt",
      copier: createCopier(STAGED_COVERAGE_PROMPT),
    },
  ];

  const sectionOptions: SectionOption[] = [
    {
      id: "same-chat",
      title: "Same chat",
      help: "Use this only when the chat still contains the complete canonical conversion prompt, the checkpoint manifest and the source for this section. Fill in its section key.",
      text: STAGED_SAME_CHAT_PROMPT,
      button: "Copy same-chat section prompt",
      copier: createCopier(STAGED_SAME_CHAT_PROMPT),
    },
    {
      id: "new-chat",
      title: "New chat",
      help: "Do not assume the assistant remembers another chat. In a fresh chat, provide these four things in order:",
      steps: [
        "The complete canonical conversion prompt (or its prompt.txt link)",
        "The checkpoint manifest JSON",
        "The source pages or text for this section",
        "This prompt, with the section key filled in",
      ],
      text: STAGED_NEW_CHAT_PROMPT,
      button: "Copy new-chat section prompt",
      copier: createCopier(STAGED_NEW_CHAT_PROMPT),
    },
  ];

  const cleanBase = basePath();
  const scriptCopier = createCopier(STAGED_ASSEMBLE_SCRIPT);
  const manifestCopier = createCopier(STAGED_MANIFEST_EXAMPLE);
  const checkCopier = createCopier(STAGED_CHECK_SCRIPT);
  const partInventoryCopier = createCopier(STAGED_PART_INVENTORY_PROMPT);
  const reconcilePromptCopier = createCopier(STAGED_RECONCILE_INVENTORY_PROMPT);
  const reconcileScriptCopier = createCopier(STAGED_RECONCILE_SCRIPT);
</script>

{#snippet copyBlock(
  copier: ReturnType<typeof createCopier>,
  button: string,
  text: string,
  wrap = true,
)}
  <button
    type="button"
    onclick={copier.copy}
    class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-theme-text bg-theme-primary/10 px-5 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/20 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
  >
    <span
      class="{copier.state === 'copied'
        ? 'icon-[lucide--check]'
        : 'icon-[lucide--copy]'} h-4 w-4"
      aria-hidden="true"
    ></span>
    {copier.label(button, "Copied")}
  </button>
  <pre
    class="overflow-x-auto rounded-xl border border-theme-border/60 bg-theme-bg/80 p-4 text-xs md:text-sm font-mono text-theme-text leading-relaxed {wrap
      ? 'whitespace-pre-wrap'
      : ''}">{text}</pre>
{/snippet}

{#snippet sectionOption(option: SectionOption)}
  <div class="space-y-3" data-testid="option-{option.id}">
    <h4 class="font-header font-bold text-base text-theme-text">
      {option.title}
    </h4>
    <p class="text-sm text-theme-text/90">{option.help}</p>
    {#if "steps" in option}
      <ol class="list-decimal pl-6 space-y-1 text-sm text-theme-text/90">
        {#each option.steps as step (step)}
          <li>{step}</li>
        {/each}
      </ol>
    {/if}
    {@render copyBlock(option.copier, option.button, option.text)}
  </div>
{/snippet}

{#snippet stageContent(stage: Stage)}
  {#if stage.id === "chunk"}
    {#each sectionOptions as option (option.id)}
      {@render sectionOption(option)}
    {/each}
  {:else if stage.copier && stage.button && stage.text}
    {@render copyBlock(stage.copier, stage.button, stage.text)}
  {/if}
  {#if stage.id === "inventory"}
    <details
      class="group rounded-xl border border-theme-border/60 bg-theme-bg/50"
      data-testid="stage-inventory-parts"
    >
      <summary
        class="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-theme-text select-none hover:bg-theme-primary/10 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
      >
        <span>Very long source? Inventory in parts</span>
        <span
          class="icon-[lucide--chevron-down] h-4 w-4 shrink-0 text-theme-text transition-transform duration-200 motion-reduce:transition-none group-open:rotate-180"
          aria-hidden="true"
        ></span>
      </summary>
      <div class="space-y-6 border-t border-theme-border/40 px-4 py-4">
        <p class="text-sm text-theme-text leading-relaxed">
          For 100–300 page books that are too large to inventory in one reply,
          inventory the source in separate page or chapter ranges and merge the
          parts into one <code class="font-mono">manifest.json</code> before
          starting Stage 2. Every part manifest and the reconciled manifest
          follow the same
          <a
            href="{cleanBase}/schemas/adventure-checkpoint/v1.json"
            class="underline font-semibold">checkpoint schema</a
          >.
        </p>

        <div class="space-y-3" data-testid="stage-inventory-part">
          <p class="font-header font-bold text-base text-theme-text">
            Stage 1a: Inventory one part
          </p>
          <p class="text-sm text-theme-text leading-relaxed">
            Run this once per part (for example, pages 1–80, 81–160, 161–240).
            Part 1 locks <code class="font-mono">metadata</code>; paste that
            exact <code class="font-mono">metadata</code> object into Part 2 and
            later parts, and continue with unused section keys (<code
              class="font-mono">s09</code
            >, …) and chunk files (<code class="font-mono">chunk-09.json</code>,
            …). Save each reply as <code class="font-mono">part-01.json</code>,
            <code class="font-mono">part-02.json</code>, and so on.
          </p>
          {@render copyBlock(
            partInventoryCopier,
            "Copy part inventory prompt",
            STAGED_PART_INVENTORY_PROMPT,
          )}
        </div>

        <div class="space-y-3" data-testid="stage-inventory-reconcile-prompt">
          <p class="font-header font-bold text-base text-theme-text">
            Stage 1b: Reconcile cross-part references
          </p>
          <p class="text-sm text-theme-text leading-relaxed">
            If recurring characters, factions or places span multiple parts, or
            any part recorded cross-part questions in <code class="font-mono"
              >gaps</code
            >, paste all part manifests into a chat with this prompt so every
            shared entity has one canonical ID and one defining
            <code class="font-mono">owner</code> section, with continuous keys and
            no guessed gaps.
          </p>
          {@render copyBlock(
            reconcilePromptCopier,
            "Copy reconcile prompt",
            STAGED_RECONCILE_INVENTORY_PROMPT,
          )}
        </div>

        <div class="space-y-3" data-testid="stage-inventory-reconcile-script">
          <p class="font-header font-bold text-base text-theme-text">
            Verify and merge part manifests into manifest.json
          </p>
          <p class="text-sm text-theme-text leading-relaxed">
            Save this script as <code class="font-mono">reconcile.js</code> and
            run
            <code class="font-mono"
              >node reconcile.js part-01.json part-02.json part-03.json</code
            >. It checks matching <code class="font-mono">metadata</code> and
            <code class="font-mono">source</code>, unique section keys, chunk
            files and owned IDs, consistent
            <code class="font-mono">sharedIds</code>, no overlapping pages and
            no uncovered page gaps across
            <code class="font-mono">1..pageCount</code>. It writes
            <code class="font-mono">manifest.json</code> only when every check passes,
            leaving any existing file untouched on failure.
          </p>
          {@render copyBlock(
            reconcileScriptCopier,
            "Copy reconcile script",
            STAGED_RECONCILE_SCRIPT,
            false,
          )}
        </div>

        <span role="status" class="sr-only">
          {partInventoryCopier.label("Copy part inventory prompt", "Copied")}.
          {reconcilePromptCopier.label("Copy reconcile prompt", "Copied")}.
          {reconcileScriptCopier.label("Copy reconcile script", "Copied")}
        </span>
      </div>
    </details>
  {/if}
  {#if stage.id === "coverage"}
    <button
      type="button"
      onclick={checkCopier.copy}
      class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-theme-text bg-theme-primary/10 px-5 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/20 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    >
      <span
        class="{checkCopier.state === 'copied'
          ? 'icon-[lucide--check]'
          : 'icon-[lucide--copy]'} h-4 w-4"
        aria-hidden="true"
      ></span>
      {checkCopier.label("Copy check script", "Copied")}
    </button>
    <pre
      class="overflow-x-auto rounded-xl border border-theme-border/60 bg-theme-bg/80 p-4 text-xs md:text-sm font-mono text-theme-text/90 leading-relaxed">{STAGED_CHECK_SCRIPT}</pre>
  {/if}
{/snippet}

<section
  id={STAGED_ANCHOR}
  aria-labelledby="long-adventures-heading"
  class="scroll-mt-6 rounded-2xl border border-theme-border/60 bg-theme-surface/35 p-6 space-y-6"
>
  <div class="space-y-2">
    <h2
      id="long-adventures-heading"
      class="font-header font-bold text-2xl text-theme-text"
    >
      Long adventures: convert in stages
    </h2>
    <p class="text-sm md:text-base text-theme-text/90 leading-relaxed">
      A long PDF can be too much for one reply. Instead of letting an assistant
      cut the result short, work in bounded passes: <strong
        >inventory → convert section by section → check coverage → assemble →
        import</strong
      >. Conversion runs in the assistant you choose. Hosted assistants may
      process your source on their servers; local models can process it on your
      device. This page converts nothing, and Codex Cryptica imports and checks
      the finished JSON on your device without receiving the original source.
    </p>
    <p class="text-sm md:text-base text-theme-text font-semibold">
      Do not trust an assistant that says it processed the whole upload. Check
      its work against the inventory and the page numbers in each entry.
    </p>
  </div>

  <div class="space-y-3">
    <h3 class="font-header font-bold text-lg text-theme-text">
      What went wrong? Three different problems
    </h3>
    <div class="overflow-x-auto">
      <table class="w-full text-left text-sm border-collapse">
        <thead>
          <tr class="border-b border-theme-border/60 text-theme-text/90">
            <th class="py-2 pr-4">Problem</th>
            <th class="py-2 pr-4">What you see</th>
            <th class="py-2">What to do</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-theme-border/40 align-top">
          {#each STAGED_FAILURE_MODES as mode (mode.problem)}
            <tr>
              <th scope="row" class="py-2.5 pr-4 font-semibold text-theme-text"
                >{mode.problem}</th
              >
              <td class="py-2.5 pr-4 text-theme-text/90">{mode.signs}</td>
              <td class="py-2.5 text-theme-text/90">{mode.fix}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="text-sm text-theme-text/90">
      If a part cannot be read or converted, leave it out and say so. An
      incomplete conversion that is labelled incomplete is fine; a finished-
      looking one with invented material is not.
    </p>
  </div>

  <div class="space-y-3" data-testid="stage-manifest">
    <h3 class="font-header font-bold text-lg text-theme-text">
      The checkpoint manifest
    </h3>
    <p class="text-sm text-theme-text/90">
      Stage 1 produces one small checkpoint file, the manifest. It holds the
      locked metadata, the sections, which section owns each id, the expected
      counts, the completed chunks, pending references and gaps. It is a
      separate file: never paste it into, or import it as, the adventure JSON.
      Its format is published as a
      <a
        href="/schemas/adventure-checkpoint/v1.json"
        class="underline font-semibold">JSON Schema</a
      >. Because the manifest carries everything, each later pass works in a
      fresh chat or a different assistant.
    </p>
    <ul class="list-disc pl-5 text-sm text-theme-text/90 space-y-1">
      <li>
        <code class="font-mono">partial</code>: some sections are not done yet.
        This is honest, and fine to resume.
      </li>
      <li>
        <code class="font-mono">failed</code>: a pass could not convert its
        section. Name the section and redo it in smaller pieces.
      </li>
      <li>
        <code class="font-mono">complete</code>: only after the check script
        passes with no problems.
      </li>
    </ul>
    <p class="text-sm text-theme-text/90">
      After each pass, merge its completion delta into your saved manifest's
      <code class="font-mono">completed</code>,
      <code class="font-mono">pending</code> and
      <code class="font-mono">gaps</code>. The rest of the manifest is never
      regenerated.
    </p>
    <button
      type="button"
      onclick={manifestCopier.copy}
      class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-theme-text bg-theme-primary/10 px-5 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/20 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    >
      <span
        class="{manifestCopier.state === 'copied'
          ? 'icon-[lucide--check]'
          : 'icon-[lucide--copy]'} h-4 w-4"
        aria-hidden="true"
      ></span>
      {manifestCopier.label("Copy example manifest", "Copied")}
    </button>
    <pre
      class="overflow-x-auto rounded-xl border border-theme-border/60 bg-theme-bg/80 p-4 text-xs md:text-sm font-mono text-theme-text/90 whitespace-pre-wrap leading-relaxed">{STAGED_MANIFEST_EXAMPLE}</pre>
  </div>

  {#each stages as stage (stage.id)}
    <div class="space-y-3" data-testid="stage-{stage.id}">
      <h3 class="font-header font-bold text-lg text-theme-text">
        {stage.title}
      </h3>
      <p class="text-sm text-theme-text/90">{stage.intro}</p>
      {@render stageContent(stage)}
    </div>
  {/each}

  <div class="space-y-3" data-testid="stage-assemble">
    <h3 class="font-header font-bold text-lg text-theme-text">
      4. Assemble the sections into one file
    </h3>
    <p class="text-sm text-theme-text/90">
      Do not ask an assistant to merge everything in one reply: the result may
      be too large and may quietly drop entries. This small script does it
      exactly. It keeps every entry and its <code class="font-mono"
        >sourceRef</code
      >. Each id must be unique across all collections. Identical repeats in the
      same collection are merged and reported. The script stops with an error if
      an id is reused in another collection or defined differently. It never
      invents a link, and it does not check completeness: use the Stage 3 check
      for that. If you do not use Node, ask a code-capable assistant to run it
      on your files. Save the script as
      <code class="font-mono">assemble.js</code>
      and run
      <code class="font-mono">node assemble.js chunk-01.json chunk-02.json</code
      >
      (adding all your chunk files). It writes
      <code class="font-mono">adventure.json</code> only when assembly succeeds, preserving
      an existing file if a check fails.
    </p>
    <button
      type="button"
      onclick={scriptCopier.copy}
      class="inline-flex min-h-11 items-center gap-2 rounded-xl border border-theme-text bg-theme-primary/10 px-5 py-2 text-sm font-semibold text-theme-text hover:bg-theme-primary/20 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    >
      <span
        class="{scriptCopier.state === 'copied'
          ? 'icon-[lucide--check]'
          : 'icon-[lucide--copy]'} h-4 w-4"
        aria-hidden="true"
      ></span>
      {scriptCopier.label("Copy assemble script", "Copied")}
    </button>
    <pre
      class="overflow-x-auto rounded-xl border border-theme-border/60 bg-theme-bg/80 p-4 text-xs md:text-sm font-mono text-theme-text/90 leading-relaxed">{STAGED_ASSEMBLE_SCRIPT}</pre>
  </div>

  <div class="space-y-2" data-testid="stage-import">
    <h3 class="font-header font-bold text-lg text-theme-text">
      5. Import and fix what it reports
    </h3>
    <p class="text-sm text-theme-text/90">
      Import <code class="font-mono">adventure.json</code> as described above. Codex
      Cryptica checks every id and cross-reference and names the exact field that
      is wrong. Send that message and the matching section's file back to your assistant
      and redo only that section, then assemble again.
    </p>
  </div>
</section>
