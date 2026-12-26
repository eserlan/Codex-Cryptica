<script lang="ts">
  let {
    heading,
    copied = false,
    onCopy,
  }: {
    heading: string;
    copied?: boolean;
    onCopy: () => void;
  } = $props();
</script>

<button
  type="button"
  onclick={onCopy}
  class="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-theme-text transition-colors hover:bg-theme-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
  aria-label="Copy {heading} as Markdown"
  title={copied ? "Copied" : "Copy this section as Markdown"}
>
  <span
    class="{copied ? 'icon-[lucide--check]' : 'icon-[lucide--copy]'} h-4 w-4"
    aria-hidden="true"
  ></span>
</button>
<span class="sr-only" role="status">{copied ? "Copied" : ""}</span>
