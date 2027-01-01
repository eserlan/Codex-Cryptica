/** Subjects that the stock news stories cover. */
export type StockTopic =
  | "closure"
  | "fire"
  | "disappearance"
  | "shortage"
  | "arrest"
  | "theft";

/** Subjects that no stock story covers, so any of them can run alongside. */
type OtherTopic = "death" | "disease" | "conflict" | "politics";

type NewsTopic = StockTopic | OtherTopic;

/**
 * Whole words where a fragment would mislead: a match also marks the event as
 * understood, so "celebration" must not pass for rationing.
 */
const TOPIC_WORDS: Record<NewsTopic, RegExp> = {
  closure:
    /\b(?:(?:draw|foot)?bridges?|quays?|(?:rail)?roads?|routes?|clos(?:ed|es|ing|ures?)|collaps\w*|crack(?:s|ed|ing)?|flood\w*|landslides?|washed (?:away|out)|blockad\w*)\b/i,
  fire: /\b(?:(?:wild|bon)?fires?|(?:a)?blaz(?:es?|ing)|burn(?:s|ed|t|ing)?|arson\w*|explo(?:d\w*|si\w*)|bomb(?:s|ed|ings?)?|infernos?|flames?)\b/i,
  disappearance:
    /\b(?:missing|disappear\w*|vanish\w*|abduct\w*|kidnap\w*|never (?:came back|returned))\b/i,
  shortage:
    /\b(?:shortages?|famines?|prices?|ration(?:s|ed|ing)?|hoard\w*|r[au]n(?:ning)? out|scarc\w*|starv\w*)\b/i,
  arrest:
    /\b(?:arrest\w*|forg(?:ed|ers?|ery|eries|ing)|counterfeit\w*|permits?|trials?|(?:im)?prison\w*|jail\w*|raid(?:s|ed|ing)?)\b/i,
  theft:
    /\b(?:thefts?|thief|thiev\w*|st(?:eal(?:s|ing)?|ole|olen)|robb(?:ed|ers?|ery|eries|ing)|heists?|burgl\w*|shoplift\w*|pick-?pocket\w*|loot\w*|pilfer\w*|plunder\w*|ransack\w*|larceny|mugg(?:ed|ers?|ings?)|embezzl\w*)\b/i,
  death:
    /\b(?:murder\w*|assassinat\w*|killed|killings?|slain|d(?:ied|ead|eaths?))\b/i,
  disease: /\b(?:plagues?|epidemics?|outbreaks?|disease\w*|sickness)\b/i,
  conflict:
    /\b(?:wars?|battles?|invasions?|invad\w*|sieges?|besieged|attack(?:s|ed|ing)?|riot\w*|rebel\w*|uprisings?)\b/i,
  politics:
    /\b(?:elect(?:ed|ions?)|coronations?|crowned|treaty|treaties|abdicat\w*)\b/i,
};

/** The subjects of an event in the user's own words. Empty when unclear. */
export function topicsOf(event: string): ReadonlySet<NewsTopic> {
  const topics = Object.keys(TOPIC_WORDS) as NewsTopic[];
  return new Set(topics.filter((topic) => TOPIC_WORDS[topic].test(event)));
}
