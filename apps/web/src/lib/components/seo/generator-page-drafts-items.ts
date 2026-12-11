import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { ValidSlug } from "./generator-slugs";

export const itemDrafts = {
  item: {
    type: "item",
    title: "The Tollwarden's Ring",
    summary: "",
    content:
      "### Description\nA broad brass ring worn smooth on the inside, with the outline of a three-arched bridge engraved on its face. Rust-coloured mortar is caught in the middle arch; the band grows faintly warm when pressed to damaged stone.",
    lore: "### GM Reference Information\n- **Type**: Ring\n- **Rarity**: Common\n- **Theme**: Classic Fantasy\n\n### Magical Properties\n- **Passive Effect**: The ring warms when the wearer touches it to cracked load-bearing masonry. It warns that a surface is damaged but cannot reveal the cause or show whether the rest of the structure is safe.\n\n### Lore & History\nThe old tollwarden used this ring during bridge inspections. His successor insists it was stolen from the tollhouse; the missing ledger records a loan to the mason responsible for the western arch.",
    labels: ["rpg-item", "imported-draft"],
    status: "active",
  },
  "minor-magic-item": {
    type: "item",
    title: "Dusk Seal",
    summary: "",
    content:
      "### Description\nA thumb-sized wax seal pressed into a folded strip of grey paper. A charcoal handprint lies beneath the wax.",
    lore: "### Quick Reference\n- **Item Form**: Inscribed Scroll / Seal\n- **Usage Limit**: Single Use (Breaks / Consumed on Activation)\n- **Activation**: Peeling a seal or unwinding a cord\n- **Primary Utility**: Sensory & Detection\n- **Setting / Theme**: Classic Fantasy\n\n### Magical Effect & Mechanics\nPeel the seal to reveal handprints and tracks left by warm bodies in the room during the past hour. They glow for three minutes. The seal crumbles on use. It shows where someone passed, not who they were or when they passed.\n\n### Quirk or Drawback\nThe paper gives a faint chime when peeled.\n\n### Suggested Use in Play\nUse the seal to check whether someone touched a locked cabinet or crossed the floor before the watch arrived. It narrows the search but still leaves the party to identify the person.\n\n### Provenance & Rumour\nArchive custodians make these seals to investigate damaged locks. A suspiciously cheap batch bears the mark of the night watch's former quartermaster.",
    labels: ["minor-magic-item", "imported-draft"],
    status: "active",
  },
  "artifact-generator": {
    type: "item",
    title: "The Crown of the Flood Oath",
    summary: "",
    content:
      "### Description\nA river-battered bronze circlet studded with seven milky stones. Under water, the stones glow in the pattern of the old flood gates.",
    lore: "### Quick Reference\n- **Item Form**: Crown / Regalia of Rule\n- **Origin Era**: Ancient Dynasty\n- **Power Tier**: Regional Masterpiece (Dominates cities & provinces)\n- **Current Status**: Lost in Ruined Sanctuary\n- **Curse / Cost**: Strict Moral / Physical Taboo (Binds bearer's behavior)\n- **Setting / Theme**: Classic Fantasy\n\n### Artifact Powers & Manifestations\n- **Dormant Powers**: The bearer can steady a boat in floodwater for a short crossing.\n- **Awakened Powers**: The bearer can hold back the current at one gate long enough to evacuate a neighbourhood.\n- **Ascendant / Zenith Powers**: At all seven ancient gates, the bearer can redirect the flood for one night. Water must still go somewhere; decide which district or plain will receive it.\n\n### Attunement & Awakening Requirements\nSwear the flood oath before witnesses and repair one broken gate. Each further gate the bearer restores extends the crown's reach.\n\n### Cost, Curse, Corruption, or Taboo\nThe oath forbids refusing sanctuary to anyone fleeing floodwater. Break it and the crown falls dormant until the bearer repairs the harm.\n\n### Known History & Previous Keepers\nThe old river queens sealed the crown beneath the seventh gate after a ruler saved the capital by flooding its farms.\n\n### Interested Factions & Pursuers\n- **The Toll Council** wants to protect the market and preserve its toll revenue.\n- **The Reed Wardens** want to protect downstream farms and will oppose an unconsented diversion.\n- **The River Abbey** wants the crown placed under shared custody.\n\n### Rumours & Conflicting Legends\nBarge captains claim the seventh stone only shines for a crowned heir. In truth, it answers to the river oath, regardless of lineage.\n\n### Adventure Hooks\n- The spring flood exposes the ruined seventh gate.\n- The council offers the party a fortune to divert water away from the market.\n- The wardens seek proof that the old royal flood was deliberate.\n\n### Destruction or Sealing Conditions\nRemove the seven stones while all gates stand open at low water and return each to its gate. The crown becomes ordinary bronze.",
    labels: ["artifact", "relic", "imported-draft"],
    status: "active",
  },
} satisfies Partial<Record<ValidSlug, GeneratorOutput>>;
