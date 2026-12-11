<script lang="ts">
  import { resolve } from "$app/paths";

  let heading = $state<HTMLHeadingElement | null>(null);

  // Move focus to the notice so screen readers announce it and keyboard
  // users are not left on a control that has just disappeared.
  $effect(() => {
    heading?.focus();
  });
</script>

<section
  aria-labelledby="share-ended-title"
  class="fixed inset-0 bg-theme-bg/95 backdrop-blur-md flex items-center justify-center z-[100] p-4 text-theme-text"
>
  <div
    class="max-w-md w-full rounded-2xl border border-theme-border bg-theme-surface p-7 text-center shadow-2xl shadow-black/40"
  >
    <span
      class="icon-[lucide--wifi-off] mb-4 inline-block h-10 w-10 text-theme-primary"
      aria-hidden="true"
    ></span>
    <h2
      id="share-ended-title"
      bind:this={heading}
      tabindex="-1"
      class="mb-2 text-xl font-bold text-theme-primary font-header focus:outline-none"
    >
      The GM ended this live session
    </h2>
    <p class="mb-6 text-sm text-theme-text">
      The shared world has been closed on this device. If the GM shares a new
      link, open that one to join again.
    </p>
    <a
      href={resolve("/(app)")}
      class="inline-block rounded-lg border border-theme-primary bg-theme-primary px-5 py-2.5 text-sm font-bold text-theme-on-primary hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
    >
      Go to Codex Cryptica
    </a>
  </div>
</section>
