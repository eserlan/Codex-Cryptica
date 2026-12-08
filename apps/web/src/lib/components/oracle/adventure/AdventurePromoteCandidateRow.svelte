<script lang="ts">
  import type {
    ConflictResolution,
    VaultPromotionCandidate,
  } from "#lib/services/adventure/adventure-vault-promotion.js";

  let {
    candidate,
    checked,
    resolution,
    busy,
    onToggle,
    onResolutionChange,
  }: {
    candidate: VaultPromotionCandidate;
    checked: boolean;
    resolution: ConflictResolution;
    busy: boolean;
    onToggle: () => void;
    onResolutionChange: (resolution: ConflictResolution) => void;
  } = $props();
</script>

<li
  class="rounded-lg border border-theme-border bg-theme-bg p-3"
  data-testid="promote-candidate-{candidate.key}"
>
  <div class="flex items-start gap-3">
    <input
      id="promote-check-{candidate.key}"
      type="checkbox"
      class="mt-1 h-4 w-4 rounded border-theme-border accent-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-primary"
      {checked}
      disabled={busy}
      onchange={onToggle}
    />
    <div class="min-w-0 flex-1 space-y-1.5">
      <div class="flex flex-wrap items-center gap-2">
        <label
          for="promote-check-{candidate.key}"
          class="cursor-pointer text-sm font-semibold text-theme-text"
        >
          {candidate.title}
        </label>
        <span
          class="rounded-full border border-theme-border bg-theme-surface px-2 py-0.5 text-xs font-medium capitalize text-theme-text"
        >
          {candidate.entityType}
        </span>
        {#if candidate.conflict}
          <span
            class="inline-flex items-center gap-1 rounded-full bg-theme-primary/15 px-2 py-0.5 text-xs font-semibold text-theme-text"
          >
            <span
              aria-hidden="true"
              class="icon-[lucide--alert-triangle] h-3 w-3"
            ></span>
            <span>Matches “{candidate.conflict.title}”</span>
          </span>
        {/if}
      </div>

      <p class="line-clamp-3 whitespace-pre-line text-xs text-theme-text">
        {candidate.summary}
      </p>

      {#if candidate.conflict && checked}
        <div
          class="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-theme-border bg-theme-surface px-2.5 py-2 text-xs"
        >
          <span class="font-medium text-theme-text">Existing Vault note:</span>
          <div
            class="inline-flex rounded-md border border-theme-border bg-theme-bg p-0.5"
            role="radiogroup"
            aria-label="Conflict resolution for {candidate.title}"
          >
            <button
              type="button"
              role="radio"
              aria-checked={resolution === "merge"}
              class={[
                "rounded px-2 py-1 text-xs font-medium transition",
                resolution === "merge"
                  ? "bg-theme-primary text-theme-on-primary"
                  : "text-theme-text hover:bg-theme-primary/10",
              ]}
              disabled={busy}
              onclick={() => onResolutionChange("merge")}
            >
              Append / Merge
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={resolution === "separate"}
              class={[
                "rounded px-2 py-1 text-xs font-medium transition",
                resolution === "separate"
                  ? "bg-theme-primary text-theme-on-primary"
                  : "text-theme-text hover:bg-theme-primary/10",
              ]}
              disabled={busy}
              onclick={() => onResolutionChange("separate")}
            >
              Keep Separate
            </button>
          </div>
        </div>
      {/if}
    </div>
  </div>
</li>
