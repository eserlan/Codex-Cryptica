import type { NewsLexicon } from "./news-sheet-lexicon";
import { indefiniteArticle, pickRandomItems, type Rng } from "./random-utils";

/**
 * Structured incidents for the non-AI news sheet (#6711). Each incident is
 * rolled once per issue and supplies every section that mentions it, so the
 * story, notice, classified, rumour and GM notes agree on names and numbers.
 */
export interface NewsIncident {
  headlines: {
    plain: string;
    /** Leads on the human or material cost. */
    loud: string;
    /** The same event as the authority would put it. */
    official: string;
  };
  /** Player-safe: the newsworthy fact. */
  lead: string;
  /** Player-safe: attributed evidence or a tangible consequence. */
  detail: string;
  /** Player-safe: the official account and what happens next. */
  officialLine: string;
  /** Player-safe: a witness's words, without closing punctuation. */
  quote: string;
  /** Player-safe: what nobody will answer. */
  unknown: string;
  followUp: { headline: string; body: string };
  notice: string;
  classified: string;
  rumour: string;
  /** GM only from here down. */
  witness: { name: string; role: string };
  truth: string;
  followUpTruth: string;
  hooks: [string, string];
  /** Extra hooks for a dense issue that is short of other stories. */
  spareHooks?: string[];
  seed: string;
}

interface IncidentContext {
  lex: NewsLexicon;
  /** Next unused person in this issue. */
  person: () => string;
  /** Whole number from min to max inclusive. */
  count: (min: number, max: number) => number;
}

const SMALL_WORDS = new Set(
  "a an and as at by for from in of on or the to with".split(" "),
);

const NUMBER_WORDS = "zero one two three four five six seven eight nine".split(
  " ",
);

/** News style: single digits are spelled out in running text. */
function inWords(value: number): string {
  return NUMBER_WORDS[value] ?? String(value);
}

export function headlineCase(text: string): string {
  return text
    .split(" ")
    .map((word, i) =>
      i > 0 && SMALL_WORDS.has(word)
        ? word
        : word.replace(/(^|-)(\p{Ll})/gu, (match) => match.toUpperCase()),
    )
    .join(" ");
}

function closure({ lex, person, count }: IncidentContext): NewsIncident {
  const stranded = count(14, 38);
  const petitioners = count(11, 19);
  const witness = person();
  const inspector = person();
  const contact = person();
  return {
    headlines: {
      plain: `${lex.crossing} Closure Strands ${stranded} ${lex.vehicles}`,
      loud: `${stranded} ${lex.vehicles} stranded as cracks shut ${lex.crossing}`,
      official: `${lex.authority} closes ${lex.crossing} for public safety`,
    },
    lead: `The ${lex.crossing} was closed yesterday morning after the ${lex.inspectors} found cracks in its main support, leaving ${stranded} ${lex.vehicles} waiting to cross.`,
    detail: `Traffic is being sent by ${lex.detour}, a route ${lex.trader}s say adds hours to every journey.`,
    officialLine: `The ${lex.authority} said the closure was a precaution and promised a full inspection within the week.`,
    quote: "We were told it was sound only a month ago",
    unknown: `It would not say who approved the last repairs.`,
    followUp: {
      headline: `${lex.trader}s ask who will pay for ${lex.crossing} delay`,
      body: `A petition signed by ${petitioners} ${lex.trader}s was delivered to the ${lex.authority} yesterday, asking it to cover goods lost to the ${lex.crossing} closure. The ${lex.authority} confirmed it had received the petition and said it would reply in writing.`,
    },
    notice: `The ${lex.crossing} is closed until further notice. Travel by ${lex.detour}. By order of the ${lex.authority}.`,
    classified: `WANTED: Guide who knows ${lex.detour} in the dark. One trip, sealed load, paid on arrival. Ask for ${contact} at ${lex.venue}.`,
    rumour: `The cracks in the ${lex.crossing} were reported weeks ago, and whoever reported them was moved to other work`,
    witness: { name: witness, role: lex.trader },
    truth: `The support was cut on purpose the night before. Inspector ${inspector} found tool marks and was told to write "cracks". The rumour has the timing wrong: ${inspector} reported it that same morning, and was reassigned by noon.`,
    followUpTruth: `One petitioner, ${contact}, does not want compensation. The closure was meant to trap ${contact}'s load, and the petition is a way to learn who ordered it.`,
    hooks: [
      `${inspector} will show the party the tool marks on the ${lex.crossing} if they can get past the cordon before the "full inspection" replaces the damaged support.`,
      `${contact}'s classified is genuine. The sealed load is what the closure was meant to stop, and the people who cut the support are watching ${lex.detour}.`,
    ],
    seed: `**${inspector}** (Character): the inspector who found the tool marks and was moved to other work.`,
  };
}

function fire({ lex, person, count }: IncidentContext): NewsIncident {
  const crates = count(30, 90);
  const witness = person();
  const keeper = person();
  const buyer = person();
  return {
    headlines: {
      plain: `Fire at ${lex.store} destroys ${crates} crates of ${lex.goods}`,
      loud: `${crates} crates of ${lex.goods} lost in overnight blaze`,
      official: `${lex.watch} contains ${lex.store} fire; no deaths reported`,
    },
    lead: `A fire at the ${lex.store} destroyed ${crates} crates of ${lex.goods} early yesterday, according to the storekeeper's count.`,
    detail: `Nobody was reported hurt, but two neighbouring buildings remain empty while their walls are checked.`,
    officialLine: `The ${lex.watch} said carelessness was the likely cause and expects to finish its report in three days.`,
    quote: "I saw the doors standing open before I saw any smoke",
    unknown: `It did not explain why the building was unlocked at that hour.`,
    followUp: {
      headline: `${lex.store} keeper suspended after blaze`,
      body: `${keeper}, who has run the ${lex.store} for eleven years, was suspended yesterday pending the fire report. ${keeper} denies any carelessness and says the building was locked at closing time.`,
    },
    notice: `Persons holding goods at the ${lex.store} must present their receipts to the ${lex.watch} within three days.`,
    classified: `WANTED TO BUY: ${lex.goods}, any quantity, smoke damage no objection. Discretion assured. Write to ${buyer}, care of this paper.`,
    rumour: `There were far fewer crates in the ${lex.store} than the storekeeper counted, and half were empty before the fire`,
    witness: { name: witness, role: "neighbour" },
    truth: `The ${lex.goods} was moved out over the previous two nights and the fire was set to hide the theft. The rumour is right about the missing crates but wrong to suspect the storekeeper, ${keeper}, whose keys were copied.`,
    followUpTruth: `${keeper} is telling the truth and can name the only other person who handled the keys: ${buyer}.`,
    hooks: [
      `${keeper}, the storekeeper, will pay the party to prove the crates were gone before the fire, and has three days before the ${lex.watch} closes its report.`,
      `Anyone answering ${buyer}'s classified is offered stolen ${lex.goods} to sell on, which leads straight to where the crates are hidden.`,
    ],
    seed: `**${buyer}** (Character): the "buyer" in the classifieds, who copied the storekeeper's keys.`,
  };
}

function disappearance({ lex, person, count }: IncidentContext): NewsIncident {
  const days = count(3, 6);
  const missing = person();
  const relative = person();
  const witness = person();
  return {
    headlines: {
      plain: `${lex.worker} missing for ${days} days`,
      loud: `${days} days gone: search widens for missing ${lex.worker}`,
      official: `${lex.watch} leads search for missing ${lex.worker}`,
    },
    lead: `${missing}, ${indefiniteArticle(lex.worker)} ${lex.worker} at the ${lex.post}, has not been seen for ${inWords(days)} days, the ${lex.watch} confirmed yesterday.`,
    detail: `Colleagues said ${missing} left work at the usual hour, and a coat and a full purse were found still at the desk.`,
    officialLine: `The ${lex.watch} said it has no evidence of a crime and will search along ${lex.detour} tomorrow.`,
    quote: `There was a light on in the ${lex.post} long after closing that night`,
    unknown: `The ${lex.post} declined to say what ${missing} had been working on.`,
    followUp: {
      headline: `${lex.post} closes its records to the public`,
      body: `The ${lex.post} stopped public access to its records yesterday, citing a backlog left by ${missing}'s absence. Staff said the records would reopen when a replacement is appointed, but gave no date.`,
    },
    notice: `Volunteers for the search along ${lex.detour} should report to the ${lex.watch} early tomorrow. Bring a light.`,
    classified: `REWARD for news of ${missing}, last seen leaving the ${lex.post}. No questions asked. Bring word to ${relative} at ${lex.venue}.`,
    rumour: `${missing} was seen alive two nights ago near ${lex.detour}, walking quickly and carrying a ledger`,
    witness: { name: witness, role: "night porter" },
    truth: `${missing} found two sets of books at the ${lex.post}, took the real one and went into hiding. The rumour is right about the ledger, but the person seen was ${relative}, moving it somewhere safer.`,
    followUpTruth: `There is no backlog. The records are closed so that the false set can be made to match before anyone compares them.`,
    hooks: [
      `${relative} already knows where ${missing} is. The reward is a test to find someone trustworthy enough to carry the ledger out.`,
      `Someone at the ${lex.post} will pay the party to join the search along ${lex.detour} and bring back the ledger, not the ${lex.worker}.`,
    ],
    seed: `**${missing}** (Character): the missing ${lex.worker}, in hiding with the real ledger.`,
  };
}

function shortage({ lex, person, count }: IncidentContext): NewsIncident {
  const daysLeft = count(4, 9);
  const witness = person();
  const hoarder = person();
  const clerk = person();
  return {
    headlines: {
      plain: `Price of ${lex.staple} doubles as stocks fall`,
      loud: `${daysLeft} days of ${lex.staple} left as prices double`,
      official: `${lex.authority} moves to protect supply of ${lex.staple}`,
    },
    lead: `The price of ${lex.staple} doubled this week, and the ${lex.authority} estimates that public stocks will last ${inWords(daysLeft)} days.`,
    detail: `Three stalls closed early yesterday after running out, and queues formed at the others before opening.`,
    officialLine: `The ${lex.authority} blamed late deliveries and limited sales to one measure per household from today.`,
    quote:
      "I have had the same supplier for years, and now my letters come back unopened",
    unknown: `It has not said which deliveries are late, or where they were last seen.`,
    followUp: {
      headline: `Two fined for reselling ${lex.staple}`,
      body: `Two people were fined yesterday for reselling ${lex.staple} at four times the usual price. Both told the ${lex.watch} they had bought it lawfully from a private seller whose name they did not know.`,
    },
    notice: `Sales of ${lex.staple} are limited to one measure per household. Bring proof of address. By order of the ${lex.authority}.`,
    classified: `FOR SALE: ${lex.staple}, good quality, by private arrangement. Cash only. Leave a note for ${hoarder} at ${lex.venue}.`,
    rumour: `The late deliveries of ${lex.staple} arrived on time and were unloaded at night on the far side of the ${lex.crossing}`,
    witness: { name: witness, role: "stallholder" },
    truth: `${hoarder} bought the incoming deliveries and is holding them until prices rise again. The rumour is right that they arrived, but they were unloaded in daylight with papers signed by ${clerk} of the ${lex.authority}.`,
    followUpTruth: `The two people fined bought from ${hoarder}, and are more frightened of ${hoarder} than of the fine.`,
    hooks: [
      `${witness} and the other stallholders will pay the party to find the missing ${lex.staple} before public stocks run out in ${inWords(daysLeft)} days.`,
      `A note left for ${hoarder} at ${lex.venue} gets a reply naming a meeting place within sight of the hidden stock.`,
    ],
    seed: `**${hoarder}** (Character): the private seller cornering the supply of ${lex.staple}.`,
  };
}

function arrest({ lex, person, count }: IncidentContext): NewsIncident {
  const permits = count(12, 40);
  const accused = person();
  const witness = person();
  const patron = person();
  return {
    headlines: {
      plain: `${lex.trader} held over ${permits} forged permits`,
      loud: `Early raid: ${lex.trader} accused of forging ${permits} permits`,
      official: `${lex.watch} breaks up permit forgery with early arrest`,
    },
    lead: `The ${lex.watch} arrested ${accused}, a local ${lex.trader}, early yesterday on suspicion of selling ${permits} forged travel permits.`,
    detail: `${accused} denies the charge. A hearing is set for the end of the week, and anyone holding a recent permit has been told to have it checked.`,
    officialLine: `The ${lex.watch} said the permits were found at the ${lex.trader}'s premises and that it is not seeking anyone else.`,
    quote:
      "They went straight to the one cupboard, as if they had been told which",
    unknown: `It would not say who had tipped it off.`,
    followUp: {
      headline: `Travellers turned back in permit checks`,
      body: `At least ${Math.ceil(permits / 3)} people were turned back yesterday when their permits failed new checks. Several said they had bought them over the counter from the ${lex.authority}, which said it was reviewing its records.`,
    },
    notice: `All travel permits issued this season must be presented to the ${lex.watch} for checking before the end of the week.`,
    classified: `SEEKING: Anyone who bought a travel permit over the counter this season and kept the receipt. Expenses paid. Write to ${patron}, care of this paper.`,
    rumour: `${accused} was offered release in exchange for a name, and refused to give one`,
    witness: { name: witness, role: "lodger" },
    truth: `The permits are genuine papers sold off the books by someone inside the ${lex.authority}, then planted on ${accused}. The rumour is backwards: ${accused} offered a name, and nobody would write it down.`,
    followUpTruth: `The travellers did buy their permits from the ${lex.authority}. Their receipts would prove it.`,
    hooks: [
      `${patron} is preparing ${accused}'s defence and will pay the party to collect receipts before the hearing. Someone else is buying the same receipts to burn them.`,
      `${accused} will give the party the name the ${lex.watch} refused to record, if they can arrange a private conversation in the cells.`,
    ],
    seed: `**${accused}** (Character): the ${lex.trader} framed for selling permits.`,
  };
}

function theft({ lex, person, count }: IncidentContext): NewsIncident {
  const reward = `${inWords(count(2, 6))} months' wages`;
  const witness = person();
  const thief = person();
  const official = person();
  return {
    headlines: {
      plain: `Locked case stolen from ${lex.authority} records room`,
      loud: `Thief walks out of ${lex.authority} with locked case`,
      official: `${lex.authority} offers reward for return of stolen case`,
    },
    lead: `A locked case was stolen from the records room of the ${lex.authority} overnight, two doors away from a staffed guard post.`,
    detail: `Nothing else was taken, according to an inventory completed yesterday, and the lock on the room was not broken.`,
    officialLine: `The ${lex.authority} described the contents as routine papers and offered a reward of ${reward} for the case, unopened.`,
    quote:
      "I held the door for someone carrying a case, and they thanked me by name",
    unknown: `It would not say why routine papers were worth so much.`,
    followUp: {
      headline: `Records room guard replaced after theft`,
      body: `The ${lex.authority} replaced every guard on its records room yesterday. ${official}, who oversees the room, said the change had been planned for some time and was not a punishment.`,
    },
    notice: `REWARD of ${reward} for a brown locked case, returned unopened to the ${lex.authority}. Do not attempt the lock.`,
    classified: `FOUND: One brown case, locked, heavier than it looks. Owner may describe the contents to ${thief} at ${lex.venue}.`,
    rumour: `The stolen case has been opened already, and whoever opened it left the district the same night`,
    witness: { name: witness, role: "cleaner" },
    truth: `The case holds signed payments that would ruin ${official}. ${thief} took it with a borrowed key. The rumour is false and ${official} started it, hoping ${thief} would check the lock and be seen doing it.`,
    followUpTruth: `The old guards were replaced because one of them recognised ${thief} and said so to ${official}.`,
    hooks: [
      `${thief}'s classified is a price list in disguise. The first caller to describe the contents correctly may buy the case, and ${official}'s people are also on their way to ${lex.venue}.`,
      `${official} privately offers the party double the printed reward for the case, and becomes anxious if asked what is in it.`,
    ],
    seed: `**${official}** (Character): the overseer whose signed payments are in the stolen case.`,
  };
}

interface IncidentTemplate {
  build: (context: IncidentContext) => NewsIncident;
  /** A supplied headline event on this subject rules the template out. */
  subject: RegExp;
}

const INCIDENT_TEMPLATES: IncidentTemplate[] = [
  {
    build: closure,
    subject: /bridge|quay|road|route|clos(?:ed|ure)|collaps|crack/i,
  },
  { build: fire, subject: /fire|blaze|burn|arson|explo/i },
  {
    build: disappearance,
    subject: /missing|disappear|vanish|abduct|kidnap|never came back/i,
  },
  {
    build: shortage,
    subject: /shortage|famine|price|ration|hoard|run(?:ning)? out/i,
  },
  { build: arrest, subject: /arrest|forge|permit|trial|prison|jail/i },
  { build: theft, subject: /theft|thief|stole|robb|heist|burgl/i },
];

const HEADLINE_MAX_WORDS = 14;

/** End of a clause, but not the full stop in "Dr. Moreau" or "J. Marsh". */
const CLAUSE_END =
  /(?<!\b(?:\p{Lu}|Mrs?|Ms|Dr|St|Sr|Jr|Lt|Sgt|Capt|Col|Gen|Prof|Rev))\.(?=\s|$)|[;!?](?=\s|$)|,(?=\s)/u;

/** First clause of the supplied event, short enough to set as a headline. */
function eventHeadline(event: string): string {
  const clause = event.split(CLAUSE_END)[0];
  // "Yesterday, the mayor died": a short opener is not the news.
  const news = clause.split(" ").length < 3 ? event : clause;
  const words = news
    .replace(/^(?:an?|the)\s+/i, "")
    .replace(/[.;,!?\s]+$/, "")
    .split(" ");
  const kept = words.slice(0, HEADLINE_MAX_WORDS);
  while (
    kept.length < words.length &&
    kept.length > 1 &&
    SMALL_WORDS.has(kept[kept.length - 1].toLowerCase())
  ) {
    kept.pop();
  }
  return kept.join(" ") || event;
}

/**
 * An incident around an event the user supplied. The event is reported exactly
 * as given; everything added concerns the response to it, because the template
 * cannot know what the event was.
 */
function suppliedIncident(
  event: string,
  { lex, person }: IncidentContext,
): NewsIncident {
  const headline = eventHeadline(event);
  const witness = person();
  const clerk = person();
  return {
    headlines: {
      plain: headline,
      loud: headline,
      official: `${lex.authority} opens inquiry: ${headline}`,
    },
    lead: `One event has dominated the week: ${event.replace(/[.;,\s]+$/, "").replace(/^(?:An?|The)\b/, (article) => article.toLowerCase())}${/[!?]$/.test(event) ? "" : "."}`,
    detail: `The ${lex.watch} began taking statements yesterday and has asked anyone who saw what happened to come forward.`,
    officialLine: `The ${lex.authority} said it has opened an inquiry and will publish its findings within the week.`,
    quote:
      "I gave them my account, and they asked me twice who else I had told",
    unknown: `It would not say when it first learned of the matter.`,
    followUp: {
      headline: `Public meeting called at ${lex.venue}`,
      body: `Residents will meet at ${lex.venue} tomorrow evening to compare accounts of the week's events. The ${lex.authority} has been invited to send a speaker and had not replied by the time of printing.`,
    },
    notice: `Anyone with first-hand knowledge of this week's events is to report to the ${lex.watch}. Statements will be taken daily.`,
    classified: `SEEKING: First-hand accounts of this week's events, from anyone who would rather not visit the ${lex.watch}. Ask for ${clerk} at ${lex.venue}.`,
    rumour: `The ${lex.authority} knew about it several days before anyone else did`,
    witness: { name: witness, role: "local resident" },
    truth: `The event happened as reported, but the ${lex.authority} had a written warning beforehand. ${clerk}, a junior clerk, filed it and was told to lose it. The rumour is out by days: the warning arrived only the night before.`,
    followUpTruth: `The invitation did get a reply. An observer from the ${lex.authority} will be in the room, noting who speaks.`,
    hooks: [
      `${clerk} placed the classified, still has the written warning, and needs help getting it to the public meeting at ${lex.venue}.`,
      `${witness} was asked twice who else had heard the account. Two of the people named have since stopped answering their doors, and ${witness} wants protection.`,
    ],
    spareHooks: [
      `Someone will pay the party to read the statements the ${lex.watch} is collecting and find out which accounts have been left out of the file.`,
      `The observer from the ${lex.authority} leaves the public meeting with a list of who spoke. The party can follow and learn who receives it.`,
    ],
    seed: `**${clerk}** (Character): the junior clerk who kept the written warning.`,
  };
}

/** The lead incident followed by two unrelated ones for shorter stories. */
export function rollIssueIncidents(
  lex: NewsLexicon,
  people: readonly string[],
  headlineEvent: string | undefined,
  rng: Rng,
): NewsIncident[] {
  let used = 0;
  const context: IncidentContext = {
    lex,
    person: () => people[used++ % people.length],
    count: (min, max) => min + Math.floor(rng() * (max - min + 1)),
  };
  const event = headlineEvent?.replace(/\s+/g, " ").trim();
  const templates = INCIDENT_TEMPLATES.filter(
    ({ subject }) => !event || !subject.test(event),
  );
  const incidents = pickRandomItems(templates, event ? 2 : 3, rng).map(
    ({ build }) => build(context),
  );
  return event ? [suppliedIncident(event, context), ...incidents] : incidents;
}
