/**
 * Graph-First Stage 1–3 Prompt Builders for Adventure Generation (Phase 1).
 */

import type {
  AdventureGeneratorOptions,
  AdventurePrompt,
} from "../public-adventure";
import {
  type AdventureScaleProfile,
  buildActFraming,
  buildPremiseAmbitionDirectives,
  isAssetCentricPremise,
  MAX_CAST_DILEMMAS,
} from "./adventure-scale";
import { buildHorizonModeDirective } from "./adventure-horizon-prompts";
import {
  ALLY_FIRST_RULE,
  CLOCK_NAME_RULE,
  CLOCK_UNITS_RULE,
  COLD_OPEN_RULE,
  DILEMMA_HOME_RULE,
  DISTINCT_CAST_NAMES_RULE,
  CLOCK_MOVER_RULE,
  CLUE_NO_FALSE_SAFETY_RULE,
  MIDPOINT_NOT_GOAL_RULE,
  MIDPOINT_NOT_YET_RULE,
  MIDPOINT_REASON_RULE,
  SKIPPED_PLACE_RULE,
  CHOICE_MEANING_RULE,
  ENDINGS_RULE,
  EVERY_OPTION_WORKS_RULE,
  EVERY_SIDE_SPEAKS_RULE,
  NAMED_DECIDER_RULE,
  COMES_TO_FINALE_RULE,
  GOAL_LEARNED_RULE,
  KEY_STEP_RULE,
  MYSTERY_ANSWERED_RULE,
  WHY_NOW_RULE,
  NO_META_TERMS_RULE,
  NO_TRAVEL_TIMES_RULE,
  OBSERVABLE_TURN_RULE,
  PRONOUN_RULE,
  SECRET_NOT_CLUE_RULE,
  TACTIC_NO_SPOILER_RULE,
  THREAT_DETAIL_RULE,
  TURNCOAT_PRICE_RULE,
  OPENING_PLACE_RULE,
  TAKEN_FIRST_RULE,
  TURN_KEEPS_CLOCK_RULE,
  TURN_PLACE_RULE,
  TURN_ROUTE_RULE,
  VILLAIN_OPPOSITION_RULE,
  villainDriversLine,
} from "./adventure-writing-rules";
import { STAGE3_CONTENT_RULES } from "./adventure-content-rules";
import { adventureVarietyBlock } from "./adventure-variety";
import type { AdventurePrepMode } from "./adventure-scenario-types";

type Json = Record<string, unknown>;

function hasVillainMotive(established: Json): boolean {
  return (
    typeof established.villainMotive === "string" &&
    established.villainMotive.trim().length > 0
  );
}

export interface CastCounts {
  locations: number;
  npcs: number;
}

export interface ConsequenceCounts {
  threats: number;
  discoveries: number;
  complications: number;
  rewards: number;
  outcomes: number;
  hooks: number;
  escalationBeats: number;
  climaxSetPieces: number;
}

function stageMessage(
  prompt: AdventurePrompt,
  contextPrefix: string,
  stage: string,
  established: Json | null,
  task: string,
  schema: string,
): string {
  return `${contextPrefix}${prompt.briefing}

${stage}
${
  established
    ? `
Established in earlier stages. This is fixed: use these names exactly, and do not change, rename or contradict any of it:
${JSON.stringify(established, null, 2)}
`
    : ""
}
${task}

Return ONLY a JSON object with exactly these fields, and no others:
${schema}`;
}

export function situationMessage(
  prompt: AdventurePrompt,
  contextPrefix: string,
  options: AdventureGeneratorOptions,
  profile: AdventureScaleProfile,
): string {
  const assetCentric = isAssetCentricPremise(
    options.archetype ?? prompt.resolved.archetype,
    options.seed,
  );
  const ambition = buildPremiseAmbitionDirectives(profile, {
    genre: prompt.resolved.genre,
    archetype: prompt.resolved.archetype,
    seed: options.seed,
  });

  const assetGuidance = assetCentric
    ? `- Every objective asset (cargo, evidence, prisoners, relics, VIPs) with the named place it is in right now and who holds it, if anyone. Keep them to at most ${profile.maxAssetPlaces} places and ${profile.maxAssetHolders} holders. If assets are split, state that allocation explicitly in initialSituation. Set "holderKind" to "thing" when the holder is a machine, system or place rather than a person or group.`
    : `- This premise is NOT a split-MacGuffin fetch quest: return "assets": [] unless the user's GIVEN SITUATION explicitly introduces physical custody items or captives to recover.`;
  const driversLine = villainDriversLine(prompt.villainDrivers ?? []);
  const driversGuidance = driversLine
    ? driversLine
    : "Only when a person or faction leads the threat: if the user's GIVEN SITUATION already gives the villain a reason, that reason wins. Greedy, cruel and monstrous motives remain valid; leave empty or omit for a non-person threat (a flood, beast or machine).";

  return stageMessage(
    prompt,
    contextPrefix,
    "STAGE 1 OF 3: the situation.",
    null,
    `Write the situation that the rest of the adventure must build on.
${ambition}
${prompt.variety ? `\n${adventureVarietyBlock(prompt.variety)}\n` : ""}
Establish only:
- the title and a ONE-sentence throughline that governs everything else;
- "villain": the proper name of the one person who leads the threat, never an organisation or a title. They face the party in the final scene; use this name wherever the text means them. Leave it empty when the threat is not led by a person (a flood, beast or machine). ${ALLY_FIRST_RULE};
- optional internal GM-only "villainMotive": when a person leads the threat, one sentence in the villain's own terms before writing the opening and objective — never a separate section or read-aloud text. ${driversGuidance}
- "endings": plain sentences that every later stage must follow. ${ENDINGS_RULE}. "threatRule" says what brings the disaster closer and what holds it off; "success", "timeRunsOut" and "villainWins" say what is true afterwards for the community, the people and things the objective is about, and the villain. Leave "villainWins" empty when no person leads the threat;
- "coldOpen": a vivid, in-medias-res Cold Open (2 sentences) placing the party inside immediate sensory tension — NOT a dry executive summary. Write it as ${COLD_OPEN_RULE}. ${OPENING_PLACE_RULE};
- "initialSituation": the GM's note (1-2 sentences): what or who set events in motion, why inaction is fatal right now, and the party's stake;
- ONE primary objective with explicit success conditions and the pressure that makes delay costly (<= 550 chars). ${CLOCK_UNITS_RULE}. ${CLOCK_NAME_RULE}. ${CLOCK_MOVER_RULE}. ${NO_TRAVEL_TIMES_RULE};
- "delivery": only when the objective has the party take, steal, find or free something or someone and THEN bring it to another place: "what" is its name, exactly as in "assets" when it is listed there, and "to" is the proper name of the place it must reach. Name both in the objective. The final scene happens at "to": the villain comes there to stop them, or is already waiting, and the taking happens earlier. "midpointTurn" happens before the party reaches "to", never there. Never use the place where the party starts, the place it is taken from or a person as "to". Leave both empty when the party already has it or is handed it at the start, when it is in pieces at several places, or when taking it is itself the end of the objective;
- "hiddenTruth": the GM-only truth beneath the surface crisis that reframes what is really happening (and who, if anyone, is behind it). ${VILLAIN_OPPOSITION_RULE}. ${WHY_NOW_RULE}. ${MYSTERY_ANSWERED_RULE}. ${CHOICE_MEANING_RULE}. ${TURNCOAT_PRICE_RULE};
- "midpointTurn": what flips or escalates irreversibly once the party commits past the opening act. Trigger it with something the party finds or does, not simply by arriving somewhere, and never with a person, proof or object they only reach in the final scene. ${OBSERVABLE_TURN_RULE}. ${MIDPOINT_NOT_YET_RULE}. ${MIDPOINT_REASON_RULE}. ${MIDPOINT_NOT_GOAL_RULE}. ${TAKEN_FIRST_RULE}. ${TURN_KEEPS_CLOCK_RULE}. ${COMES_TO_FINALE_RULE}. If the turn needs something made or done, do not say in "primaryObjective" where or when: the places are fixed later. Do not promise a hidden route or shortcut between places here because the routes are fixed after Stage 1. The turn happens after the party has left the opening place and before they reach the final one, so it never depends on someone or something that stays at either. The places are fixed later too, so do not set the turn on a road, bridge, causeway or other site of its own: say what the party does and what changes;
- "keyPeople": the one or two people the objective cannot succeed without, or three when three groups must agree, each with a proper name: someone the party must protect, bring, free or find ("protect"), or someone whose decision it hangs on ("persuade"). If the objective mentions such a person only by title ("the keep's commander"), name them here. ${EVERY_SIDE_SPEAKS_RULE}: when groups must agree, these are those people, one per group. Have at most three groups agree; if the GIVEN SITUATION has more, one of the three people also speaks for the others, and "primaryObjective" says so. ${NAMED_DECIDER_RULE}. Leave out the villain, groups and the party; [] if the objective hangs on nobody. "meet" says where the party first meets them: "start" only when the opening scene happens at their own home or workplace, or they are the one who brings the party in (the surgeon whose clinic the party is in); "climax" for anyone who is somewhere else, keeps the place of the final scene or must be reached (a queen in her court, a warden at the boundary). When people must agree with each other, at least one is met at the "start", so open the adventure where they are;
${assetGuidance}`,
    `{
  "title": "Evocative, specific title for this adventure.",
  "summary": "1-2 sentence premise: what is this adventure about and why should players care?",
  "throughline": "ONE sentence: what or who set events in motion, what is at stake, and how that leads to the initial situation and primary objective.",
  "villain": "Proper name of the person who leads the threat, or empty",
  "villainMotive": "Optional (GM-only): when a person leads the threat, one sentence in the villain's own terms (not necessarily sympathetic; greedy, cruel and monstrous remain valid), or empty/omitted for a flood, beast or machine.",
  "endings": { "threatRule": "", "success": "", "timeRunsOut": "", "villainWins": "" },
  "coldOpen": "2 vivid in-medias-res sentences putting the party straight into immediate tension.",
  "initialSituation": "1-2 sentences establishing the inciting crisis and PC stake.",
  "primaryObjective": "One clear objective with explicit success conditions and the pressure that makes inaction costly.",
  "delivery": { "what": "", "to": "" },
  "hiddenTruth": "The GM-only underlying truth beneath the crisis, and what changed to bring it to a head now.",
  "midpointTurn": "The irreversible escalation or reversal at the midpoint.",
  "keyPeople": [{ "name": "", "part": "protect | persuade", "meet": "start | climax" }],
  "assets": [
    { "name": "", "status": "essential | expendable | optional | secretly critical", "place": "the named building or spot it is in now, never a person or a whole village or town", "heldBy": "the named person or faction holding it, 'the party' if the players have it, or empty", "holderKind": "person | group | thing" }
  ]
}`,
  );
}

export function castMessage(
  prompt: AdventurePrompt,
  contextPrefix: string,
  situation: Json,
  counts: CastCounts,
  profile: AdventureScaleProfile,
  prepMode: AdventurePrepMode = "full",
  structureBlock = "",
): string {
  const horizonBlock =
    prepMode === "horizon" && profile.id !== "one-shot"
      ? `\n${buildHorizonModeDirective(profile)}\n`
      : "";
  const villainMoveBullet = hasVillainMotive(situation)
    ? `\n- Villain Motive Move: give the main villain or threat NPC a "tactic" that only someone with the established "villainMotive" would make; keep "villainMotive" GM-only — do not copy it verbatim into public fields or add a motive section.`
    : "";
  const initialsBlock = prompt.variety
    ? `\n\n${adventureVarietyBlock({ initials: prompt.variety.initials })}\n`
    : "";
  return stageMessage(
    prompt,
    contextPrefix,
    "STAGE 2 OF 3: places, people and scenario graph.",
    situation,
    `Write ${counts.locations} key locations (${profile.keyLocations.min}–${profile.keyLocations.max}) and ${counts.npcs} important NPCs or factions (${profile.npcs.min}–${profile.npcs.max}), anchored to the established situation.${horizonBlock}${structureBlock}${initialsBlock}
- Spatial Graph Rules:
  - At least ONE location must have "isEntry": true and "gatedBy": "" (an unlocked starting threshold).
  - Connect every location into a single reachable network via "connectsTo" (exact keyLocations names) with branching paths or a loop — never a lone dead-end chain.
  - If a location is locked/gated, name the lock in "gatedBy" (and Stage 3 will place the unlocking clue BEFORE it).
- Faction Powderkeg Rules:
  - Every NPC/faction's "operatesAt" MUST match an exact keyLocations name.
  - Give at least ${profile.minDistinctAgendas} distinct agendas. Set "opposes" to another NPC/faction's exact name only where their agenda or goal is in a real conflict with that one; otherwise leave it "". The real conflicts must still connect ${profile.id !== "one-shot" ? "at least 3 actors into one opposition web" : "at least 2 actors"}.
  - The party (the players' characters) is never an npcs entry.
- Asset Custody (if Stage 1 assets is non-empty):
  - Every asset's "place" must match a keyLocations name, and every non-empty "heldBy" must match an npcs name, unless it is "the party".
- Table Craft: give every location an interactive "hazard" and "leverage"; give every NPC an active "tactic", "secret" and "leverage". ${TACTIC_NO_SPOILER_RULE}. ${SECRET_NOT_CLUE_RULE}. ${CLUE_NO_FALSE_SAFETY_RULE}. ${NO_META_TERMS_RULE}.${villainMoveBullet}
- ${NO_TRAVEL_TIMES_RULE}.
- Dilemmas: give a "dilemma" only where a location or NPC forces a real choice tied to the primary objective, at most ${MAX_CAST_DILEMMAS} across all locations and NPCs together. Leave every other "dilemma" as "". Never write the same dilemma on two cards. This is the dilemma's one full statement; later sections only name it.
- ${CHOICE_MEANING_RULE}. ${EVERY_OPTION_WORKS_RULE}. ${EVERY_SIDE_SPEAKS_RULE}. ${KEY_STEP_RULE}. ${GOAL_LEARNED_RULE}.
- Pronouns: give every NPC "pronouns" (for example "she/her", "he/him" or "they/them"; a faction is "they/them"). ${PRONOUN_RULE}.
- Cast Names: ${DISTINCT_CAST_NAMES_RULE}.
- Visual Cues: each location's "visualCues" use 1–2 word lowercase kebab-case cues (no poetic phrases, sentences, or non-visual plot/status words like hidden, secret, forbidden, or cursed) and never name a person or place; keep primary, setting, and time cues to strictly visible physical traits (place type, terrain, architecture, light, weather) while using mood for atmosphere or tone.`,
    `{
  "keyLocations": [
    {
      "name": "",
      "slot": "the slot id from the locked structure",
      "act": 1,
      "isEntry": true,
      "connectsTo": ["Connected location name"],
      "gatedBy": "",
      "description": "1-2 vivid active-scene sentences.",
      "hazard": "Interactive set-piece or environmental hazard.",
      "leverage": "What the party can do here and its concrete in-world consequence (never echo schema labels)",
      "dilemma": "",
      "visualCues": { "primary": ["1–2 short, reusable 1–2 word lowercase kebab-case cues for the kind of place (e.g. tavern, lighthouse, stone-bridge, mountain-pass; no synonym stacking and no one-off poetic phrases)"], "setting": ["strictly visible environment, terrain, or architectural traits when relevant (e.g. interior, exterior, underground, cramped, industrial, cliffside, harbour, forest, ruin; avoid non-visual plot/status words like hidden, secret, forbidden, cursed)"], "mood": ["atmosphere or tone cues when relevant (e.g. ominous, quiet, tense, eerie)"], "time": ["canonical single-token time, lighting, or weather cues when relevant (e.g. night, dusk, candlelit, lanternlit, rain, fog, overcast) — omit empty categories, hyphenate two-word cues, must agree with the description, no names"] }
    }
  ],
  "npcs": [
    {
      "name": "",
      "slot": "the person id (p1, p2, ...) or slot id from the locked structure",
      "operatesAt": "Exact keyLocations name",
      "opposes": "Exact name of another npcs entry",
      "role": "Role + telling visual or behavioural detail",
      "agenda": "What this one wants for themselves; shared with no other npcs entry",
      "goal": "What they want right now, specific and actionable",
      "tactic": "Active in-world move they are making right now (may hint at the underlying truth or coming turn, never state them or echo schema labels)",
      "secret": "",
      "leverage": "What the party can offer, threaten, or exploit, and its concrete in-world consequence",
      "dilemma": "",
      "pronouns": ""
    }
  ]
}`,
  );
}

export function consequencesMessage(
  prompt: AdventurePrompt,
  contextPrefix: string,
  established: Json,
  counts: ConsequenceCounts,
  profile: AdventureScaleProfile,
  prepMode: AdventurePrepMode = "full",
  structureBlock = "",
  /** The reply also retells the midpoint turn as its act plays it (#6414). */
  retellsTurn = false,
): string {
  const horizonNote =
    prepMode === "horizon" && profile.id !== "one-shot"
      ? `\n- Horizon Mode: assign "act" (1..${profile.acts.at(-1) ?? 3}) and "detailState": "detailed" (Act 1) or "horizon" (Acts 2+) with { "hook", "stakes" } on Act 2+ entries.\n`
      : "";
  const locked = structureBlock.trim().length > 0;
  const villainConsequenceBullets = hasVillainMotive(established)
    ? `
- Villain Motive Clue & Climax Option:
  - Reword one planned discovery so the party can learn why the villain acts before the climax — do not add extra discoveries.
  - Optionally give the party another option in climaxSetPieces[0] (a bargain, doubt or split among followers) when it fits the established "villainMotive".
  - Keep "villainMotive" internal GM-only: out of read-aloud text, and never add a separate motive section.`
    : "";
  return stageMessage(
    prompt,
    contextPrefix,
    "STAGE 3 OF 3: playable consequences, escalation and climax crucible.",
    established,
    `Write ${counts.threats} threats, ${counts.discoveries} discoveries, ${counts.escalationBeats} escalationBeats, ${counts.climaxSetPieces} climaxSetPieces, ${counts.complications} complications, ${counts.rewards} rewards, ${counts.outcomes} possible outcomes and ${counts.hooks} hooks, using ONLY what is established above.
${buildActFraming(profile)}${horizonNote}${structureBlock}
- Graph & Lock-Before-Key Rules:
  - Every entry must grow out of the established situation, places, people and assets. Do not introduce a new critical place, person or object now.
  - In "involves", list established names spelled exactly as above (leave out PCs).
  - Each discovery's "foundAt" MUST list exact established location/NPC names where it is found, and "opens" MUST name the established location, person, or decision it unlocks. If a location has "gatedBy", at least one discovery opening it MUST have "foundAt" reachable BEFORE entering that gated location (zero key-behind-lock softlocks!).
  - Each climaxSetPieces[i].location MUST match an exact keyLocations name${locked ? "." : ", with at least 2 distinct routes or clue unlocks converging on it when there are 3+ locations."}${locked ? "" : '\n  - A discovery is a route: the party travels from where it is found to the location its "opens" names. So reach the climax location from two different places, either through two separate "connectsTo" links already established above or by adding discoveries found at two different locations whose "opens" is the climax location\'s exact name. Every established location also needs a way in, by a link or by a discovery that opens it.'}
- If the primary objective carries a clock, threats or complications must use it, by the name the objective gives it. ${CLOCK_NAME_RULE}.
- ${DILEMMA_HOME_RULE}.
- Escalation beats: ${OBSERVABLE_TURN_RULE}. ${SKIPPED_PLACE_RULE}. ${TURN_ROUTE_RULE}. Refer to each NPC by their established "pronouns". ${MIDPOINT_NOT_GOAL_RULE}. ${TURN_PLACE_RULE}. ${COMES_TO_FINALE_RULE}.
- ${NO_TRAVEL_TIMES_RULE}.
- Complications add decisions, costs or shifted relationships, not just difficulty.
- Outcomes are distinct world end-states after the adventure, not tactics or mid-scene events. ${CHOICE_MEANING_RULE}. ${EVERY_OPTION_WORKS_RULE}. ${KEY_STEP_RULE}.${villainConsequenceBullets}
- Content Rules:
${STAGE3_CONTENT_RULES.map((rule) => `  - ${rule}.`).join("\n")}
  - ${NO_META_TERMS_RULE}.
  - ${GOAL_LEARNED_RULE}.
  - Write each discovery as observable evidence or a clue — never copy an established NPC's "secret" word for word into a discovery.
  - Set "foreshadowsMidpoint": true on the discoveries that lead to the established midpointTurn, and false on the rest. When discoveries are found in more than one place, at least two of them, found at different places, must foreshadow it. ${MIDPOINT_REASON_RULE}; one of these discoveries states that gain. ${CLUE_NO_FALSE_SAFETY_RULE}.`,
    `{
  "threats": [{ "title": "", "text": "1-2 sentences: who or what opposes the party, with ${THREAT_DETAIL_RULE}", "escalates": "How this worsens if unchecked", "involves": [""] }],
  "discoveries": [{ "title": "", "conclusion": "the conclusion id from the locked structure", "text": "1-2 sentences: an actionable revelation", "foundAt": ["Exact established location or NPC name"], "opens": "Exact established location or decision it unlocks", "foreshadowsMidpoint": false, "involves": [""] }],
  "escalationBeats": [{ "phase": "Act / Beat label", "trigger": "What triggers this shift", "consequence": "How the situation escalates", "involves": [""] }],
${retellsTurn ? '  "midpointTurn": "The established turn as its act plays it, naming that place",\n' : ""}  "climaxSetPieces": [{ "title": "", "location": "Exact keyLocations name", "situation": "What erupts at the crucible", "dynamicElements": "Interactive terrain, shifting hazards, or timers", "stakes": "What is permanently decided", "involves": [""] }],
  "complications": [{ "title": "", "text": "1-2 sentences", "involves": [""] }],
  "rewards": [{ "title": "", "text": "1 sentence, proportionate to the stakes", "involves": [""] }],
  "outcomes": [{ "title": "", "text": "2-3 sentences: a different world end-state", "involves": [""] }],
  "hooks": [{ "title": "", "text": "1-2 sentences: why a particular party would engage, consistent with the cold open", "involves": [""] }]
}`,
  );
}
