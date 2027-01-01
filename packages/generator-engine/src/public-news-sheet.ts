import { formatPublicScenarioConcept } from "./public-scenario-diversity";
/**
 * Public News Sheet generator (#1639) — a genre-flexible in-world news/rumour
 * handout generator, inspired by the cyberpunk "news-sheet" format but usable
 * across fantasy broadsheets, station newsfeeds, wasteland bulletins, and more.
 *
 * Framework-free per the unification plan (#1351): no AI client, no
 * sessionStorage. The web page builds prompts here, runs them through
 * aiClientManager, parses with parseNewsSheetResponse, and falls back to
 * generateNewsSheetLocal on failure. Session context is injected as a string.
 *
 * Output contract: `content` is the player-safe handout (masthead, lead story,
 * shorter articles, rumours, notices, adverts). `lore` is the GM version —
 * adventure hooks, the truth behind the stories, and entity seeds. Copying the
 * handout therefore never leaks GM-only material.
 */

import type { PublicGeneratorOutput } from "./public-generator-types";
import { NAME_BAN_PROMPT } from "./public-npc";
import {
  type Rng,
  defaultRng,
  pickFrom,
  indefiniteArticle,
} from "./random-utils";
import { parseFencedJson, asString } from "./llm-response-utils";
import { formatCampaignContextBlock } from "./campaign-context";
import { newsLexicon, newsPeople } from "./news-sheet-lexicon";
import {
  headlineCase,
  rollIssueIncidents,
  type NewsIncident,
} from "./news-sheet-incidents";
import { NEWS_SHEET_REPORTING_RULES } from "./news-sheet-reporting-rules";

export const newsSheetConfig = {
  genres: [
    "Fantasy",
    "Dark Fantasy",
    "Pirate",
    "Cyberpunk",
    "Sci-Fi",
    "Modern",
    "Horror",
    "Vampire",
    "Cosmic Horror",
    "Post-Apocalyptic",
    "Western",
    "Steampunk",
    "Lancer",
    "Space Opera Resistance",
    "Optimistic Exploration Sci-Fi",
  ],
  publicationTypesByGenre: {
    Fantasy: [
      "Town crier broadsheet",
      "Guild circular",
      "Market-square gossip sheet",
      "Royal gazette",
      "Temple bulletin",
    ],
    "Dark Fantasy": [
      "Plague-ward notice sheet",
      "Inquisition gazette",
      "Underground pamphlet",
      "Gravekeepers' register",
      "Cursed almanac",
    ],
    Pirate: [
      "Port-town broadside",
      "Bounty board digest",
      "Smugglers' tide-sheet",
      "Naval dispatch",
      "Tavern rumour roll",
    ],
    Cyberpunk: [
      "Street screamsheet",
      "Data-terminal newsfeed",
      "Corporate press release wire",
      "Pirate signal broadcast",
      "Gang-turf zine",
    ],
    "Sci-Fi": [
      "Station newsfeed",
      "Colony bulletin",
      "Trade-lane dispatch",
      "Fleet-wide broadcast",
      "Frontier relay digest",
    ],
    Modern: [
      "Local tabloid",
      "Community newsletter",
      "Conspiracy zine",
      "City desk daily",
      "Late-night radio transcript",
    ],
    Horror: [
      "Small-town weekly",
      "Occult circular",
      "Missing-persons digest",
      "Parish newsletter",
      "Anonymous chain letter",
    ],
    Vampire: [
      "Encrypted Elysium courier",
      "Midnight club flyer",
      "Nocturne rumour-sheet",
      "Police scanner transcript",
      "Sealed blood-court writ",
    ],
    "Cosmic Horror": [
      "Restricted field report",
      "Observatory circular",
      "Missing-expedition bulletin",
      "University archive notice",
      "Coastal quarantine dispatch",
    ],
    "Post-Apocalyptic": [
      "Bunker bulletin",
      "Caravan trade-sheet",
      "Settlement wall postings",
      "Radio relay transcript",
      "Scavengers' almanac",
    ],
    Western: [
      "Frontier weekly",
      "Telegraph digest",
      "Wanted-poster gazette",
      "Railroad company circular",
      "Saloon rumour board",
    ],
    Steampunk: [
      "Penny broadsheet",
      "Aether-wire dispatch",
      "Guild patent gazette",
      "Airship dock circular",
      "Agitators' pamphlet",
    ],
    Lancer: [
      "Union administrative bulletin",
      "Outpost comms digest",
      "Pilot mess-hall zine",
      "Corporate frontier wire",
      "Colonial settlement post",
    ],
    "Space Opera Resistance": [
      "Imperial propaganda wire",
      "Resistance underground broadcast",
      "Smugglers' port bulletin",
      "Scrap-town notice board",
      "Sector traffic digest",
    ],
    "Optimistic Exploration Sci-Fi": [
      "Station promenade daily",
      "Fleet science digest",
      "Diplomatic corps briefing sheet",
      "Academy campus paper",
      "Frontier survey bulletin",
    ],
  } as Record<string, string[]>,
  tones: [
    "Sober & factual",
    "Tabloid & sensational",
    "Paranoid & conspiratorial",
    "State propaganda",
    "Gonzo & unhinged",
  ],
  biases: [
    "Independent (mostly)",
    "State or ruler-owned mouthpiece",
    "Corporate / guild-owned",
    "Faction propaganda organ",
    "Underground / pirate press",
    "Community volunteer-run",
  ],
  censorLevels: [
    "Uncensored",
    "Lightly edited",
    "Heavily censored (redactions show)",
    "Rewritten by the censor's office",
  ],
  hookDensities: ["Light (1 hook)", "Standard (2-3 hooks)", "Dense (4+ hooks)"],
};

export interface NewsSheetGeneratorOptions {
  genre?: string;
  publicationType?: string;
  tone?: string;
  bias?: string;
  censorLevel?: string;
  hookDensity?: string;
  /** Optional settlement/region/publication name to anchor the sheet. */
  placeName?: string;
  /** Optional current crisis or headline event to lead with. */
  headlineEvent?: string;
  campaignContext?: string;
}

export interface ResolvedNewsSheet {
  genre: string;
  publicationType: string;
  tone: string;
  bias: string;
  censorLevel: string;
  hookDensity: string;
  placeName?: string;
  headlineEvent?: string;
  campaignContext?: string;
  varianceSeed: number;
}

export interface NewsSheetPrompt {
  systemInstruction: string;
  userMessage: string;
  resolved: ResolvedNewsSheet;
}

function resolveNewsSheet(
  options: NewsSheetGeneratorOptions,
  rng: Rng,
): ResolvedNewsSheet {
  const genre = options.genre || pickFrom(newsSheetConfig.genres, rng);
  const publicationTypes =
    newsSheetConfig.publicationTypesByGenre[genre] ??
    newsSheetConfig.publicationTypesByGenre["Fantasy"];
  return {
    genre,
    publicationType: options.publicationType || pickFrom(publicationTypes, rng),
    tone: options.tone || newsSheetConfig.tones[1],
    bias: options.bias || newsSheetConfig.biases[0],
    censorLevel: options.censorLevel || newsSheetConfig.censorLevels[0],
    hookDensity: options.hookDensity || newsSheetConfig.hookDensities[1],
    placeName: options.placeName?.trim() || undefined,
    headlineEvent: options.headlineEvent?.trim() || undefined,
    campaignContext: options.campaignContext?.trim() || undefined,
    varianceSeed: Math.floor(rng() * 99991) + 10,
  };
}

export function buildNewsSheetPrompt(
  options: NewsSheetGeneratorOptions = {},
  sessionContext = "",
  rng: Rng = defaultRng,
): NewsSheetPrompt {
  const resolved = resolveNewsSheet(options, rng);
  const systemInstruction = `You are an expert RPG campaign writer and in-world journalist. You generate immediately usable in-world news sheets (known as "screamsheets" in cyberpunk settings only) for tabletop GMs in JSON format. You write in the register of the specified genre and editorial tone — a corporate cyberpunk newsfeed sounds nothing like a fantasy town crier's broadsheet, and a propaganda organ sounds nothing like a pirate press zine.

OUTPUT FORMAT — return ONLY a valid JSON object, no markdown fences:
{
  "title": "The publication's name — genre-appropriate and specific (e.g. 'The Gutter Signal', 'The Scrap Yard Crier', 'Relay Nine Bulletin'). Avoid stock names like The Daily News or The Gazette on its own.",
  "summary": "One sentence: what this publication is, who runs it, and the issue's biggest story.",
  "content": "Markdown. This is the PLAYER-SAFE handout — never reveal GM secrets, the truth behind stories, or adventure-hook framing here. Use exactly this structure:\\n# <publication name>\\n*<tagline> — <issue number or in-world date>*\\n\\n## <Specific lead headline in the publication's voice>\\nLead story: 4-7 sentences in 2-4 short paragraphs, following the reporting rules, shaped by the publication's bias and censor level.\\n\\n### <Second headline>\\n2-3 sentences.\\n\\n### <Third headline>\\n2-3 sentences.\\n\\n(2-4 secondary stories total)\\n\\n### Notices & Classifieds\\n- 3-5 short in-world classified ads, public notices, or personal messages\\n\\n### Word on the Street\\n- 2-4 rumours reported as hearsay\\n\\n### A Message from Our Sponsors\\nOne short in-world advert or piece of propaganda, in the sponsor's voice.",
  "lore": "Markdown. This is the GM VERSION. Use EXACTLY this structure:\\n### Editorial Slant\\n- **Publication**: name and type\\n- **Ownership / Bias**: who really controls it and what they spin\\n- **Censorship**: what was cut, softened, or invented this issue\\n### The Truth Behind the Stories\\n- **<headline>**: what actually happened, one entry per story that hides something, including which printed rumour is wrong and how\\n### Adventure Hooks\\n- hook (match the requested hook density; each hook ties to a story, rumour, or classified above and names who is involved and what the party can do)\\n### Entity Seeds\\n- 3-4 Codex entity suggestions arising from this issue (e.g. '**Character**: the missing dockhand')",
  "labels": ["2-4 lowercase genre-appropriate tags, plus 'rpg-handout', 'news-sheet-generator', 'imported-draft'"]
}

${NEWS_SHEET_REPORTING_RULES}

QUALITY RULES:
- Every story, ad, and rumour must fit the genre's technology, slang, and concerns.
- The bias and censor level must visibly shape the writing — a censored sheet has suspicious gaps or bland euphemisms; a propaganda organ praises its owner.
- Stories should name specific people, places, and factions; at least one story, one rumour, and one classified should connect to the same underlying event from different angles.
- Rumours and classifieds should be specific and slightly wrong in interesting ways, not generic filler.
- The handout must read as a real in-world document a GM can print and hand to players.
- ${NAME_BAN_PROMPT}
${sessionContext}`;

  const userMessage = `Generate an in-world news sheet. Variation seed: ${resolved.varianceSeed}.
- Genre / Setting: ${resolved.genre}
- Publication Type: ${resolved.publicationType}
- Editorial Tone: ${resolved.tone}
- Ownership / Bias: ${resolved.bias}
- Censor Level: ${resolved.censorLevel}
- Hook Density: ${resolved.hookDensity}${resolved.placeName ? `\n- Settlement / Region / Publication Name: ${resolved.placeName}` : ""}${resolved.headlineEvent ? `\n- Current Crisis or Headline Event (lead with this): ${resolved.headlineEvent}` : ""}${formatCampaignContextBlock(resolved.campaignContext)}
${formatPublicScenarioConcept(resolved.genre, resolved.tone, rng, true)}`;

  return { systemInstruction, userMessage, resolved };
}

export function parseNewsSheetResponse(text: string): PublicGeneratorOutput {
  const data = parseFencedJson<Record<string, unknown>>(text);
  return {
    type: "note",
    title: asString(data.title) || "The Unnamed Bulletin",
    summary: asString(data.summary),
    content: asString(data.content),
    lore: asString(data.lore),
    labels: Array.isArray(data.labels)
      ? data.labels.filter(
          (label): label is string => typeof label === "string",
        )
      : ["rpg-handout", "news-sheet-generator", "imported-draft"],
    status: "active",
  };
}

// ---------------------------------------------------------------------------
// Local table-based fallback
// ---------------------------------------------------------------------------

const PUBLICATION_ADJECTIVES = [
  "Gutter",
  "Harbourside",
  "Midnight",
  "Copper",
  "Crooked",
  "Honest",
  "Iron",
  "Grey",
  "Last",
  "Northside",
  "Broken",
  "Free",
];

const PUBLICATION_NOUNS_BY_GENRE: Record<string, string[]> = {
  Cyberpunk: ["Signal", "Feed", "Wire", "Static", "Uplink", "Splice"],
  "Sci-Fi": ["Relay", "Beacon", "Dispatch", "Transmission", "Orbit"],
  Modern: ["Ledger", "Observer", "Dispatch", "Record", "Examiner"],
  Horror: ["Vigil", "Lantern", "Register", "Witness", "Knell"],
  Vampire: ["Nocturne", "Whisper", "Ledger", "Pulse", "Courier"],
  "Post-Apocalyptic": ["Bulletin", "Wind", "Salvage", "Warning", "Ember"],
  Western: ["Clarion", "Telegraph", "Sentinel", "Star", "Dust"],
  Steampunk: ["Gazette", "Cog", "Whistle", "Manifold", "Pressure"],
  Fantasy: ["Herald", "Crier", "Quill", "Bellman", "Proclamation"],
  "Dark Fantasy": ["Knell", "Shroud", "Lament", "Reliquary", "Omen"],
  Pirate: ["Broadside", "Tide", "Gull", "Anchor", "Lantern"],
  Lancer: ["Manifest", "Relay", "Printout", "Frequency", "Circuit"],
  "Space Opera Resistance": [
    "Transmission",
    "Signal",
    "Frequency",
    "Dispatch",
    "Cell",
  ],
  "Optimistic Exploration Sci-Fi": [
    "Horizon",
    "Survey",
    "Beacon",
    "Chronicle",
    "Starlog",
  ],
};

function publicationNouns(genre: string): string[] {
  return (
    PUBLICATION_NOUNS_BY_GENRE[genre] ?? PUBLICATION_NOUNS_BY_GENRE["Fantasy"]
  );
}

const TAGLINES = [
  "All the truth we are allowed to print",
  "First with the worst",
  "Read it before they deny it",
  "Independent since the last change of management",
  "The only sheet that pays its informants",
  "If we printed everything, we'd be dead",
];

/** Small ads that make no claim about the week's events. */
const SMALL_ADS = [
  "LOST: One key, iron, old. No questions asked on return. Reward negotiable.",
  "FOR SALE: Storage space, dry, private, recently vacated. Viewing by night only.",
  "NOTICE: The establishment formerly known for its back room wishes it known that there is no back room and never was.",
  "PERSONAL: M — the arrangement stands. Same place. Bring what you owe. — V",
];

const ADVERTS = [
  "TRUSTED HANDS SECURITY — because the watch works for someone, and it isn't you.",
  "GRANDMOTHER'S REMEDY — for aches, dread, and memories. Now in the larger bottle.",
  "THE HONEST SCALES, PURVEYORS OF GOODS — everything legitimate, receipts on request, no refunds.",
];

type Voice = "sober" | "loud" | "doubt" | "official" | "gonzo";

/** How ownership, tone and censorship change what gets printed. */
interface EditorialSlant {
  voice: Voice;
  /** The owner's side is told first, and awkward questions are left out. */
  officialLed: boolean;
  censorship: "none" | "light" | "redacted" | "rewritten";
  /** The publication protects its source as a matter of course. */
  shieldsSources: boolean;
}

const VOICE_BY_TONE: Record<string, Voice> = {
  "Tabloid & sensational": "loud",
  "Paranoid & conspiratorial": "doubt",
  "State propaganda": "official",
  "Gonzo & unhinged": "gonzo",
};

const OWNER_LED_BIASES = new Set([
  "State or ruler-owned mouthpiece",
  "Corporate / guild-owned",
  "Faction propaganda organ",
]);

const CENSORSHIP_BY_LEVEL: Record<string, EditorialSlant["censorship"]> = {
  "Lightly edited": "light",
  "Heavily censored (redactions show)": "redacted",
  "Rewritten by the censor's office": "rewritten",
};

function editorialSlant(resolved: ResolvedNewsSheet): EditorialSlant {
  const censorship = CENSORSHIP_BY_LEVEL[resolved.censorLevel] ?? "none";
  const voice =
    censorship === "rewritten"
      ? "official"
      : (VOICE_BY_TONE[resolved.tone] ?? "sober");
  return {
    voice,
    officialLed: voice === "official" || OWNER_LED_BIASES.has(resolved.bias),
    censorship,
    shieldsSources: resolved.bias === "Underground / pirate press",
  };
}

function headlineFor(incident: NewsIncident, voice: Voice): string {
  const { plain, loud, official } = incident.headlines;
  switch (voice) {
    case "loud":
      return loud.toUpperCase();
    case "official":
      return headlineCase(official);
    case "doubt":
      return `${headlineCase(plain)}; Questions Go Unanswered`;
    case "gonzo":
      return `We Went to Look: ${headlineCase(plain)}`;
    default:
      return headlineCase(plain);
  }
}

const CLOSING_LINE_BY_VOICE: Record<Voice, string> = {
  sober: "",
  loud: "Did you see it happen? This paper wants to hear from you.",
  doubt:
    "This paper has asked to see the records. In our opinion, the silence is an answer.",
  official: "The public is thanked for its patience and cooperation.",
  gonzo:
    "Your correspondent stood there for an hour, was moved on twice, and recommends neither the view nor the company.",
};

function namesWitness({ censorship, shieldsSources }: EditorialSlant) {
  return censorship === "none" && !shieldsSources;
}

function printsOpenQuestion({ censorship, officialLed }: EditorialSlant) {
  return censorship === "none" && !officialLed;
}

function witnessParagraph(incident: NewsIncident, slant: EditorialSlant) {
  if (slant.censorship === "rewritten") return "";
  const { name, role } = incident.witness;
  const described = `${indefiniteArticle(role)} ${role}`;
  const source = namesWitness(slant)
    ? `${name}, ${described}`
    : slant.censorship === "redacted"
      ? `█████ ███████, ${described}`
      : `${described} who asked not to be named`;
  return `"${incident.quote}," said ${source}.`;
}

function officialParagraph(
  incident: NewsIncident,
  slant: EditorialSlant,
  authority: string,
) {
  const question = printsOpenQuestion(slant)
    ? incident.unknown
    : slant.censorship === "redacted"
      ? `[One sentence removed by order of the ${authority}.]`
      : "";
  return [incident.officialLine, question].filter(Boolean).join(" ");
}

function leadStory(
  incident: NewsIncident,
  slant: EditorialSlant,
  authority: string,
): string {
  const sources = [
    witnessParagraph(incident, slant),
    officialParagraph(incident, slant, authority),
  ];
  if (slant.officialLed) sources.reverse();
  return [
    `${incident.lead} ${incident.detail}`,
    ...sources,
    CLOSING_LINE_BY_VOICE[slant.voice],
  ]
    .filter(Boolean)
    .join("\n\n");
}

function censorshipNote(
  resolved: ResolvedNewsSheet,
  slant: EditorialSlant,
  lead: NewsIncident,
): string {
  const notes = [
    slant.censorship === "none"
      ? "Uncensored. The issue ran as filed, though the editor's own bias still shaped the framing."
      : `${resolved.censorLevel}. The lead was softened, and one other story this issue was killed entirely.`,
  ];
  if (!printsOpenQuestion(slant)) {
    notes.push(`Left out of the lead: "${lead.unknown}"`);
  }
  if (!namesWitness(slant)) {
    notes.push(
      `The lead's source, not named in print, is ${lead.witness.name}, ${indefiniteArticle(lead.witness.role)} ${lead.witness.role}.`,
    );
  }
  return notes.join(" ");
}

function selectHooks(incidents: NewsIncident[], hookDensity: string): string[] {
  const [lead, ...briefs] = incidents;
  if (hookDensity.startsWith("Light")) return [lead.hooks[0]];
  if (hookDensity.startsWith("Dense")) {
    const hooks = [...lead.hooks, ...briefs.map((brief) => brief.hooks[0])];
    // A headline event can rule out the stock stories; keep the promised four.
    const short = Math.max(0, 4 - hooks.length);
    return [...hooks, ...(lead.spareHooks ?? []).slice(0, short)];
  }
  return [...lead.hooks];
}

function bulletList(items: string[]): string {
  return items.map((item) => `- ${item}`).join("\n");
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function generateNewsSheetLocal(
  options: NewsSheetGeneratorOptions = {},
  rng: Rng = defaultRng,
): PublicGeneratorOutput {
  const resolved = resolveNewsSheet(options, rng);
  const publicationName =
    resolved.placeName ||
    `The ${pickFrom(PUBLICATION_ADJECTIVES, rng)} ${pickFrom(publicationNouns(resolved.genre), rng)}`;
  const tagline = pickFrom(TAGLINES, rng);
  const issueNumber = Math.floor(rng() * 900) + 12;
  const lex = newsLexicon(resolved.genre);
  const [editorName, ...people] = newsPeople(resolved.genre, rng);
  const incidents = rollIssueIncidents(
    lex,
    people,
    resolved.headlineEvent,
    rng,
  );
  const [lead, ...briefs] = incidents;
  const slant = editorialSlant(resolved);
  const leadHeadline = headlineFor(lead, slant.voice);
  const followUpHeadline = headlineCase(lead.followUp.headline);
  const briefHeadlines = briefs.map((brief) =>
    headlineCase(
      slant.officialLed ? brief.headlines.official : brief.headlines.plain,
    ),
  );
  const advert = slant.officialLed
    ? `THE ${lex.authority.toUpperCase()} — working for you, whether or not you have noticed. Report concerns to the ${lex.watch}.`
    : pickFrom(ADVERTS, rng);

  const publicationType = resolved.publicationType.toLowerCase();
  const summary = `Issue ${issueNumber} of ${publicationName}, ${indefiniteArticle(publicationType)} ${publicationType}. Lead story: ${leadHeadline}.`;

  const content = `# ${publicationName}
*${tagline} — Issue No. ${issueNumber}*

## ${leadHeadline}
${leadStory(lead, slant, lex.authority)}

${[
  `### ${followUpHeadline}\n${lead.followUp.body}`,
  ...briefs.map(
    (brief, i) =>
      `### ${briefHeadlines[i]}\n${brief.lead} ${brief.officialLine}`,
  ),
].join("\n\n")}

### Notices & Classifieds
${bulletList([
  lead.notice,
  ...incidents.map((incident) => incident.classified),
  pickFrom(SMALL_ADS, rng),
])}

### Word on the Street
${bulletList(incidents.map((incident) => sentence(incident.rumour)))}

### A Message from Our Sponsors
${advert}`;

  const lore = `### Editorial Slant
- **Publication**: ${publicationName} — ${resolved.publicationType}
- **Ownership / Bias**: ${resolved.bias}. Editor ${editorName} decides what runs — and what gets buried.
- **Censorship**: ${censorshipNote(resolved, slant, lead)}${
    resolved.campaignContext
      ? `\n- **Campaign context**: ${resolved.campaignContext.replace(/\s+/g, " ")}`
      : ""
  }

### The Truth Behind the Stories
${bulletList([
  `**${leadHeadline}**: ${lead.truth}`,
  `**${followUpHeadline}**: ${lead.followUpTruth}`,
  ...briefs.map((brief, i) => `**${briefHeadlines[i]}**: ${brief.truth}`),
])}

### Adventure Hooks
${bulletList(selectHooks(incidents, resolved.hookDensity))}

### Entity Seeds
- **${publicationName}** (Organisation): the publication itself. Its office, press and archive are all usable locations.
- **${editorName}** (Character): the editor, who knows more than the sheet prints.
${bulletList(incidents.map((incident) => incident.seed))}`;

  return {
    type: "note",
    title: `${publicationName} — Issue ${issueNumber}`,
    summary,
    content,
    lore,
    labels: ["rpg-handout", "news-sheet-generator", "imported-draft"],
    status: "active",
  };
}
