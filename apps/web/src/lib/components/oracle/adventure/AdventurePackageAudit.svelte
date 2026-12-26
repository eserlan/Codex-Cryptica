<script lang="ts">
  import { tick } from "svelte";
  import {
    projectPackageProgressAudit,
    projectPlayScenarioMap,
  } from "@codex/adventure-engine";
  import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
  import AdventurePackageAuditList from "./AdventurePackageAuditList.svelte";
  import AdventurePlayMapPanel from "./AdventurePlayMapPanel.svelte";
  import { trackSourcePackage } from "./adventure-source-package.svelte.js";

  let { manager }: { manager: AdventureManager } = $props();

  type Mode = "hidden" | "warning" | "revealed";
  let mode = $state<Mode>("hidden");
  let showFullMap = $state(false);
  let warning = $state<HTMLElement>();
  let showButton = $state<HTMLButtonElement>();
  let hideButton = $state<HTMLButtonElement>();
  const source = trackSourcePackage(() => manager);
  const sessionPackageKey = $derived(
    JSON.stringify([
      manager.session?.id ?? null,
      manager.session?.sourcePackage?.hash ?? null,
    ]),
  );

  $effect(() => {
    void sessionPackageKey;
    mode = "hidden";
    showFullMap = false;
  });

  const audit = $derived(
    mode === "revealed" && source.current
      ? projectPackageProgressAudit(
          source.current,
          manager.session?.packageProgress,
        )
      : [],
  );
  const fullMapProjection = $derived(
    mode === "revealed" && showFullMap && source.current && manager.session
      ? projectPlayScenarioMap(source.current, manager.session, {
          revealAllGmSpoilers: true,
        })
      : null,
  );

  async function askToReveal() {
    mode = "warning";
    await tick();
    warning?.focus();
  }

  async function cancel() {
    mode = "hidden";
    showFullMap = false;
    await tick();
    showButton?.focus();
  }

  async function reveal() {
    mode = "revealed";
    await tick();
    hideButton?.focus();
  }
</script>

{#snippet revealedDetails()}
  <div class="flex flex-wrap gap-2">
    <button
      bind:this={hideButton}
      type="button"
      class="flex min-h-10 items-center gap-2 rounded border border-theme-primary px-3 py-2 text-sm text-theme-text hover:bg-theme-surface focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none"
      aria-expanded="true"
      onclick={cancel}
    >
      <span class="icon-[lucide--eye-off] h-4 w-4" aria-hidden="true"></span>
      Hide GM details
    </button>
    {#if (source.current?.locations.length ?? 0) >= 2}
      <button
        type="button"
        data-testid="adventure-audit-full-map-toggle"
        class="flex min-h-10 items-center gap-2 rounded border border-theme-primary px-3 py-2 text-sm text-theme-text hover:bg-theme-surface focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none"
        aria-expanded={showFullMap}
        onclick={() => (showFullMap = !showFullMap)}
      >
        <span class="icon-[lucide--map] h-4 w-4" aria-hidden="true"></span>
        {showFullMap ? "Hide full map" : "Show full map (Spoilers)"}
      </button>
    {/if}
  </div>
  {#if showFullMap && fullMapProjection}
    <AdventurePlayMapPanel
      projection={fullMapProjection}
      title={manager.session?.title}
      heading="Full map (Spoilers)"
      defaultOpen
      compact
    />
  {/if}
  <AdventurePackageAuditList entries={audit} />
{/snippet}

{#if manager.session?.sourcePackage && source.current}
  <section
    class="space-y-3 rounded-lg border border-theme-primary p-4"
    aria-labelledby="adventure-package-audit-heading"
    data-testid="adventure-package-audit"
  >
    <h3
      id="adventure-package-audit-heading"
      class="font-header font-semibold text-theme-text"
    >
      GM details
    </h3>
    {#if mode === "hidden"}
      <button
        bind:this={showButton}
        type="button"
        class="flex min-h-10 items-center gap-2 rounded border border-theme-primary px-3 py-2 text-sm text-theme-text hover:bg-theme-surface focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none"
        aria-expanded="false"
        onclick={askToReveal}
      >
        <span class="icon-[lucide--eye] h-4 w-4" aria-hidden="true"></span>
        Show GM details
      </button>
    {:else if mode === "warning"}
      <div
        bind:this={warning}
        role="alert"
        tabindex="-1"
        class="space-y-3 rounded border border-theme-primary p-3 focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none"
      >
        <p class="text-sm break-words text-theme-text">
          Spoiler warning: this reveals GM-only package content, including
          secrets and everything the ledger has recorded.
        </p>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="min-h-10 rounded border border-theme-primary px-3 py-2 text-sm text-theme-text hover:bg-theme-surface focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none"
            onclick={reveal}
          >
            Reveal GM details
          </button>
          <button
            type="button"
            class="min-h-10 rounded border border-theme-primary px-3 py-2 text-sm text-theme-text hover:bg-theme-surface focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none"
            onclick={cancel}
          >
            Cancel
          </button>
        </div>
      </div>
    {:else}
      {@render revealedDetails()}
    {/if}
  </section>
{/if}
