<script lang="ts">
  import { resolve } from "$app/paths";
  import ModalShell from "#lib/components/ui/ModalShell.svelte";

  let heading = $state<HTMLHeadingElement | null>(null);

  // Move focus to the heading so screen readers announce the notice and
  // keyboard users are not left on a control that has just disappeared. The
  // dialog traps focus, so nothing behind it can be reached.
  $effect(() => {
    heading?.focus();
  });
</script>

<ModalShell
  open
  onClose={() => {}}
  dismissible={false}
  labelledBy="share-ended-title"
  describedBy="share-ended-description"
  backdropClass="bg-theme-bg/95 backdrop-blur-md"
  class="rounded-2xl border border-theme-border bg-theme-surface p-7 text-center text-theme-text"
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
  <p id="share-ended-description" class="mb-6 text-sm text-theme-text">
    The shared world has been closed on this device. If the GM shares a new
    link, open that one to join again.
  </p>
  <a
    href={resolve("/(app)")}
    class="inline-block rounded-lg border border-theme-primary bg-theme-primary px-5 py-2.5 text-sm font-bold text-theme-on-primary hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
  >
    Go to Codex Cryptica
  </a>
</ModalShell>
