<script lang="ts">
  import { renderGeneratorMarkdown } from "./markdown-renderers.js";
  import { hideNpcSecretsFromMarkdown } from "./adventure-module-sections.js";
  import {
    enrichLocationCards,
    enrichNpcCards,
    parseAdventureLocationCards,
    parseAdventureNpcCards,
    type AdventureCardHandoffPayload,
    type AdventureHandoffSource,
    type ParsedAdventureLocationCard,
    type ParsedAdventureNpcCard,
  } from "./adventure-card-handoffs.js";

  let {
    kind,
    body,
    variant = "default",
    hideGmSpoilers = false,
    stripRenderedTables,
    handoffSource,
    onHandoff,
    buildHandoffHref,
  }: {
    kind: "locations" | "npcs";
    body: string;
    variant?: "default" | "names";
    hideGmSpoilers?: boolean;
    stripRenderedTables?: (body: string) => string;
    handoffSource?: AdventureHandoffSource;
    onHandoff?: (payload: AdventureCardHandoffPayload) => void;
    buildHandoffHref?: (payload: AdventureCardHandoffPayload) => string;
  } = $props();

  interface CardAction {
    label: string;
    ariaLabel: string;
    title: string;
    icon: string;
    payload: AdventureCardHandoffPayload;
  }

  interface CardEntry {
    id: string;
    rawMarkdown: string;
    actions: CardAction[];
  }

  const CHIP_CLASS =
    "adventure-handoff-chip min-h-8 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-theme-text/75 bg-theme-surface px-2.5 py-1.5 text-nano font-bold uppercase tracking-wider text-theme-text no-underline transition-colors hover:bg-theme-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text";

  function renderBodyHtml(raw: string): string {
    let next = raw;
    if (kind === "npcs" && hideGmSpoilers) {
      next = hideNpcSecretsFromMarkdown(next);
    }
    if (stripRenderedTables) {
      next = stripRenderedTables(next);
    }
    return renderGeneratorMarkdown(next, variant);
  }

  const source = $derived<AdventureHandoffSource>(
    handoffSource ?? { title: "" },
  );

  function locationEntry(
    card: ParsedAdventureLocationCard,
    index: number,
  ): CardEntry {
    return {
      id: `${card.name}-${index}`,
      rawMarkdown: card.rawMarkdown,
      actions: [
        {
          label: "Build Encounter",
          ariaLabel: `Build Encounter at ${card.name} in Encounter Generator`,
          title: "Build an encounter at this location",
          icon: "icon-[lucide--swords]",
          payload: {
            target: "encounter",
            card,
            source,
          },
        },
        {
          label: "Build Dungeon",
          ariaLabel: `Build Dungeon for ${card.name} in Dungeon Generator`,
          title: "Build a dungeon from this location",
          icon: "icon-[lucide--castle]",
          payload: {
            target: "dungeon-generator",
            card,
            source,
          },
        },
      ],
    };
  }

  function npcEntry(card: ParsedAdventureNpcCard, index: number): CardEntry {
    return {
      id: `${card.name}-${index}`,
      rawMarkdown: card.rawMarkdown,
      actions: [
        {
          label: "Flesh out NPC",
          ariaLabel: `Flesh out ${card.name} in NPC Generator`,
          title: "Flesh out this character in the NPC Generator",
          icon: "icon-[lucide--user-round-plus]",
          payload: {
            target: "npc",
            card,
            source,
            hideGmSpoilers,
          },
        },
      ],
    };
  }

  const cards = $derived.by<CardEntry[]>(() => {
    if (kind === "locations") {
      const parsed = enrichLocationCards(
        parseAdventureLocationCards(body),
        handoffSource?.locations,
      );
      return parsed.map(locationEntry);
    }
    const parsed = enrichNpcCards(
      parseAdventureNpcCards(body),
      handoffSource?.npcs,
      { hideGmSpoilers },
    );
    return parsed.map(npcEntry);
  });

  const hasHandoffControls = $derived(Boolean(buildHandoffHref || onHandoff));
</script>

{#snippet handoffChip(action: CardAction)}
  {#if buildHandoffHref}
    <a
      href={buildHandoffHref(action.payload)}
      class={CHIP_CLASS}
      aria-label={action.ariaLabel}
      title={action.title}
    >
      <span class="{action.icon} h-3.5 w-3.5 shrink-0" aria-hidden="true"
      ></span>
      {action.label}
    </a>
  {:else if onHandoff}
    <button
      type="button"
      onclick={() => onHandoff(action.payload)}
      class={CHIP_CLASS}
      aria-label={action.ariaLabel}
      title={action.title}
    >
      <span class="{action.icon} h-3.5 w-3.5 shrink-0" aria-hidden="true"
      ></span>
      {action.label}
    </button>
  {/if}
{/snippet}

{#if cards.length === 0}
  <div>
    {@html renderBodyHtml(body)}
  </div>
{:else}
  <div class="space-y-3" data-testid="adventure-card-list-{kind}">
    {#each cards as entry, idx (entry.id)}
      <div
        data-testid="adventure-card-{kind}-{idx}"
        class="rounded-lg border border-theme-border/35 bg-theme-surface/20 p-3"
      >
        <div>
          {@html renderBodyHtml(entry.rawMarkdown)}
        </div>
        {#if hasHandoffControls}
          <div class="mt-2.5 flex flex-wrap items-center gap-2">
            {#each entry.actions as action (action.label)}
              {@render handoffChip(action)}
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  a.adventure-handoff-chip.adventure-handoff-chip {
    text-decoration: none;
  }
</style>
