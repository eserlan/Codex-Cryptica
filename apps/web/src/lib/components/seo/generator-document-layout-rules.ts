export interface LayoutRule {
  label: string;
  // Lore sections that stay in the right rail; everything else moves into the
  // main document.
  railSections: Set<string>;
  // Generators with GM reference lore fail closed when the model varies a
  // heading: unrecognised sections stay private in the right rail.
  unrecognizedLoreToRail?: boolean;
  // Sections intentionally exposed as narrative despite not being in the rail.
  documentSections?: Set<string>;
  // Bullets inside rail sections whose `- **Label**:` matches are lifted out
  // of the rail and grouped under `heading` in the main document. Use this for
  // verbose, story-bearing bullets (secrets, hooks) embedded in stat blocks.
  documentBullets?: { labels: Set<string>; heading: string };
}

// Content-ownership model (#1283): the center column owns narrative prose,
// the right rail owns compact label/value reference. Every lore section not
// claimed by a rule's railSections (including unrecognised AI-invented
// headings) moves into the main document. Generators without a rule keep
// their lore in the rail untouched. Rules are matched in order, so more
// specific labels come first.
const LAYOUT_RULES: LayoutRule[] = [
  {
    label: "table-card",
    railSections: new Set(["At a Glance"]),
  },
  {
    label: "vampire-clan",
    railSections: new Set(["GM Reference Information"]),
  },
  {
    label: "nomad-clan",
    railSections: new Set(["Clan Profile", "Notable Members", "Rival Faction"]),
    documentBullets: {
      labels: new Set(["Secret", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "faction-generator",
    railSections: new Set(["At a Glance", "Notable NPCs", "Rival Faction"]),
    documentBullets: {
      labels: new Set(["Secret", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "quest-generator",
    railSections: new Set(["Core Fields", "Key NPC"]),
  },
  {
    label: "puzzle-generator",
    unrecognizedLoreToRail: true,
    documentSections: new Set([
      "Player-Facing Setup",
      "Clues",
      "Character Spotlight Opportunities",
      "Alternate Solutions",
      "Failure & Escalation",
      "Running the Puzzle",
      "Scaling",
    ]),
    railSections: new Set([
      "At a Glance",
      "GM-Only Solution",
      "Escalating Hints",
    ]),
  },
  {
    label: "rpg-item",
    railSections: new Set(["GM Reference Information", "Magical Properties"]),
  },
  {
    label: "minor-magic-item",
    railSections: new Set(["Quick Reference"]),
  },
  {
    label: "artifact",
    railSections: new Set(["Quick Reference"]),
  },
  {
    label: "npc-generator",
    railSections: new Set(["At a Glance", "Personality"]),
    documentBullets: {
      labels: new Set(["Secret", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "kingdom-generator",
    railSections: new Set([
      "At a Glance",
      "Major Factions",
      "Rumours & Hooks",
      "Entity Seeds",
    ]),
    documentBullets: {
      labels: new Set(["Hidden Problem", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "nation-generator",
    unrecognizedLoreToRail: true,
    railSections: new Set([
      "At a Glance",
      "Power Blocs",
      "Rumours & Hooks",
      "Entity Seeds",
    ]),
    documentBullets: {
      labels: new Set(["Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "social-hub-generator",
    railSections: new Set([
      "At a Glance",
      "Notable Regulars",
      "Rumours",
      "Entity Seeds",
    ]),
    documentBullets: {
      labels: new Set(["Hidden Problem", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "tavern-generator",
    railSections: new Set([
      "At a Glance",
      "Notable Patrons",
      "Rumours",
      "Entity Seeds",
    ]),
    documentBullets: {
      labels: new Set(["Hidden Problem", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "deity-generator",
    railSections: new Set(["At a Glance", "Rituals & Taboos"]),
    documentBullets: {
      labels: new Set(["Secret", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "pantheon-generator",
    railSections: new Set(["At a Glance", "Rumours & Legends", "Entity Seeds"]),
    documentBullets: {
      labels: new Set(["Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "rpg-ship",
    unrecognizedLoreToRail: true,
    documentSections: new Set(["Captain, Officers & Crew", "Key Zones"]),
    railSections: new Set([
      "Ship Profile",
      "Complication",
      "Secret",
      "Adventure Hooks",
    ]),
  },
  {
    label: "rpg-location",
    railSections: new Set([
      "GM Reference Information",
      "Points of Interest",
      "Controlling Factions",
    ]),
  },
  {
    label: "world",
    railSections: new Set([
      "History",
      "Current Conflicts",
      "Mysteries",
      "Adventure Hooks",
    ]),
  },
  {
    label: "star-system",
    railSections: new Set([
      "History",
      "System-Wide Conflict or Mystery",
      "Adventure Hooks",
    ]),
  },
  {
    label: "bbeg-generator",
    // Lieutenants & Inner Circle and The Villain's Plan are each a full
    // narrative payoff (per-lieutenant paragraphs, per-stage breakdowns) —
    // deliberately NOT in the rail, mirroring council-vote's Council Members
    // exclusion. Only genuinely compact lookup sections stay in the rail.
    railSections: new Set([
      "Discovery Layers",
      "Weakness / Vulnerability",
      "Territory / Lair",
    ]),
  },
  {
    label: "villain-scheme-generator",
    // Objective, Motivation, Current Activity, Scheme Stages, Escalation If
    // Ignored, Consequences If Nobody Intervenes, and Possible Twist are all
    // narrative payoff (each is a paragraph or a per-stage breakdown, not a
    // quick lookup) — deliberately NOT in the rail, mirroring bbeg-generator's
    // Villain's Plan exclusion. Only the genuinely compact reference sections
    // (a bullet list of who/what is available, and a short list of
    // complications to remember mid-session) stay in the rail.
    railSections: new Set(["Resources & Minions", "Complications"]),
  },
  {
    label: "council-vote",
    // Council Members is deliberately NOT in the rail: each entry is a full
    // paragraph (public position, true agenda, persuasion angle, secret),
    // not a compact bullet — it's the generator's narrative payoff, not a
    // quick-lookup reference, so it belongs in the main column.
    railSections: new Set([
      "Voting Procedure",
      "Current Vote Estimate",
      "Council Members",
      "Antagonist Influence",
    ]),
  },
  {
    label: "heist",
    // Everything else the heist writes — Hidden Factor, Security Rings,
    // Complications, When the Prize Is Taken, The Getaway — is narrative
    // payoff a GM reads through, not a lookup. The rail keeps the three
    // genuinely at-a-glance sections: the 30-second summary, the alarm ladder
    // consulted every time the track ticks, and the flashback menu the GM
    // offers mid-scene.
    railSections: new Set([
      "GM Quick Reference",
      "Alarm Track",
      "Flashback Opportunities",
    ]),
  },
  {
    label: "encounter-generator",
    // Every other lore section (What Is Happening, Goals & Stakes,
    // Participants, Environment, Possible Approaches, Complication/Twist,
    // Outcomes & Consequences, Rewards/Discoveries) is per-entry narrative
    // payoff, mirroring council-vote/bbeg-generator's exclusions — only the
    // genuine quick-lookup summary stays in the rail.
    railSections: new Set(["At a Glance"]),
  },
  {
    label: "adventure",
    unrecognizedLoreToRail: true,
    documentSections: new Set(["Escalation & Act Beats", "Climax Crucible"]),
    railSections: new Set([
      "GM Briefing",
      "Hidden Truth & Midpoint Turn",
      "Complications & Escalating Pressures",
      "Rewards & Stakes",
      "Possible Outcomes",
      "Adventure Hooks",
    ]),
  },
  {
    label: "magic-system",
    unrecognizedLoreToRail: true,
    railSections: new Set([
      "At a Glance",
      "Author Intent & Adjudication Guide",
      "Hidden Truths, Loopholes & Escalation",
      "Connected Entities",
      "Adventure Hooks",
    ]),
  },
];

/** Privacy-sensitive rules take precedence over ordinary generator labels. */
export function findGeneratorLayoutRule(
  labels: string[],
): LayoutRule | undefined {
  const priority = ["nation-generator", "magic-system"].find((label) =>
    labels.includes(label),
  );
  return LAYOUT_RULES.find((rule) =>
    priority ? rule.label === priority : labels.includes(rule.label),
  );
}
