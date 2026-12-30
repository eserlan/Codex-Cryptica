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
  <title>Generate a CIF world file | Codex Cryptica</title>
  <meta
    name="description"
    content="Turn campaign notes into linked Codex Cryptica vault entries with a copyable AI prompt, CIF JSON example and schema. Keeps GM secrets apart from player text."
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
      Generate a CIF world file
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
    <h2 class="font-header text-2xl font-bold">Import the file</h2>
    <ol class="list-decimal space-y-2 pl-6">
      <li>
        Save the assistant’s answer as a file ending in <code>.json</code>, for
        example <code>world.cif.json</code>. Keep only the JSON, without any
        text before or after it.
      </li>
      <li>
        Open your vault in Codex Cryptica and choose <strong>Import</strong>.
      </li>
      <li>
        Drop the file on <strong>Codex and CIF files</strong>, on its own. You
        don’t need an AI key.
      </li>
      <li>
        Check the entries, links and warnings, then confirm. Nothing is saved to
        your vault before that, and the import runs on your device.
      </li>
    </ol>
    <p>
      If you get an error, paste it back to the assistant and ask it to correct
      the file.
    </p>
    <h2 class="font-header text-2xl font-bold">Keep secrets with the GM</h2>
    <p>
      CIF 1.1 separates what players may read from what only you may know. The
      prompt asks the assistant to sort your notes this way, so check its
      choices in the review before you import.
    </p>
    <ul class="list-disc space-y-2 pl-6">
      <li>
        <code>summary</code> and <code>content</code> are public text.
      </li>
      <li>
        <code>gmOnlyLore</code> goes to the entry’s GM Notes, which players never
        see.
      </li>
      <li>
        <code>"visibility": "hidden"</code> hides a whole entry, or a single link
        between two entries players know about. It isn’t inherited: mark each entry
        inside a hidden place too.
      </li>
    </ul>
    <p>
      When a newer file updates entries you already have, anything that would
      reveal a hidden entry or link, or replace your GM Notes, waits for you to
      tick it.
    </p>
    <p>
      <strong>The file isn’t encrypted.</strong> Anyone who has it can read the hidden
      parts, so give it to GMs, not players.
    </p>
    <p>
      CIF 1.0 files still import. There, <code>content</code> goes to GM Notes
      and only <code>summary</code> is public, so move any secrets into
      <code>gmOnlyLore</code> before you change a file’s version to 1.1.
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
      <a class="underline" href="{base}/schemas/cif/1.1/manifest.schema.json"
        >CIF 1.1 JSON Schema</a
      >
      <a
        class="underline"
        href="{base}/schemas/cif/1.1/examples/companion.cif.json"
        download>Example companion file</a
      >
      <a class="underline" href="{base}/schemas/cif/1.0/manifest.schema.json"
        >CIF 1.0 JSON Schema</a
      >
    </div>
    <pre
      class="rounded-xl border border-theme-primary/30 bg-theme-surface p-5 text-sm leading-relaxed whitespace-pre-wrap break-words">{prompt}</pre>
  </article>
</main>
