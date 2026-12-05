import type { AnswerCategoryId, AnswerSummary } from "./schema";
import { answerSummaries } from "./pages/metadata";

export interface AnswerCategoryDefinition {
  id: AnswerCategoryId;
  title: string;
  description: string;
  icon: string;
}

export interface AnswerCategory extends AnswerCategoryDefinition {
  slugs: string[];
}

export const CATEGORY_DEFINITIONS: AnswerCategoryDefinition[] = [
  {
    id: "getting-started",
    title: "Getting Started & Table Setup",
    description:
      "Beginner onboarding, finding a group, choosing a ruleset, and running Session 0.",
    icon: "icon-[lucide--compass]",
  },
  {
    id: "session-prep",
    title: "Session Prep & Planning",
    description:
      "Prep volume, pacing, weekly prep checklists, expanding campaign premises, and levelling systems.",
    icon: "icon-[lucide--clipboard-list]",
  },
  {
    id: "adventure-design",
    title: "Adventure & Encounter Design",
    description:
      "One-shot structures, heist design, mystery clues, puzzle hints without spoilers, combat balance, and boss encounters.",
    icon: "icon-[lucide--swords]",
  },
  {
    id: "running-the-game",
    title: "Running at the Table",
    description:
      "Table dynamics, player engagement, specialist spotlights, NPC improvisation, and pacing live sessions.",
    icon: "icon-[lucide--dices]",
  },
  {
    id: "worldbuilding",
    title: "Worldbuilding & Setting Design",
    description:
      "Factions, pantheons, fictional religions, settlement layouts, star systems, and point crawls.",
    icon: "icon-[lucide--globe]",
  },
  {
    id: "campaign-notes",
    title: "Notes & Campaign Management",
    description:
      "Note structures, NPC relationship mapping, timelines, faction turn tracking, and campaign managers.",
    icon: "icon-[lucide--book-open]",
  },
];

/**
 * Builds categories dynamically by deriving slugs from the registered answers
 * according to each answer's `category` property.
 */
export function buildAnswerCategories(
  answersRegistry: Record<
    string,
    Pick<AnswerSummary, "slug" | "category">
  > = answerSummaries,
): AnswerCategory[] {
  const answerList = Object.values(answersRegistry);
  return CATEGORY_DEFINITIONS.map((category) => ({
    ...category,
    slugs: answerList
      .filter((answer) => answer.category === category.id)
      .map((answer) => answer.slug),
  }));
}

export const ANSWER_CATEGORIES: AnswerCategory[] = buildAnswerCategories();

/** Find the category for a specific answer slug */
export function getAnswerCategory(slug: string): AnswerCategory | undefined {
  return ANSWER_CATEGORIES.find((category) => category.slugs.includes(slug));
}

export interface CategorisedAnswers<
  T extends Pick<AnswerSummary, "category"> = AnswerSummary,
> {
  category: AnswerCategory;
  answers: T[];
}

/** Group a list of answers into their respective categories, maintaining category order */
export function groupAnswersByCategory<
  T extends Pick<AnswerSummary, "category">,
>(answers: T[]): CategorisedAnswers<T>[] {
  return ANSWER_CATEGORIES.map((category) => {
    const categoryAnswers = answers.filter(
      (answer) => answer.category === category.id,
    );

    return {
      category,
      answers: categoryAnswers,
    };
  }).filter((group) => group.answers.length > 0);
}
