import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { ValidSlug } from "./generator-slugs";

export const factionDrafts = {
  "faction-roster": {
    type: "note",
    title: "The Lantern Wardens' Notable Members",
    summary:
      "Four members of the river-crossing council, divided over who should pay to cross before the spring flood.",
    content:
      "### Mara Fen: Ferrymaster\n- **Duty**: Assigns boats and pilots to the Lantern Wardens' crossings.\n- **Motive**: Keep the ferries operating through the flood without emptying the reserve fund.\n- **Stance**: Loyalist\n- **Trait**: Counts available boats on her fingers before answering.\n- **Wants right now**: Approval to double the toll until the damaged north landing is repaired.\n- **Leverage**: She controls the boats and can suspend a crossing on safety grounds.\n- **Connection**: Needs the support of the clerk who can certify the repair costs (Lin Voss)\n\n### Oren Pike: River scout\n- **Duty**: Marks safe channels and warns the villages when the water rises.\n- **Motive**: Let displaced families cross without paying the emergency toll.\n- **Stance**: Reformer\n- **Trait**: Draws routes in spilled water on the table.\n- **Wants right now**: A commitment to open the south crossing before the evening storm.\n- **Leverage**: He knows a shallow route that could bypass the official ferries.\n- **Connection**: Promised to help the apprentice's stranded family (Tess Reed)\n\n### Lin Voss: Toll clerk\n- **Duty**: Keeps the toll ledger and advises the council on available reserves.\n- **Motive**: Protect the Wardens' accounts from scrutiny after approving an unauthorised loan.\n- **Stance**: Opportunist\n- **Trait**: Turns the ledger towards himself whenever someone asks for a figure.\n- **Wants right now**: Time to recover the loan before the ferrymaster requests the accounts.\n- **Leverage**: Can certify or dispute a claim on the reserve fund.\n- **Connection**: Owes the ferrymaster an audit before the next vote (Mara Fen)\n\n### Tess Reed: Apprentice pilot\n- **Duty**: Carries messages between crossings and crews the relief ferry.\n- **Motive**: Get her family to higher ground before the river cuts off their hamlet.\n- **Stance**: Trapped\n- **Trait**: Checks the river level through the window whenever the discussion stalls.\n- **Wants right now**: A boat and permission to cross before dusk.\n- **Leverage**: Saw the clerk deliver the reserve money to a merchant after hours.\n- **Connection**: Trusts the scout who knows a way to her family (Oren Pike)",
    lore: "### At a Glance\n- **Structure**: Council\n- **Emphasis**: Internal dissent\n- **Immediate Hook**: The council must decide whether to fund repairs or waive the emergency toll before the storm reaches the valley.\n\n### How This Roster Divides\nMara needs Lin's figures to justify the toll, but Oren can offer a risky alternative. Tess can reveal the missing reserve money to force a vote, at the cost of exposing Lin and risking her place with the Wardens.",
    labels: [
      "rpg-faction",
      "faction-roster",
      "faction-roster-generator",
      "imported-draft",
    ],
    status: "active",
  },
  "dark-fantasy-faction": {
    type: "faction",
    title: "The Order of the Last Bell",
    summary:
      "A fallen order guards the only bridge into a plague-stricken village.",
    content:
      "### What they control\nThe Order of the Last Bell operates the only guarded bridge into a plague-stricken village. Its healers test travellers and issue quarantine tokens.\n\n### What they want\nKeep the bridge open for grain and medicine through the winter without letting the fever reach the valley.\n\n### Why they are dangerous\nTheir supposedly protective quarantine house holds healthy relatives of suspected carriers until the families pay for their release. Some never return.\n\n### How to use them at the table\nThe party needs medicine across the bridge. The Order offers a token, but the price is escorting a prisoner into quarantine. The party can negotiate, expose the detention or find another crossing.",
    lore: "### At a Glance\n- **Base**: The bridge chapel and its locked quarantine house.\n- **Resource**: Trusted healers and the only winter crossing.\n- **Symbol**: A bell with a crack down its rim.\n- **Secret**: The Order's captain detains healthy relatives to fund supplies.\n- **Immediate Hook**: A healer asks the party to deliver medicine without handing over a prisoner.\n\n### Notable NPCs\n- **Captain Branwen**: Believes the extortion is the lesser evil and refuses to close the bridge.\n- **Healer Caelmar**: Has identified healthy prisoners and will testify if the party finds a safe way to keep medicine arriving.\n\n### Internal Conflict\nThe Order's oath forbids holding the innocent, but its captain has made the prisoners' ransom the main source of money.\n\n### Rival Faction\n- **The Amber Ferrymen**: Offer unregulated crossings at night and would profit if the Order loses its authority.",
    labels: [
      "rpg-faction",
      "dark-fantasy-faction",
      "grimdark",
      "imported-draft",
    ],
    status: "active",
  },
  "urban-fantasy-faction": {
    type: "faction",
    title: "The Open Door Committee",
    summary:
      "The Open Door Committee is a fae market operating through paranormal investigation and holding influence across the transit network.",
    content:
      "### Genre labels\nUrban fantasy · modern fantasy · supernatural faction · hidden-world politics\n\n### What they control\nThe Open Door Committee is a fae market disguised as a clinic's overnight advice desk, with a locked incident archive below the transit interchange. Across the transit network, they control a private archive of incident reports that never made it into the public record. Their public-facing work makes them legible to city employees and residents while their supernatural role stays out of ordinary records.\n\n### What they want\nWin formal recognition for supernatural residents without exposing the people who depend on anonymity.\n\n### Why they are dangerous\nThe committee can reroute night buses and provide emergency shelter to supernatural residents. A junior investigator has found proof that the committee altered safety reports to protect an ally, making the clinic's outages harder to investigate.\n\n### How to use them at the table\nStart with patients asking why the clinic loses power at the same hour every night. Sasha can compare the safety reports with Ari's maintenance log. Northside Mutual offers access to a second route through the transit network in exchange for the archive.",
    lore: "### At a Glance\n- **📍 Base**: a neighbourhood clinic's overnight reception and sealed records room\n- **Resource**: a private archive of incident reports that never made it into the public record\n- **Symbol**: two parallel white lines drawn on a service door\n- **Secret**: A junior investigator has found evidence that the faction's public safety reports were altered to protect a powerful ally.\n- **Immediate Hook**: A neighbourhood clinic has lost power every night for a week, and its patients know the outage follows a pattern.\n\n### Notable NPCs\n- **👤 Sasha Bell**: an investigator who keeps a second notebook for evidence the agency will not log.\n- **👤 Ari Navarro**: a facilities manager who can get anyone into a building once, for a price.\n\n### Internal Conflict\nA junior investigator has found evidence that the faction's public safety reports were altered to protect a powerful ally. The faction's leaders disagree on whether its pragmatic brokers instincts still protect the people it claims to serve.\n\n### Rival Faction\n- **👥 Northside Mutual**: Competes for influence over the transit network and is offering residents a more open deal, though it expects control of the resource in return.",
    labels: [
      "urban-fantasy",
      "modern-fantasy",
      "supernatural-faction",
      "hidden-world",
      "faction-generator",
      "rpg-faction",
      "imported-draft",
    ],
    status: "active",
  },
  "council-vote": {
    type: "event",
    title: "The Vote of the Religious Conclave",
    summary: "",
    content:
      "### The Proposal\nA contested proposal that will reshape the region\n\n### The Deadline\nThe Religious Conclave — a body shaped by the conventions of a classic fantasy setting — must call the vote before the week is out. Under a veto power rule across 5 seats, the party needs to shift the room before then.",
    lore: "### Voting Procedure\nVeto Power, 5 seats. Scope: Single Location.\n\n### Current Vote Estimate\nThe room is genuinely divided — no faction starts with a guaranteed majority.\n\n### Council Members\n- **Thorgar** (Greedy Broker) — Initial stance: Leaning. Purely transactional: the right bribe, contract, or cut of the outcome moves this vote.\n- **Caelric** (Greedy Broker) — Initial stance: Leaning. Purely transactional: the right bribe, contract, or cut of the outcome moves this vote.\n- **Branthas** (Idealist) — Initial stance: Unknown. Genuinely persuadable by principle: a compelling moral argument or proof of who truly benefits could win this vote.\n- **Thordar** (Idealist) — Initial stance: Support. Genuinely persuadable by principle: a compelling moral argument or proof of who truly benefits could win this vote.\n- **Caeldar** (Idealist) — Initial stance: Leaning. Genuinely persuadable by principle: a compelling moral argument or proof of who truly benefits could win this vote.\n\n### Antagonist Influence\nAntagonist influence over the council is subtle.\n\n### Investigation Leads\nEach councillor's public reputation hides a private agenda; asking around the religious conclave's usual haunts is the fastest way to learn who can be swayed and how.\n\n### Possible Paths\nAt least two coalitions of votes can carry the proposal — persuasion and evidence for the cautious, leverage and favours for the desperate. The costly best solution: win every seat outright, but only by spending every favour and secret in hand — the vote passes clean, and the party leaves owing debts, and making enemies, they cannot yet see the price of.\n\n### Follow-Up Hooks\nHowever the vote resolves, whichever councillors were crossed or courted will remember it long after the ballots are counted.",
    labels: [
      "council-vote",
      "political-intrigue",
      "Religious Conclave",
      "Classic Fantasy",
    ],
    status: "active",
  },
  "secret-society": {
    type: "faction",
    title: "The Kaeldar Circle",
    summary: "A silly local cell society hidden behind a wellness group.",
    content:
      "### What they believe\nThe Kaeldar Circle teaches that a buried truth can remake the world. Their doctrine is true, but not as they think, and that uncertainty drives every member.\n\n### What they do\nTheir signature ritual is masked suppers. They recruit through quiet favours, then test loyalty with a vow no outsider hears.\n\n### Public face\nThey present themselves as a wellness group, useful enough that neighbours defend them.\n\n### Secret truth\nWhat they revere is true, but not as they think; the inner circle knows only enough to fear it.\n\n### Current conflict\nTheir mostly harmless agenda is colliding with a member who has learned too much.\n\n### Adventure hooks\nFind the missing initiate; expose the false miracle; bargain with the rival cell; decide whether the society's secret should survive.",
    lore: "### At a Glance\n- **Leader**: Daxrin, a calm founder with a private fear of the truth.\n- **Taboo**: Never speak the founding name in daylight.\n- **Recruitment**: A favour, a test, then a shared secret.\n- **Hierarchy**: Listeners, keepers, and an unseen inner circle.\n- **Sacred Object**: bone key.\n- **Meeting Site**: A back room beneath their public institution.\n- **Signs**: A repeated knot-mark and an impossible coincidence.\n\n### Follow-Up Suggestions\nGenerate their leader, sacred site, rival sect, initiation ritual, rumours, or an adventure hook.",
    labels: ["secret-society", "faction-generator", "imported-draft"],
    status: "active",
  },
} satisfies Partial<Record<ValidSlug, GeneratorOutput>>;
