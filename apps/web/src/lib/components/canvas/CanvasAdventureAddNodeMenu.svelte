<script lang="ts">
  type AdventureNodeKind =
    | "location"
    | "npc"
    | "clue"
    | "threat"
    | "outcome"
    | "situation";

  const NODE_OPTIONS: ReadonlyArray<{
    type: AdventureNodeKind;
    label: string;
    iconClass: string;
  }> = [
    {
      type: "location",
      label: "Location",
      iconClass: "icon-[lucide--map-pin] text-amber-400",
    },
    {
      type: "npc",
      label: "NPC / Faction",
      iconClass: "icon-[lucide--users] text-blue-400",
    },
    {
      type: "clue",
      label: "Clue / Secret",
      iconClass: "icon-[lucide--search] text-emerald-400",
    },
    {
      type: "threat",
      label: "Threat",
      iconClass: "icon-[lucide--skull] text-rose-400",
    },
    {
      type: "outcome",
      label: "Outcome",
      iconClass: "icon-[lucide--flag] text-cyan-400",
    },
    {
      type: "situation",
      label: "Situation",
      iconClass: "icon-[lucide--play] text-purple-400",
    },
  ];

  let {
    onAdd,
  }: {
    onAdd?: (type: AdventureNodeKind) => void;
  } = $props();

  let isOpen = $state(false);
  let triggerEl: HTMLButtonElement | undefined = $state();
  const menuId = $props.id();

  function handleMenuKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !isOpen) return;
    isOpen = false;
    triggerEl?.focus();
  }
</script>

{#if onAdd}
  <div class="relative pointer-events-auto">
    <button
      bind:this={triggerEl}
      type="button"
      onclick={() => (isOpen = !isOpen)}
      onkeydown={handleMenuKeydown}
      aria-expanded={isOpen}
      aria-haspopup="menu"
      aria-controls={menuId}
      title="Add element to canvas"
      class="h-8 bg-theme-surface/80 backdrop-blur-md border border-theme-primary/30 px-3 shadow-sm pointer-events-auto transition-all hover:border-theme-primary text-theme-text flex items-center gap-1.5 text-xs font-semibold"
    >
      <span class="icon-[lucide--plus] w-4 h-4" aria-hidden="true"></span>
      Add Element
      <span
        class="icon-[lucide--chevron-down] w-3 h-3 text-theme-muted"
        aria-hidden="true"
      ></span>
    </button>

    {#if isOpen}
      <div
        id={menuId}
        role="menu"
        aria-label="Adventure element types"
        tabindex="-1"
        onkeydown={handleMenuKeydown}
        class="absolute top-full left-0 mt-1 z-50 bg-theme-surface border border-theme-border shadow-xl rounded-lg overflow-hidden py-1 min-w-[160px]"
      >
        {#each NODE_OPTIONS as option (option.type)}
          <button
            type="button"
            role="menuitem"
            class="w-full text-left px-3 py-1.5 text-xs text-theme-text hover:bg-theme-primary/10 flex items-center gap-2"
            onclick={() => {
              onAdd(option.type);
              isOpen = false;
            }}
          >
            <span aria-hidden="true" class="{option.iconClass} w-3.5 h-3.5"
            ></span>
            {option.label}
          </button>
        {/each}
      </div>
    {/if}
  </div>
{/if}
