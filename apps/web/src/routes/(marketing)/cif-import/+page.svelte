<script lang="ts">
  import { onMount } from "svelte";
  import { basePath } from "#lib/utils/base-path.js";
  import { createCopier } from "../adventure-import/copy-feedback.svelte.js";
  import { prompt } from "./guide.js";
  const base = basePath();
  const promptPath = `${base}/cif-import/prompt.txt`;
  let promptUrl = $state(
    new URL(promptPath, "https://codexcryptica.com/").href,
  );
  onMount(() => {
    promptUrl = new URL(promptPath, document.baseURI).href;
  });
  const copier = createCopier(prompt);
</script>

<svelte:head>
  <title>Generate a CIF 1.0 world file | Codex Cryptica</title>
  <meta
    name="description"
    content="Turn campaign notes into linked Codex Cryptica vault entries with a copyable AI prompt, CIF JSON example and schema."
  />
  <link rel="canonical" href="https://codexcryptica.com/cif-import" />
</svelte:head>

<main
  style:background-image="var(--bg-texture-overlay)"
  class="min-h-screen bg-theme-bg text-theme-text font-body"
>
  <article class="mx-auto max-w-3xl space-y-6 px-5 py-16 leading-relaxed">
    <nav aria-label="Breadcrumb">
      <a class="underline" href="{base}/">Codex Cryptica</a>
      <span aria-hidden="true"> / </span>
      <a class="underline" href="{base}/migrations">Migration Hub</a>
    </nav>
    <h1 class="font-header text-3xl sm:text-4xl lg:text-5xl font-bold">
      Generate a CIF 1.0 world file
    </h1>
    <p>
      Use Codex Interchange Format (CIF) to turn campaign notes into linked
      vault entries. For a playable scenario, use the <a
        class="underline"
        href="{base}/adventure-import">Adventure JSON guide</a
      >.
    </p>
    <h2 class="font-header text-2xl font-bold">
      Give your assistant this instruction
    </h2>
    <blockquote class="border-l-2 border-theme-primary pl-4 break-words">
      Follow <a class="underline" href={promptPath}>{promptUrl}</a> to convert the
      attached notes into world.cif.json. If you cannot read the prompt, ask me to
      paste it.
    </blockquote>
    <p>
      If ChatGPT, Claude, Gemini or your coding agent cannot open links, copy
      the full prompt below. Share only material you’re comfortable sending to
      that provider.
    </p>
    <p>
      Save the result as <code>world.cif.json</code>. In Codex Cryptica, choose
      <strong>Import</strong> and review entries, links and warnings before confirming.
      The import runs on your device.
    </p>
    <div class="flex flex-wrap items-center gap-5">
      <button
        type="button"
        class="rounded-lg bg-theme-primary px-4 py-2 font-semibold text-theme-on-primary hover:underline"
        onclick={copier.copy}
        aria-live="polite"
        >{copier.label(
          "Copy full prompt",
          "Copied",
          "Select the text below",
        )}</button
      >
      <a class="underline" href="{base}/schemas/cif/1.0/manifest.schema.json"
        >CIF 1.0 JSON Schema</a
      >
    </div>
    <pre
      class="rounded-xl border border-theme-primary/30 bg-theme-surface p-5 text-sm leading-relaxed whitespace-pre-wrap break-words">{prompt}</pre>
  </article>
</main>
