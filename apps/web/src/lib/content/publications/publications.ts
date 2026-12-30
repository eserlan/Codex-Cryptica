/**
 * Everything published under the Codex Cryptica name outside this site.
 * To list a new release or article, add an entry here, newest first.
 */

export interface Supplement {
  id: string;
  title: string;
  series?: string;
  description: string;
  /** Short facts shown as a line under the title. */
  details: string[];
  price: string;
  /** How AI was used, matching the storefront's own disclosure. */
  aiDisclosure?: string;
  storeName: string;
  url: string;
}

export interface Article {
  id: string;
  title: string;
  series?: string;
  description: string;
  siteName: string;
  /** ISO date, YYYY-MM-DD. */
  publishedOn: string;
  url: string;
}

export const SUPPLEMENTS: Supplement[] = [
  {
    id: "the-crooked-copper",
    title: "The Crooked Copper",
    series: "Twelve Troubled Taverns",
    description:
      "A busy coaching inn to drop into an existing fantasy campaign, with four keyed maps, staff and regulars with motives of their own, 10 rumours, 12 evening situations, and an optional non-combat encounter.",
    details: ["System-neutral", "16 pages", "PDF"],
    price: "Name your own price",
    aiDisclosure:
      "Text developed with AI assistance and editorial review; illustrations made with generative AI.",
    storeName: "itch.io",
    url: "https://codexcryptica.itch.io/the-crooked-copper",
  },
];

export const ARTICLES: Article[] = [
  {
    id: "where-does-the-gold-come-from",
    title:
      "Where Does the Gold Come From? Building Fantasy Settlements That Make Sense",
    series: "The Living Economy, Part 2",
    description:
      "Follows Kettlebeck's iron from the mine to the market to show what a settlement produces, what it keeps, and what it has to buy back.",
    siteName: "Wally DM",
    publishedOn: "2026-11-10",
    url: "https://wallydm.com/where-does-the-gold-come-from-building-fantasy-settlements-that-make-sense/",
  },
  {
    id: "why-your-fantasy-world-needs-an-economy",
    title: "Why Your Fantasy World Needs an Economy (But Not a Spreadsheet)",
    series: "The Living Economy, Part 1",
    description:
      "Six questions that give a town a believable economy, and turn its shortages and trade routes into adventures.",
    siteName: "Wally DM",
    publishedOn: "2026-10-15",
    url: "https://wallydm.com/why-your-fantasy-world-needs-an-economy-but-not-a-spreadsheet/",
  },
];
