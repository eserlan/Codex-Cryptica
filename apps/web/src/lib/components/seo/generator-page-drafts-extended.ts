import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { ValidSlug } from "./generator-slugs";
import { cosmicDrafts } from "./generator-page-drafts-cosmos";
import { characterDrafts } from "./generator-page-drafts-characters";
import { itemDrafts } from "./generator-page-drafts-items";
import { factionDrafts } from "./generator-page-drafts-factions";
import { adventureDrafts } from "./generator-page-drafts-adventures";
import { businessDrafts } from "./generator-page-drafts-business";
import { worldbuildingDrafts } from "./generator-page-drafts-worldbuilding";
import { oneShotDrafts } from "./generator-page-drafts-one-shot";

// Keep the original catalogue order for consumers iterating over these drafts.
export const extendedSlugDrafts: Partial<Record<ValidSlug, GeneratorOutput>> = {
  "star-system": cosmicDrafts["star-system"],
  "origin-generator": characterDrafts["origin-generator"],
  personality: characterDrafts["personality"],
  item: itemDrafts["item"],
  "minor-magic-item": itemDrafts["minor-magic-item"],
  "artifact-generator": itemDrafts["artifact-generator"],
  "faction-roster": factionDrafts["faction-roster"],
  quest: adventureDrafts["quest"],
  rumour: adventureDrafts["rumour"],
  puzzle: adventureDrafts["puzzle"],
  "dark-fantasy-faction": factionDrafts["dark-fantasy-faction"],
  "urban-fantasy-faction": factionDrafts["urban-fantasy-faction"],
  "one-shot-adventure-generator": oneShotDrafts["one-shot-adventure-generator"],
  "plot-twist-generator": adventureDrafts["plot-twist-generator"],
  "bbeg-generator": characterDrafts["bbeg-generator"],
  "comic-book-event-generator": adventureDrafts["comic-book-event-generator"],
  "villain-scheme-generator": adventureDrafts["villain-scheme-generator"],
  "council-vote": factionDrafts["council-vote"],
  "secret-society": factionDrafts["secret-society"],
  constellation: cosmicDrafts["constellation"],
  "alien-race": characterDrafts["alien-race"],
  creature: characterDrafts["creature"],
  encounter: adventureDrafts["encounter"],
  heist: adventureDrafts["heist"],
  business: businessDrafts["business"],
  "mystery-investigation": adventureDrafts["mystery-investigation"],
  "language-generator": worldbuildingDrafts["language-generator"],
  "magic-system": worldbuildingDrafts["magic-system"],
};
