import type { PublicLabel } from "../labels";
import type { TopicHubBaseConfig } from "./types";

/** One guide, example, or tool inside a curated topic pathway. */
interface TopicPathwayLink {
  title: string;
  href: string;
  description: string;
  /** Short category badge such as "Core Guide" or "Mechanics". */
  badge: string;
}

/** One thematic pathway grouping resources by what the creator needs next. */
interface TopicPathwaySection {
  id: string;
  heading: string;
  /** Reader question framed in plain language. */
  question: string;
  intro: string;
  links: TopicPathwayLink[];
}

/** One system position on the hard / soft / hybrid author-intent spectrum. */
interface TopicMagicKindCard {
  id: "hard" | "soft" | "hybrid";
  name: string;
  tagline: string;
  intent: string;
  predictability: string;
  tension: string;
  pitfall: string;
}

/**
 * Configuration for pathway-curated topic hubs such as `/topics/magic-systems`.
 * Extends `TopicHubBaseConfig` while organising guidance into distinct creator
 * pathways and framing hard, soft, and hybrid design against author intent.
 */
export interface TopicPathwayHubConfig extends TopicHubBaseConfig<PublicLabel> {
  pathwaysNavLabel: string;
  intentSpectrum: {
    heading: string;
    intro: string;
    note: string;
    kinds: TopicMagicKindCard[];
  };
  pathwaysHeading: string;
  pathwaysIntro: string;
  pathways: TopicPathwaySection[];
  examplesHeading: string;
  examplesIntro: string;
  exampleHighlightLabel: string;
  toolsHeading: string;
  toolsIntro: string;
  workflowHeading: string;
  workflowIntro: string;
  relatedHeading: string;
}
