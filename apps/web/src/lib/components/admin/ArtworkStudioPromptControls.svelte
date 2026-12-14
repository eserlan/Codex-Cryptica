<script lang="ts">
  /**
   * Prompt input, quality selector, orientation badge, and Generate trigger
   * for ArtworkStudio. Kept separate from ArtworkStudio.svelte per Constitution XIV.
   */
  import type { ArtworkOrientation } from "schema";
  import type { ArtworkQuality } from "#lib/services/admin/artwork-curation.js";

  let {
    prompt = $bindable(),
    quality = $bindable(),
    orientation,
    generating,
    publishing,
    published,
    hasVariants,
    onpromptinput,
    ongenerate,
  }: {
    prompt: string;
    quality: ArtworkQuality;
    orientation: ArtworkOrientation;
    generating: boolean;
    publishing: boolean;
    published: boolean;
    hasVariants: boolean;
    onpromptinput: () => void;
    ongenerate: () => void;
  } = $props();
</script>

<label class="mt-3 flex flex-col gap-1 text-xs">
  Prompt
  <textarea
    bind:value={prompt}
    rows="5"
    maxlength="4000"
    disabled={generating}
    oninput={onpromptinput}
    class="rounded border border-theme-text bg-theme-bg p-2 text-theme-text"
  ></textarea>
</label>
<div class="mt-2 flex flex-wrap items-center gap-3 text-xs">
  <label class="inline-flex items-center gap-1">
    Quality
    <select
      bind:value={quality}
      disabled={generating}
      class="rounded border border-theme-text bg-theme-bg px-2 py-0.5 text-theme-text"
    >
      <option value="high">high</option>
      <option value="medium">medium</option>
    </select>
  </label>
  <span
    >{orientation === "portrait" ? "1024×1536 → 3:4" : "1536×1024 → 16:9"}</span
  >
  <button
    type="button"
    disabled={generating || publishing || published || !prompt.trim()}
    class="inline-flex items-center gap-1 rounded bg-theme-primary px-3 py-1 font-bold text-theme-on-primary disabled:cursor-not-allowed"
    onclick={ongenerate}
  >
    <span class="icon-[lucide--sparkles] h-3 w-3" aria-hidden="true"></span>
    {generating ? "Generating…" : hasVariants ? "Generate again" : "Generate"}
  </button>
</div>
