<script lang="ts">
  import { basePath } from "#lib/utils/base-path.js";

  type ToolLink = {
    href: string;
    label: string;
    summary: string;
    icon: string;
  };
  type ToolSection = {
    title: string;
    description: string;
    links: ToolLink[];
  };

  const toolSections: ToolSection[] = [
    {
      title: "Prep Tools",
      description:
        "Interactive workspaces for developing an existing campaign premise or turning a hook into a table-ready session run sheet.",
      links: [
        {
          href: "/tools/idea-developer",
          label: "RPG Idea Developer",
          summary:
            "Assess, develop, explore alternatives, make playable, or challenge a premise while keeping its recognisable core.",
          icon: "icon-[lucide--lightbulb]",
        },
        {
          href: "/tools/session-prep-builder",
          label: "Session Prep Builder",
          summary:
            "Turn a hook or campaign situation into pressure, people, places, clues and a one-page run sheet, with AI drafting only what you leave empty.",
          icon: "icon-[lucide--clipboard-list]",
        },
        {
          href: "/tools/magic-system-evaluator",
          label: "Magic System Evaluator",
          summary:
            "Assess any magic system across ten dimensions against Hard, Soft, or Hybrid design intent with N/A support, revision priorities, and Vault export.",
          icon: "icon-[lucide--wand-sparkles]",
        },
      ],
    },
    {
      title: "Reference & Asset Utilities",
      description:
        "Curated environments, vector silhouettes, and reusable templates you can browse, customise, and drop into your campaign.",
      links: [
        {
          href: "/biomes",
          label: "Biome Explorer",
          summary:
            "Browse curated real-world environments, compare biomes side by side, and customise climates with Markdown export.",
          icon: "icon-[lucide--mountain-snow]",
        },
        {
          href: "/silhouettes",
          label: "Vector RPG Silhouettes & Token Art",
          summary:
            "Browse the library of CC-licensed vector silhouettes for characters, creatures, and places with live theme palette previews and SVG export.",
          icon: "icon-[lucide--shapes]",
        },
        {
          href: "/portraits",
          label: "Character & Monster Portraits",
          summary:
            "Browse curated first-party illustrated RPG portraits by genre, role, ancestry, and presentation with free WebP downloads.",
          icon: "icon-[lucide--users]",
        },
        {
          href: "/templates",
          label: "Templates",
          summary:
            "Browse and install reusable stat sheet and entity templates for your campaign vault.",
          icon: "icon-[lucide--layout-template]",
        },
      ],
    },
    {
      title: "Migration & Import Utilities",
      description:
        "Local-first importers for bringing existing campaign wikis, Markdown vaults, and published adventures into Codex Cryptica.",
      links: [
        {
          href: "/migrations",
          label: "Migration Hub",
          summary:
            "Every supported import source in one place: Obsidian, World Anvil, Kanka, LegendKeeper, Scabard, Thread Weaver, and more.",
          icon: "icon-[lucide--folder-input]",
        },
        {
          href: "/cif-import",
          label: "CIF World File Guide",
          summary:
            "Turn campaign notes into linked vault entries: give an AI assistant our prompt and import the CIF JSON file it writes.",
          icon: "icon-[lucide--file-json]",
        },
        {
          href: "/adventure-import",
          label: "Adventure Importer",
          summary:
            "Import Adventure JSON locally with deterministic validation, hashing, and versioning — or convert an adventure you own with the AI guide.",
          icon: "icon-[lucide--file-json]",
        },
      ],
    },
  ];
</script>

<svelte:head>
  <title>RPG Prep Tools & Utilities | Codex Cryptica</title>
  <meta
    name="description"
    content="Interactive RPG prep tools, reference libraries, templates, and local-first campaign importers. Looking for procedural generators? Browse the Generator Catalogue."
  />

  <link rel="canonical" href="https://codexcryptica.com/tools" />

  <link rel="help" href="{basePath()}/llms.txt" />
</svelte:head>

<div
  class="min-h-screen bg-theme-bg text-theme-text font-body selection:bg-theme-primary selection:text-theme-bg"
  style:background-image="var(--bg-texture-overlay)"
>
  <section class="border-b border-theme-border/60 py-14 md:py-18">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div class="max-w-3xl">
        <p
          class="text-xs font-mono uppercase tracking-[0.24em] text-theme-text mb-4"
        >
          Prep Tools & Utilities
        </p>
        <h1
          class="font-header text-4xl md:text-5xl font-extrabold tracking-wide mb-5"
        >
          RPG Prep Tools & Utilities
        </h1>

        <p class="text-base md:text-lg text-theme-text leading-relaxed">
          Interactive workspaces for developing campaign ideas, building session
          run sheets, browsing reference libraries, and importing existing
          vaults — no login required.
        </p>
      </div>
    </div>
  </section>

  <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16 space-y-14">
    {#each toolSections as section (section.title)}
      <section aria-labelledby={`${section.title}-heading`}>
        <div class="max-w-3xl mb-6">
          <h2
            id={`${section.title}-heading`}
            class="font-header text-2xl font-bold text-theme-primary mb-2"
          >
            {section.title}
          </h2>
          <p class="text-base text-theme-text leading-relaxed">
            {section.description}
          </p>
        </div>

        <ul class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {#each section.links as link (link.href)}
            <li>
              <a
                href="{basePath()}{link.href}"
                class="group block h-full rounded-xl border border-theme-border/60 bg-theme-surface/35 p-5 hover:border-theme-primary/60 hover:bg-theme-surface/55 transition-colors"
              >
                <span class="{link.icon} h-5 w-5 text-theme-text mb-4 block"
                ></span>
                <span
                  class="block font-header text-base font-bold text-theme-text mb-2 group-hover:text-theme-primary transition-colors"
                >
                  {link.label}
                </span>
                <span class="block text-sm text-theme-text leading-relaxed">
                  {link.summary}
                </span>
              </a>
            </li>
          {/each}
        </ul>
      </section>
    {/each}

    <section
      aria-labelledby="generators-cross-link-heading"
      class="rounded-xl border border-theme-border/60 bg-theme-surface/35 p-6 md:p-8"
    >
      <div
        class="flex flex-col md:flex-row md:items-center md:justify-between gap-6"
      >
        <div class="max-w-2xl">
          <p
            class="text-xs font-mono uppercase tracking-[0.2em] text-theme-text mb-2"
          >
            Procedural Generators
          </p>
          <h2
            id="generators-cross-link-heading"
            class="font-header text-2xl font-bold text-theme-text mb-2"
          >
            Looking for Procedural Generators?
          </h2>
          <p class="text-sm md:text-base text-theme-text leading-relaxed">
            NPCs, factions, settlements, taverns, dungeons, quest hooks, magic
            items, pantheons, and theme hubs live in the dedicated Generator
            Catalogue.
          </p>
        </div>
        <a
          href="{basePath()}/generators"
          class="inline-flex shrink-0 items-center gap-2 rounded-lg border border-theme-primary/60 bg-theme-surface/60 px-5 py-3 font-header text-sm font-bold text-theme-text hover:border-theme-primary hover:bg-theme-surface transition-colors"
        >
          <span class="icon-[lucide--dices] h-4 w-4"></span>
          Browse Generator Catalogue
          <span class="icon-[lucide--arrow-right] h-4 w-4"></span>
        </a>
      </div>
    </section>
  </div>
</div>
