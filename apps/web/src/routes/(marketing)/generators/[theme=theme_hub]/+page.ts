import { error } from "@sveltejs/kit";
import type { EntryGenerator, PageLoad } from "./$types";
import { VALID_HUB_THEMES } from "../../../../params/theme_hub";

export const prerender = true;

export type ThemeSlug =
  | "fantasy"
  | "pirate"
  | "cyberpunk"
  | "sci-fi"
  | "post-apocalyptic"
  | "modern"
  | "gothic-horror"
  | "vampire"
  | "cosmic-horror"
  | "western"
  | "steampunk"
  | "lancer"
  | "space-opera-resistance"
  | "optimistic-exploration-sci-fi"
  | "space-western"
  | "superhero";
export const load: PageLoad = ({ params }) => {
  if (!VALID_HUB_THEMES.has(params.theme)) {
    throw error(404, "Theme not found");
  }
  return { theme: params.theme as ThemeSlug };
};

export const entries: EntryGenerator = () => [
  { theme: "fantasy" },
  { theme: "pirate" },
  { theme: "cyberpunk" },
  { theme: "sci-fi" },
  { theme: "post-apocalyptic" },
  { theme: "modern" },
  { theme: "gothic-horror" },
  { theme: "vampire" },
  { theme: "cosmic-horror" },
  { theme: "western" },
  { theme: "steampunk" },
  { theme: "lancer" },
  { theme: "space-opera-resistance" },
  { theme: "optimistic-exploration-sci-fi" },
  { theme: "space-western" },
  { theme: "superhero" },
];
