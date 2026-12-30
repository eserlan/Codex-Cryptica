import {
  DISCORD_URL,
  GITHUB_URL,
  REDDIT_URL,
  PATREON_URL,
} from "#lib/config/index.js";
import { listLiveTopics } from "#lib/content/topics/directory.js";

export type ExploreLink = {
  href: string;
  label: string;
  summary: string;
  icon: string;
  external?: boolean;
};

export type ExploreSection = {
  title: string;
  description: string;
  links: ExploreLink[];
};

export const EXPLORE_SECTIONS: ExploreSection[] = [
  {
    title: "Create",
    description:
      "Generate campaign content, build biomes, and grab ready-to-use templates and tokens.",
    links: [
      {
        href: "/generators",
        label: "Generators",
        summary:
          "Roll NPCs, factions, quests, taverns, and encounters on demand, styled for your genre.",
        icon: "icon-[lucide--sparkles]",
      },
      {
        href: "/tools",
        label: "RPG Tools",
        summary:
          "Develop an existing premise with the Idea Developer and Session Prep Builder, or browse standalone tabletop tools by category.",
        icon: "icon-[lucide--wrench]",
      },
      {
        href: "/templates",
        label: "Templates",
        summary:
          "Browse and share entity templates from the community directory.",
        icon: "icon-[lucide--layout-template]",
      },
      {
        href: "/biomes",
        label: "Biome Explorer",
        summary:
          "Browse curated real-world environments, compare biomes side by side, and build your own.",
        icon: "icon-[lucide--mountain-snow]",
      },
      {
        href: "/silhouettes",
        label: "Vector Silhouettes",
        summary:
          "Curated, theme-reactive vector RPG silhouettes and token art for characters, creatures, and locations.",
        icon: "icon-[lucide--shapes]",
      },
      {
        href: "/portraits",
        label: "Character Portraits",
        summary:
          "First-party illustrated RPG character and monster portraits you can filter by genre, role, and ancestry and download in WebP.",
        icon: "icon-[lucide--users]",
      },
    ],
  },
  {
    title: "Get inspired",
    description:
      "Browse shared worlds, community creations, unedited outputs, and real-world floorplans for your next session.",
    links: [
      {
        href: "/worlds",
        label: "Explore Worlds",
        summary: "Browse public vaults other worldbuilders have shared.",
        icon: "icon-[lucide--globe]",
      },
      {
        href: "/shares",
        label: "Public Share Gallery",
        summary:
          "Browse NPCs, taverns, heists, and other generator results creators chose to share publicly.",
        icon: "icon-[lucide--sparkles]",
      },
      {
        href: "/examples",
        label: "Examples",
        summary:
          "Curated, unedited generator output you can read in full and take straight to the table.",
        icon: "icon-[lucide--file-text]",
      },
      {
        href: "/resources/castle-floorplans",
        label: "Castle Floorplans",
        summary:
          "Curated links to real castle and palace floor plans for mapping your own locations.",
        icon: "icon-[lucide--map]",
      },
      {
        href: "/publications",
        label: "Publications",
        summary:
          "Tabletop supplements from Codex Cryptica Publishing, and worldbuilding articles written for other sites.",
        icon: "icon-[lucide--book-open]",
      },
    ],
  },
  {
    title: "Find your campaign",
    description:
      "Pick a setup by system, genre, or play style, or browse by topic.",
    links: [
      {
        href: "/for",
        label: "Campaign Directory",
        summary:
          "Find the right setup for your system, genre, or campaign style.",
        icon: "icon-[lucide--compass]",
      },
      ...listLiveTopics().map(
        ({ href, title, summary, icon }): ExploreLink => ({
          href,
          label: title,
          summary,
          icon,
        }),
      ),
      {
        href: "/topics",
        label: "Browse by Topic",
        summary: "See every topic hub in one directory.",
        icon: "icon-[lucide--list]",
      },
    ],
  },
  {
    title: "Learn",
    description:
      "Guides, answers, and the reasoning behind how Codex Cryptica works.",
    links: [
      {
        href: "/features",
        label: "Features",
        summary:
          "See the core Codex workflow and the tools that connect your campaign.",
        icon: "icon-[lucide--layout-grid]",
      },
      {
        href: "/answers",
        label: "Answers",
        summary:
          "Short, direct answers to common worldbuilding and vault questions.",
        icon: "icon-[lucide--circle-help]",
      },
      {
        href: "/blog",
        label: "Devlog",
        summary: "Release notes, design decisions, and what's shipping next.",
        icon: "icon-[lucide--newspaper]",
      },
      {
        href: "/responsible-ai-worldbuilding",
        label: "Responsible AI",
        summary:
          "How Codex Cryptica uses AI, and where it deliberately doesn't.",
        icon: "icon-[lucide--shield-check]",
      },
      {
        href: "/migrations",
        label: "Import & Migrate",
        summary:
          "Bring a campaign in from another tool without losing your notes.",
        icon: "icon-[lucide--import]",
      },
      {
        href: "/cif-import",
        label: "Import Notes With AI (CIF)",
        summary:
          "Give an AI assistant our prompt and your notes, then import the CIF JSON file it writes.",
        icon: "icon-[lucide--file-json]",
      },
    ],
  },
  {
    title: "My Stuff",
    description:
      "Your local bookmarks, saved answers, and shared generator results on this device.",
    links: [
      {
        href: "/my-stuff",
        label: "My Stuff",
        summary:
          "Open your local bookmarks, saved answers, and shared generator results.",
        icon: "icon-[lucide--bookmark]",
      },
    ],
  },
  {
    title: "Community & Legal",
    description: "",
    links: [
      {
        href: DISCORD_URL,
        label: "Discord",
        summary: "Talk shop with other worldbuilders and get help fast.",
        icon: "icon-[lucide--message-circle]",
        external: true,
      },
      {
        href: REDDIT_URL,
        label: "Reddit",
        summary:
          "Follow devlogs and discuss Codex Cryptica with the community.",
        icon: "icon-[lucide--message-square]",
        external: true,
      },
      {
        href: GITHUB_URL,
        label: "GitHub",
        summary:
          "Codex Cryptica is open source. Read the code or file an issue.",
        icon: "icon-[lucide--github]",
        external: true,
      },
      {
        href: PATREON_URL,
        label: "Support on Patreon",
        summary: "Back development directly and get supporter perks.",
        icon: "icon-[lucide--heart]",
        external: true,
      },
      {
        href: "/changelog",
        label: "Changelog",
        summary: "Every release, in order.",
        icon: "icon-[lucide--list-checks]",
      },
      {
        href: "/sitemap.xml",
        label: "Sitemap",
        summary: "The full machine-readable list of every public page.",
        icon: "icon-[lucide--list-tree]",
      },
      {
        href: "/llms.txt",
        label: "LLM Docs",
        summary:
          "A plain-text index of the site for AI assistants and crawlers.",
        icon: "icon-[lucide--file-code]",
      },
      {
        href: "/support",
        label: "Help and Support",
        summary: "How to reach us, privately or in public.",
        icon: "icon-[lucide--life-buoy]",
      },
      {
        href: "/privacy",
        label: "Privacy Policy",
        summary: "",
        icon: "icon-[lucide--lock]",
      },
      {
        href: "/terms",
        label: "Terms of Service",
        summary: "",
        icon: "icon-[lucide--scroll-text]",
      },
    ].filter((link) => link.href),
  },
];
