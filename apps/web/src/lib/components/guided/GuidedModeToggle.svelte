<script lang="ts">
  import { guidedModeStore } from "#lib/stores/ui/guided-mode.svelte.js";

  function toggle() {
    guidedModeStore.toggleGuidedMode();
  }
</script>

<button
  type="button"
  role="switch"
  aria-checked={guidedModeStore.isGuidedMode}
  aria-label={guidedModeStore.isGuidedMode
    ? "Switch to Full Toolbox mode"
    : "Switch to Guided mode"}
  title={guidedModeStore.isGuidedMode
    ? "Guided Mode is on — click for Full Toolbox"
    : "Full Toolbox mode — click for Guided Mode"}
  data-testid="guided-mode-toggle"
  onclick={toggle}
  class="inline-flex items-center gap-1 rounded-full border border-chrome-border bg-chrome-bg p-0.5 text-xs font-medium text-chrome-text transition-colors hover:border-chrome-text/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chrome-accent"
>
  <span
    class={[
      "rounded-full px-2.5 py-1 transition-colors",
      guidedModeStore.isGuidedMode
        ? "bg-chrome-surface text-chrome-text font-semibold shadow-xs ring-1 ring-chrome-border"
        : "text-chrome-muted",
    ]}
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--compass] w-3 h-3 mr-1 inline-block align-[-2px]"
    ></span>Guided
  </span>
  <span
    class={[
      "rounded-full px-2.5 py-1 transition-colors",
      !guidedModeStore.isGuidedMode
        ? "bg-chrome-surface text-chrome-text font-semibold shadow-xs ring-1 ring-chrome-border"
        : "text-chrome-muted",
    ]}
  >
    <span
      aria-hidden="true"
      class="icon-[lucide--layout-grid] w-3 h-3 mr-1 inline-block align-[-2px]"
    ></span>Full Toolbox
  </span>
</button>
