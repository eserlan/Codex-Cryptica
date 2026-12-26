import type { DiscoveryEntryInput } from "../schema";

/**
 * `/tools/*` — the older informational generator landing pages.
 *
 * These predate `/generators/*`, and `llms.txt` already describes them as
 * "informational landing pages" that link into the canonical interactive tools.
 * That makes them the sharpest cannibalisation risk on the site: several target
 * a genre-qualified phrasing of an intent a `/generators` page already owns,
 * with the same `create` job.
 *
 * They are recorded here **without** `acknowledgedOverlap` on purpose. The audit
 * should keep reporting them until someone decides whether to consolidate or to
 * give each a job the generator does not do — see the audit notes in
 * `docs/discovery-intent-registry.md`.
 */
export const toolEntries: DiscoveryEntryInput[] = [
  {
    id: "tools-index",
    pageKind: "index",
    canonicalPath: "/tools",
    primaryIntent: "rpg prep tools and utilities",
    intentAliases: ["codex cryptica tools hub", "rpg prep utilities"],
    userJob: "navigate",
    uniqueValue:
      "Focused index of interactive RPG prep tools (Idea Developer, Session Prep Builder, Magic System Evaluator), reference utilities (Biomes, Silhouettes, Templates), and local-first importers, with a single cross-link to /generators for the procedural generator catalogue.",
    relatedIntents: ["generators-index", "explore-index"],
    indexable: true,
    status: "live",
  },
  {
    id: "tools-dnd-npc-generator",
    pageKind: "tool",
    canonicalPath: "/tools/dnd-npc-generator",
    primaryIntent: "d&d npc generator landing page",
    intentAliases: ["dnd 5e npc maker"],
    userJob: "create",
    uniqueValue:
      "Long-standing entry point for D&D-qualified NPC queries, with fuller on-page explanation than the generator route carries.",
    parentCluster: "npc-creation",
    relatedIntents: ["generator-dnd-npc"],
    // Consolidated into /generators/npc via edge 301 (#2567, #6397).
    indexable: false,
    status: "retired",
  },
  {
    id: "tools-rpg-npc-generator",
    pageKind: "tool",
    canonicalPath: "/tools/rpg-npc-generator",
    primaryIntent: "system agnostic npc generator",
    intentAliases: ["npc generator for any rpg"],
    userJob: "create",
    uniqueValue:
      "Entry point for genre-neutral NPC queries across six themes, with explanatory copy the generator route does not carry.",
    parentCluster: "npc-creation",
    relatedIntents: ["generator-npc"],
    indexable: false,
    status: "retired",
  },
  {
    id: "tools-faction-generator",
    pageKind: "tool",
    canonicalPath: "/tools/faction-generator",
    primaryIntent: "fantasy faction generator",
    intentAliases: ["fantasy guild generator"],
    userJob: "create",
    uniqueValue:
      "Fantasy-qualified entry point for faction queries, with worked examples of agendas and rivalries on the page.",
    parentCluster: "faction-creation",
    relatedIntents: ["generator-faction"],
    // Consolidated into /generators/faction via edge 301 (#2567, #6397).
    indexable: false,
    status: "retired",
  },
  {
    id: "tools-fantasy-name-generator",
    pageKind: "tool",
    canonicalPath: "/tools/fantasy-name-generator",
    primaryIntent: "fantasy name generator landing page",
    intentAliases: ["fantasy names for characters and places"],
    userJob: "create",
    uniqueValue:
      "Legacy entry point that keeps existing links and its on-page generator functional, but points search engines to the primary /generators/fantasy-names URL.",
    parentCluster: "naming",
    relatedIntents: ["generator-fantasy-names"],
    indexable: false,
    status: "retired",
  },
  {
    id: "tools-quest-hook-generator",
    pageKind: "tool",
    canonicalPath: "/tools/quest-hook-generator",
    primaryIntent: "quest hook generator",
    intentAliases: ["adventure seed generator"],
    userJob: "create",
    uniqueValue:
      "Entry point for quest-hook and adventure-seed queries specifically, as distinct from full quest structures.",
    parentCluster: "quest-design",
    relatedIntents: ["generator-quest"],
    indexable: false,
    status: "retired",
  },
  {
    id: "tools-vampire-clan-generator",
    pageKind: "tool",
    canonicalPath: "/tools/vampire-clan-generator",
    primaryIntent: "gothic vampire clan generator",
    intentAliases: ["world of darkness clan generator"],
    userJob: "create",
    uniqueValue:
      "Entry point for World of Darkness-style clan queries, with gothic framing the generic generator route does not use.",
    parentCluster: "faction-creation",
    relatedIntents: ["generator-vampire-clan"],
    indexable: false,
    status: "retired",
  },
  {
    id: "tools-cyberpunk-nomad-clan-generator",
    pageKind: "tool",
    canonicalPath: "/tools/cyberpunk-nomad-clan-generator",
    primaryIntent: "cyberpunk nomad clan landing page",
    intentAliases: ["nomad convoy generator"],
    userJob: "create",
    uniqueValue:
      "Entry point for cyberpunk nomad queries, with convoy-culture framing on the page.",
    parentCluster: "faction-creation",
    relatedIntents: ["generator-nomad-clan"],
    indexable: false,
    status: "retired",
  },
  {
    id: "tools-idea-developer",
    pageKind: "tool",
    canonicalPath: "/tools/idea-developer",
    primaryIntent: "develop an existing rpg idea",
    intentAliases: [
      "make my rpg campaign idea playable",
      "improve an existing tabletop campaign premise",
      "develop my rpg idea with ai",
    ],
    userJob: "create",
    uniqueValue:
      "Develops a premise the user already cares about into a playable situation, with modes to assess, expand, explore alternatives, make playable, or challenge it while keeping its recognisable core intact.",
    parentCluster: "adventure-design",
    relatedIntents: [
      "answer-turn-rpg-idea-into-adventure",
      "answer-is-my-rpg-campaign-idea-good",
      "generator-adventure-generator",
    ],
    acknowledgedOverlap: [
      {
        with: "answer-turn-rpg-idea-into-adventure",
        reason:
          "Both help turn an existing premise into play, but this page is an interactive AI tool that works directly on the user's text; the Answer is a system-neutral method the reader can use themselves.",
      },
      {
        with: "answer-is-my-rpg-campaign-idea-good",
        reason:
          "The Answer teaches a self-guided diagnostic; this tool applies AI directly to the supplied idea and returns optional development, so the user is choosing between learning a method and using an interactive workspace.",
      },
      {
        with: "generator-adventure-generator",
        reason:
          "The generator creates a new adventure from a blank start; this tool develops the user's own existing premise and is designed to preserve its core.",
      },
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "tools-session-prep-builder",
    pageKind: "tool",
    canonicalPath: "/tools/session-prep-builder",
    primaryIntent: "build a table-ready session run sheet from a hook",
    intentAliases: [
      "rpg session prep tool",
      "gm run sheet builder",
      "plan my next rpg session with ai",
      "session prep template tool",
      "turn a hook into a session plan",
    ],
    userJob: "create",
    uniqueValue:
      "A guided builder that turns the GM's own hook or current situation into playable prep (pressure, people, places, discoverable information, consequences and reserve material) and a one-page run sheet. AI drafts only the empty steps or suggests options for one step, and flags needed facts that have only one discovery route.",
    parentCluster: "session-prep",
    relatedIntents: [
      "answer-prepare-session-step-by-step",
      "answer-prep-weekly-session-quickly",
      "answer-session-prep",
      "tools-idea-developer",
    ],
    acknowledgedOverlap: [
      {
        with: "answer-prepare-session-step-by-step",
        reason:
          "The Answer teaches the nine-step prep method for the reader to follow themselves; this tool is an interactive workspace that applies the same steps to the GM's own hook and produces a run sheet.",
      },
      {
        with: "tools-idea-developer",
        reason:
          "The Idea Developer works on a campaign or adventure premise; this builder prepares the next single session from a hook or current situation and outputs a table-ready run sheet.",
      },
      {
        with: "generator-adventure-generator",
        reason:
          "The generator creates a new adventure from a blank start; this builder starts from the GM's existing situation and prepares one session.",
      },
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "tools-magic-system-evaluator",
    pageKind: "tool",
    canonicalPath: "/tools/magic-system-evaluator",
    primaryIntent: "interactive magic system evaluator",
    intentAliases: [
      "evaluate a magic system tool",
      "magic system self assessment",
      "magic system rubric evaluator",
      "hard soft hybrid magic system checker",
    ],
    userJob: "create",
    uniqueValue:
      "An offline-capable interactive evaluator that assesses a draft magic system across ten dimensions against Hard, Soft, or Hybrid design intent with explicit N/A support, intent-aware diagnostics, priority ranking, and linked Vault notes.",
    parentCluster: "worldbuilding",
    clusters: ["worldbuilding", "magic-systems"],
    relatedIntents: [
      "answer-create-magic-system",
      "answer-how-does-magic-change-society-in-a-fantasy-world",
      "answer-magic-affects-politics-and-government",
      "answer-how-common-should-magic-be-in-a-fantasy-world",
      "generator-magic-item",
      "tools-index",
    ],
    acknowledgedOverlap: [
      {
        with: "answer-create-magic-system",
        reason:
          "The Answer teaches how to design a magic system from first principles; this tool is an interactive ten-dimension self-assessment workspace for auditing an existing draft against Hard, Soft, or Hybrid intent.",
      },
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "tool-silhouettes",
    pageKind: "tool",
    canonicalPath: "/silhouettes",
    primaryIntent: "vector rpg silhouettes and token art",
    intentAliases: [
      "free rpg vector tokens",
      "ttrpg character silhouettes svg",
      "tabletop rpg silhouette art",
    ],
    userJob: "create",
    uniqueValue:
      "Interactive, theme-customizable gallery of 48+ CC-licensed vector silhouettes for RPG entities with live color palette preview, clipboard SVG copy, and SVG asset downloads.",
    parentCluster: "visual-assets",
    indexable: true,
    status: "live",
  },
  {
    id: "tool-portraits",
    pageKind: "tool",
    canonicalPath: "/portraits",
    primaryIntent: "tabletop character and monster portraits",
    intentAliases: [
      "free rpg npc portraits",
      "illustrated fantasy character portraits",
      "ttrpg portrait gallery",
    ],
    userJob: "create",
    uniqueValue:
      "Browse, filter, and download curated first-party illustrated RPG character and monster portraits in WebP format by genre, role, ancestry, and presentation with zero sign-up.",
    parentCluster: "visual-assets",
    relatedIntents: ["tool-silhouettes", "generator-npc"],
    acknowledgedOverlap: [
      {
        with: "tool-silhouettes",
        reason:
          "Silhouettes offers theme-reactive vector SVG tokens; /portraits offers full-colour illustrated WebP portraits for NPCs and monsters.",
      },
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "tool-biomes",
    pageKind: "tool",
    canonicalPath: "/biomes",
    primaryIntent: "biome explorer for worldbuilding and rpgs",
    intentAliases: [
      "worldbuilding biomes guide",
      "rpg environment inspiration",
      "ttrpg climate and biome generator",
    ],
    userJob: "reference",
    uniqueValue:
      "Curated reference library of real-world environments with ecology, conditions, plausibility guidelines, side-by-side comparison, and customizable Markdown export.",
    parentCluster: "worldbuilding",
    indexable: true,
    status: "live",
  },
];
