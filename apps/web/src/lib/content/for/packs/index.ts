// A new pack is not done until it has had a fan-language review:
// docs/seo/for-pack-fan-language-review.md
import type { LandingPageConfig } from "../schema";
import { vampireTheMasquerade } from "./vampire-the-masquerade";
import { fantasyWorldbuilding } from "./fantasy-worldbuilding";
import { dungeonsAndDragons } from "./dungeons-and-dragons";
import { talesOfTheValiant } from "./tales-of-the-valiant";
import { pathfinder2e } from "./pathfinder-2e";
import { callOfCthulhu } from "./call-of-cthulhu";
import { gothicHorror } from "./gothic-horror";
import { cyberpunkRed } from "./cyberpunk-red";
import { dystopianSciFi } from "./dystopian-sci-fi";
import { spaceOpera } from "./space-opera";
import { traveller } from "./traveller";
import { cosmicHorror } from "./cosmic-horror";
import { conspiracy } from "./conspiracy";
import { deltaGreen } from "./delta-green";
import { mothership } from "./mothership";
import { scumAndVillainy } from "./scum-and-villainy";
import { spaceWestern } from "./space-western";
import { soloWorldbuilding } from "./solo-worldbuilding";
import { westMarches } from "./west-marches";
import { sandboxCampaigns } from "./sandbox-campaigns";
import { mechaRpgs } from "./mecha-rpgs";
import { starshipCampaigns } from "./starship-campaigns";
import { piratesHighSeas } from "./pirates-high-seas";
import { postApocalypticRpgs } from "./post-apocalyptic-rpgs";
import { steampunkRpgs } from "./steampunk-rpgs";
import { weirdWestRpgs } from "./weird-west-rpgs";
import { economyTrade } from "./economy-trade";
import { crimeSandboxCampaigns } from "./crime-sandbox-campaigns";

export const packs: Record<string, LandingPageConfig> = {
  "vampire-the-masquerade": vampireTheMasquerade,
  "fantasy-worldbuilding": fantasyWorldbuilding,
  "dungeons-and-dragons": dungeonsAndDragons,
  "tales-of-the-valiant": talesOfTheValiant,
  "pathfinder-2e": pathfinder2e,
  "call-of-cthulhu": callOfCthulhu,
  "gothic-horror": gothicHorror,
  "cosmic-horror": cosmicHorror,
  "delta-green": deltaGreen,
  mothership,
  "cyberpunk-red": cyberpunkRed,
  "dystopian-sci-fi": dystopianSciFi,
  "space-opera": spaceOpera,
  "scum-and-villainy": scumAndVillainy,
  "space-western": spaceWestern,
  "solo-worldbuilding": soloWorldbuilding,
  "west-marches": westMarches,
  "sandbox-campaigns": sandboxCampaigns,
  "mecha-rpgs": mechaRpgs,
  "starship-campaigns": starshipCampaigns,
  "pirates-high-seas": piratesHighSeas,
  "post-apocalyptic-rpgs": postApocalypticRpgs,
  "steampunk-rpgs": steampunkRpgs,
  "weird-west-rpgs": weirdWestRpgs,
  traveller,
  conspiracy,
  "economy-trade": economyTrade,
  "crime-sandbox-campaigns": crimeSandboxCampaigns,
};
