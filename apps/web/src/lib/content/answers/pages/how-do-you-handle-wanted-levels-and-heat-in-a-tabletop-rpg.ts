import metadata from "./metadata/how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg";
import type { AnswerConfigInput } from "../schema";

export const howDoYouHandleWantedLevelsAndHeatInATabletopRpg: AnswerConfigInput =
  {
    slug: "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
    category: metadata.summary.category,
    labels: metadata.summary.labels,
    theme: "modern",
    publishedAt: metadata.summary.publishedAt,
    question: metadata.summary.question,
    kind: metadata.summary.kind,
    shortAnswer: metadata.summary.shortAnswer,
    sections: [
      {
        kind: "prose",
        heading: "One track, kept where everyone can see it",
        paragraphs: [
          "Heat is the fictional attention a crew has drawn in one place: patrol interest, witness reports, faction complaints, and evidence left in play. A wanted level is the tier that attention has reached. Define a jurisdiction by which authorities and organisations share reports and can act on them. Use separate district tracks where enforcement or information is meaningfully local; where one authority or organisation shares information and can act across multiple districts, a shared track at that reach can fit. Patrols can still concentrate near the incident, so less local pressure does not mean the crew is unknown. Write the current tier where the players can see it, and read it aloud when it changes.",
          "The Game Master (GM) moves the track; the players move it back down through choices in the fiction. That division keeps agency clear. The crew decides whether to keep working while attention rises or pause and pay to cool down, and the GM decides what each tier makes harder, dearer, or impossible.",
        ],
      },
      {
        kind: "table",
        heading: "Five wanted tiers with telegraphed consequences",
        headers: ["Tier", "What players can observe", "What changes in play"],
        rows: [
          [
            "0: Unknown",
            "No descriptions circulated, no extra patrols",
            "Normal access to contacts, fences, lodging, and work",
          ],
          [
            "1: Noticed",
            "A rumour, a sketchy description, questions at one scene",
            "One contact asks for care or a higher cut; checks in the affected district may carry a stated penalty",
          ],
          [
            "2: Sought",
            "Named descriptions, routine document checks, a reward mentioned",
            "Patrols appear on the encounter table; safe lodging costs more; one faction offers protection at a price",
          ],
          [
            "3: Hunted",
            "A named investigator, watched premises, rivals selling information",
            "Returning to old haunts starts scenes under pressure; fences refuse obvious goods; travel inside the jurisdiction needs a plan and a roll where the system calls for one",
          ],
          [
            "4: Cornered",
            "Roadblocks at district exits, raids on known addresses, allies warned off",
            "Staying means a confrontation or arrest scene; leaving, surrendering in the fiction, or settling the matter becomes the job itself",
          ],
        ],
      },
      {
        kind: "prose",
        heading: "Telegraph before you enforce",
        paragraphs: [
          "Show the next tier before the crew reaches it. When the track sits one step below a harder tier, put its signature in a scene: the investigator's card left at a lodging house, a patrol asking after a distinctive coat, a fence saying the watch called twice this week. The players should be able to say what will probably change if Heat rises again, in ordinary language, without consulting a handout.",
          "Telegraphing also disciplines the GM. If you cannot name an observable sign for a tier, the tier is only a number. Rewrite it as something the crew can bump into: a closed market gate, a contact who will meet only outside the district, a rival who now knows which inn to watch.",
        ],
      },
      {
        kind: "list",
        heading: "Raise Heat for fictional reasons, not as a fine",
        intro:
          "Raise the track by one tier when one of these lands in play, and say which one caused it:",
        items: [
          {
            term: "A witness carries a usable description",
            text: "A survivor, camera, or bystander gives the watch something specific: a face, a vehicle, a crew name, or a repeated method. Vague chaos with no witness usually adds noise, not a tier.",
          },
          {
            term: "Evidence ties the crew to the scene",
            text: "A left tool, a recorded entry, or goods recognised by their owner connects this job to these people. Evidence found later can raise Heat between sessions, announced through a rumour or a visit, not sprung mid-scene without warning.",
          },
          {
            term: "A faction demands a response",
            text: "The watch may shrug at a warehouse loss until the owning faction files a complaint, posts a reward, or leans on a magistrate. Heat then rises because someone with influence wants it to.",
          },
          {
            term: "The crew works the same ground again",
            text: "A second job in a district already at tier 2 or higher starts under scrutiny. Familiar streets stop being cover once patrols and informants know the pattern.",
          },
        ],
        outro:
          "A failed roll on its own need not raise Heat. Failure that leaves a witness, a trace, or an angry faction does. Ordinary success, even on a loud job, might raise nothing if nobody can connect the crew to it, though the district itself can still feel the after-effects.",
      },
      {
        kind: "list",
        heading: "Let factions react at different speeds",
        intro:
          "Heat reads differently to each power in the setting. Use at least three reactions so the track never speaks with one voice:",
        items: [
          {
            term: "The watch follows procedure",
            text: "Patrols, document checks, and the named investigator arrive on the tier schedule above. Predictability is a kindness to players: procedure can be planned around inside the fiction.",
          },
          {
            term: "Rivals exploit attention",
            text: "A rival crew sells a description, bids for the reward, or takes over work the hunted crew can no longer show up for. Rivals often move one tier earlier than the watch because they need less proof.",
          },
          {
            term: "Contacts price the risk",
            text: "Fences, landlords, fixers, and healers raise prices, shorten meetings, or refuse one category of goods as tiers climb. A contact who stays loyal should cost the crew something they value: coin, a favour owed, or future work.",
          },
        ],
        outro:
          "Write each faction's reaction beside the tier that triggers it before the session. During play you are reading consequences you already promised, not inventing punishments under time pressure.",
      },
      {
        kind: "prose",
        heading: "Cooling down is a job, not a dice tax",
        paragraphs: [
          "Let Heat fall when the crew spends something the campaign tracks. Lying low for a stretch of fictional downtime can drop one tier if the crew gives up work, income, or a time-sensitive opportunity while they wait. Settling with an injured faction, returning or destroying incriminating goods, surrendering a scapegoat ally to the story, or leaving the jurisdiction for a full chapter can each drop a tier, priced case by case. State the price before the players commit, and let them decline it and keep the Heat instead.",
          "Do not let a single successful roll erase the track, and do not let coin alone buy silence at high tiers. At tier 3 or 4, cooling down should change the crew's situation: a patron now owns a favour, a district is closed to them for a while, or a rival got the contract they wanted. The choice stays interesting because both keeping Heat and shedding it cost something different.",
          "In solo play the same track gives dice results somewhere to land. When an oracle or random table says trouble approaches, check the current tier first and let the trouble wear that tier's face: a document check at tier 2, the named investigator at tier 3. Cooling down becomes a solo decision with the same prices, taken during downtime between scenes, so consequences persist across sessions instead of resetting with each roll.",
        ],
      },
      {
        kind: "prose",
        heading: "Pacing: rise quickly, fall slowly, track by reach",
        paragraphs: [
          "Heat that rises one tier per job and falls one tier per downtime period gives a campaign a rhythm the players can plan around. Cap rises at one tier per scene unless the crew does something spectacularly public in the fiction, and announce that exception when it happens. Falling is slower on purpose: a crew that could shed attention between breakfast and lunch would never need to change its behaviour.",
          "A new district starts at tier 0 or 1 only when relevant reports have not reached its authorities or organisations. If descriptions or complaints have circulated there, carry that attention or recognition across the boundary instead of resetting it. Where reports have not travelled and enforcement is separate, low local Heat is fair. Keep an old district's tier in the campaign notes; it cools by one tier after a long absence only if no faction there is keeping the case alive. Returning months later to find the investigator retired and the descriptions stale is a reward the players earned by leaving, and it gives the setting a memory without bookkeeping every street in the city.",
        ],
      },
      {
        kind: "example",
        heading: "Worked example: the Saltledger job",
        paragraphs: [
          "A crew of three steals a harbour ledger that proves a guild is falsifying cargo weights. The group uses its usual system for rolls and this Heat track for consequences. Harbour Heat starts at tier 0, Unknown.",
        ],
        items: [
          {
            term: "The job leaves a witness",
            text: "Inside the ledger office, the lookout talks past a clerk instead of hiding. Using the group's ordinary social check, the player rolls 7, adds a +2 modifier for a prepared guild uniform, and gets 9 against a target of 10. The attempt fails. The clerk cooperates in the moment but later gives the watch a clear description of the lookout's scarred hand. The GM says so at the table and raises Harbour Heat to tier 1, Noticed. Next morning the crew's fence reports market questions about a scarred hand and warns that guild factors are heading to the magistrate to post a reward and demand gate checks. The players see tier 2 coming before it lands.",
          },
          {
            term: "A faction pushes the response",
            text: "That afternoon the guild files its complaint and posts a small reward. That faction demand raises Heat to tier 2, Sought. Document checks begin at the harbour gates, exactly as the fence warned and the tier table promised, and a rival crew offers to sell the watch a name. The players now choose: deliver the ledger to their patron tonight under tighter patrols, or pause and cool down first.",
          },
          {
            term: "The crew pays to cool down",
            text: "Before they commit, the GM states the price of one tier: four days of downtime with no paid work, plus a favour owed to the fence for spreading word that the scarred lookout left the city. The players accept. The GM drops Heat to tier 1, Noticed, and names what remains: the clerk's description still exists, so the lookout personally is recognised on a failed check in the harbour district until the story moves on.",
          },
          {
            term: "What the track bought the table",
            text: "No consequence arrived unannounced. The failed roll changed the fiction through a witness, the fence's warning showed tier 2 before the gate checks began, and cooling down cost time and a favour, priced in advance, rather than a single lucky roll. Next job, the crew cases the guild's inland warehouse instead. Harbour patrols are less concentrated there, but the guild's complaint and the clerk's surviving description still give its people reason to recognise the scarred lookout: the crew is less exposed, not unknown.",
          },
        ],
      },
      {
        kind: "checklist",
        heading: "Heat check before the next session",
        items: [
          "The current tier for each active jurisdiction is written where players can see it, with the next tier's observable sign named.",
          "Every tier in use has a consequence the crew can encounter, not only a penalty on paper.",
          "Each planned rise names its fictional cause: a witness, evidence, a faction demand, or repeated work on watched ground.",
          "The watch, one rival, and one contact each have a written reaction for the tier above the current one.",
          "Cooling down has a stated fictional price in time, coin, goods, or favours, and players may decline it and keep the Heat.",
          "If you play solo or roll random complications, notes record the current tier's signature so trouble arrives in that tier's shape.",
        ],
      },
    ],
    systemsThatSupportThis: [
      {
        system: "Blades in the Dark",
        rationale:
          "Crews gain Heat after each score and convert a full Heat track into a rising Wanted Level, with incarceration and faction attention following from that level.",
        href: "https://bladesinthedark.com/",
      },
      {
        system: "Scum & Villainy",
        rationale:
          "The same Heat and Wanted Level procedure tracks how much attention a starship crew draws in each system, so wanted state varies by place as this answer recommends.",
        href: "https://evilhat.com/product/scum-and-villainy/",
      },
    ],
    relatedTopics: [
      {
        title: "Crime & Urban Sandbox Campaigns",
        description:
          "Find campaign systems, city design, rival factions, heat mechanics and solo play in one topic hub.",
        href: "/topics/crime-campaigns",
      },
      {
        title: "Heist topic hub",
        description:
          "Frameworks, target design, and worked scores for the jobs that raise Heat in the first place.",
        href: "/topics/heists",
      },
    ],
    relatedTools: [
      {
        title: "Faction generator",
        description:
          "Draft the watch commander, rival crew, or fence whose reaction each Heat tier triggers.",
        href: "/generators/faction",
      },
    ],
    relatedForPages: [
      {
        title: "Sandbox RPG Campaigns",
        description:
          "Manage player-directed sandbox campaigns with live relationship maps and faction tracking.",
        href: "/for/sandbox-campaigns",
      },
    ],
    relatedAnswers: [
      "what-rpg-systems-work-best-for-a-gta-style-campaign",
      "how-do-you-run-a-heist-in-a-tabletop-rpg",
      "how-do-you-run-factions-in-a-sandbox-campaign",
      "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
      "how-do-you-prepare-a-sandbox-rpg-campaign",
      "how-do-you-run-a-chase-in-a-tabletop-rpg",
      "how-do-i-run-a-stealth-mission-in-a-tabletop-rpg",
      "how-do-you-keep-a-solo-rpg-from-feeling-random",
      "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
      "how-do-you-run-a-solo-crime-sandbox-rpg",
      "how-do-you-run-an-open-world-urban-sandbox-campaign",
      "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
    ],
    discovery: metadata.discovery,
    seo: {
      title: "Wanted Levels and Heat in a Tabletop RPG | Codex Cryptica",
      description: metadata.summary.seo.description,
      image:
        "https://assets.codexcryptica.com/og/how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg.jpg",
      imageAlt:
        "Watch lanterns and posted descriptions on a harbour district notice board at dusk, with patrols crossing a misty street behind it",
    },
  };
