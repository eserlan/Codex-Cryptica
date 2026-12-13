import metadata from "./metadata/what-are-the-different-types-of-magic-systems";
import type { AnswerConfigInput } from "../schema";

export const whatAreTheDifferentTypesOfMagicSystems: AnswerConfigInput = {
  slug: "what-are-the-different-types-of-magic-systems",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Type labels answer different questions, so they combine",
      paragraphs: [
        "Innate, divine, ritual and hard are often listed as if they were rival types. They are not. Innate and divine describe where the power comes from, ritual describes how it is performed, and hard describes how far a reader or player can predict it. A single system can carry several at once: an inherited gift, worked through sung ritual, that bends river water in ways its users can state as rules. Elemental, necromantic or illusory describe what the magic does. That matters, but it says little about how a system behaves in play, so the five axes below leave effect aside and ask what kind of system carries it.",
        "Sorting by one label therefore hides the choices that change play and plot. Two ritual systems behave nothing alike if one draws on a patron who can withdraw the power and the other on a bodily trait no one can remove. The five axes below keep those choices separate. Profile a system once on each axis and you have a description precise enough to design scenes, prices and conflicts from, instead of a genre word that two readers will picture differently.",
      ],
    },
    {
      kind: "list",
      heading: "Axis 1: source, where the power comes from",
      intro:
        "Source decides what can run out, what can be stolen, and what people will fight to control:",
      items: [
        {
          term: "Ambient or environmental",
          text: "Power sits in the world itself: in ley lines, weather, sacred places or a general field that trained users draw on. Places matter, so maps, pilgrimage routes and contested sites follow from the source.",
        },
        {
          term: "Inherent or bodily",
          text: "Power lives in the user, through bloodline, mutation, species trait or a mark carried from birth. Nobody can lend it, which makes lineage, marriage and inheritance into political questions.",
        },
        {
          term: "Granted or patron-based",
          text: "A god, spirit, ancestor or other power lends ability on terms. The patron can refuse, set conditions or demand service, so every casting also tests a relationship.",
        },
        {
          term: "Material or stored",
          text: "Power is held in a substance or object: ash, crystal, blood, bottled stormlight or a charged relic. It can be mined, traded, taxed, hoarded and stolen, which gives the system an economy whether the writer planned one or not.",
        },
        {
          term: "Learned knowledge as source",
          text: "In some settings the words, names or formulae are themselves the power, and knowing them correctly is enough. Books, teachers and pronunciation become strategic assets, and a copied page can arm a stranger.",
        },
      ],
    },
    {
      kind: "list",
      heading: "Axis 2: access, who can obtain it and on what terms",
      intro:
        "Access is separate from source. An ambient field may still be closed to almost everyone if the only school that teaches drawing on it takes ten pupils a year:",
      items: [
        {
          term: "Open or learnable",
          text: "Anyone with time, teaching and aptitude for study can begin. Expect schools, textbooks, examinations and a profession ordinary people can name.",
        },
        {
          term: "Aptitude-gated",
          text: "Only people with a detectable gift, sense or tolerance can use it at all. Testing for the gift, and what happens to children who show it, become early story material.",
        },
        {
          term: "Hereditary or group-bound",
          text: "Access follows family, clan, species or initiation into a closed group. Outsiders cannot buy their way in, so the boundary of the group is the boundary of the magic.",
        },
        {
          term: "Licensed or institution-bound",
          text: "Ability may be wider than permission. Guilds, temples or the state decide who may practise openly, which separates what a character can do from what they may do in public.",
        },
        {
          term: "Forbidden or costly to reach",
          text: "Anyone could in principle take the route, but it demands a bargain, a dangerous journey, a forbidden text or a price most people refuse. Access stays rare because the terms deter, not because the gift is rare.",
        },
      ],
      outro:
        "Prevalence, meaning how many practitioners a place actually supports and how often ordinary people meet magic, follows from these access choices combined with training and law. Set the access label here, then work out numbers and everyday exposure separately.",
    },
    {
      kind: "list",
      heading: "Axis 3: method, how the magic is worked",
      intro:
        "Method is what an observer sees and what an opponent can interrupt. It also sets the pace of a scene:",
      items: [
        {
          term: "Formulae and spells",
          text: "Fixed words, gestures or diagrams produce repeatable effects. Casting can be taught, tested and countered, and a scene can turn on one interrupted syllable.",
        },
        {
          term: "Ritual and ceremony",
          text: "Effects need preparation, several participants, a place or a length of time. Ritual magic is slow and public, so it suits sieges, blessings, trials and plots that can be discovered mid-preparation.",
        },
        {
          term: "Will, focus or emotion",
          text: "The user shapes power directly by concentration, feeling or belief. Little equipment is involved, so control failures tend to be personal: panic, grief and overconfidence change the result.",
        },
        {
          term: "Craft and enchantment",
          text: "Magic is worked into objects, buildings, food or written charms, often long before it is used. The maker and the user may be different people, which supports trade, inheritance and sabotage.",
        },
        {
          term: "Prayer, bargain or invocation",
          text: "The user asks and something answers. Method and source meet here, but keep them distinct in your notes: two granted systems differ if one answers instantly in battle and the other only at dawn in a shrine.",
        },
      ],
    },
    {
      kind: "list",
      heading: "Axis 4: predictability, how far the rules can be known",
      intro:
        "This is the axis that the familiar hard and soft labels describe, and it is only one axis of the five. Predictability concerns what readers and characters can work out in advance, not whether the author has private rules:",
      items: [
        {
          term: "Rule-bound (hard end of the spectrum)",
          text: "Users and readers can state what the magic will do, what it costs and where it stops, so it can solve a problem in full view. At the table, players can plan around it and a Game Master (GM) can rule on it consistently.",
        },
        {
          term: "Patterned but incomplete",
          text: "Broad rules are known and a few limits are tested, but causes, ranges or exceptions remain uncertain. Characters can rely on the pattern for ordinary work and still be surprised at the edges.",
        },
        {
          term: "Mysterious or numinous (soft end of the spectrum)",
          text: "Nobody in the setting can state the rules with confidence, including its users. Such magic creates wonder, dread or awe more readily than fair puzzles, because the audience cannot check a solution against known limits.",
        },
        {
          term: "Wild or unstable",
          text: "The rules may exist but outcomes vary sharply with place, mood, contamination or chance. Treat this as its own position rather than a failed hard system: instability is a property characters can fear, insure against or exploit.",
        },
      ],
      outro:
        "A system also sits somewhere different for different audiences. Its users may know rules the reader has not been shown, and players may know less than their characters. Note whose knowledge you mean when you place a system on this axis, and avoid treating soft as a synonym for inconsistent: a mysterious system can behave with complete consistency behind the scenes.",
    },
    {
      kind: "list",
      heading:
        "Axis 5: narrative function, what job the magic does in the story",
      intro:
        "The same mechanics can serve different jobs. Naming the job tells you which scenes the magic should appear in and which it should stay out of:",
      items: [
        {
          term: "Problem-solving tool",
          text: "Magic is a resource characters apply to obstacles: locks, wounds, distances, codes. It needs legible limits, or every obstacle becomes a question of why magic did not settle it.",
        },
        {
          term: "Wonder, threat or mystery",
          text: "Magic marks places and beings as beyond ordinary dealing. It works best in few, weighted appearances and loses force if it also does the shopping.",
        },
        {
          term: "Character expression",
          text: "What a person can do, refuses to do, or does badly states who they are. Inherited fire that answers to temper says something different from the same fire learned at a college and used with care.",
        },
        {
          term: "World engine",
          text: "Magic shapes work, war, law and trade even when no spell is cast on the page. Wards set building codes, stored power sets prices, and granted power gives patrons a vote in politics.",
        },
        {
          term: "Test or temptation",
          text: "Magic offers power at a price the story keeps presenting: memory, obedience, health or someone else's safety. Each use asks whether the character will pay again.",
        },
      ],
    },
    {
      kind: "table",
      heading: "Three original systems profiled across all five axes",
      headers: [
        "System",
        "Source and access",
        "Method",
        "Predictability and narrative function",
      ],
      rows: [
        [
          "Tide-reading of the Salt Road",
          "Ambient power in estuary water; open to anyone apprenticed to a licensed reader",
          "Sung ritual at low tide, with charts and marked poles",
          "Patterned but incomplete; mainly a world engine for tolls, flood law and salvage rights",
        ],
        [
          "Ash inheritance of the Ember Houses",
          "Inherent power carried in five families; hereditary and closed to outsiders",
          "Will and emotion, steadied by handling cold ash from the family hearth",
          "Rule-bound for its users; mainly character expression, since control of temper is control of the gift",
        ],
        [
          "The listening stones",
          "Granted power from whatever answers at standing stones; forbidden route, open to anyone willing to owe an unnamed future favour",
          "Invocation and bargain, once, at night, with no second visit permitted",
          "Mysterious to users and readers alike; mainly wonder and temptation, since no one learns what the favour will be until it is called in",
        ],
      ],
    },
    {
      kind: "example",
      heading: "Worked example: one premise, two different types",
      paragraphs: [
        "Take a single premise, speaking with the dead, and profile it twice. The premise alone is not a type; the axes decide what kind of scenes, costs and mysteries it produces.",
      ],
      items: [
        {
          term: "Version A: the licensed reader",
          text: "Source: learned knowledge, in formulae recorded by a readers' college. Access: aptitude-gated and licensed, after examination. Method: a formula spoken over the death record, taking an hour. Predictability: rule-bound, and the college states the limits plainly, one question answered, no names of living people, nothing the dead did not know in life. Narrative function: a problem-solving tool. At the table the party can plan an investigation around a booked sitting, budget for the fee, and argue about which single question to spend, while the GM can safely let the answer be true and still keep the mystery alive.",
        },
        {
          term: "Version B: the barrow road",
          text: "Source: granted, by whatever keeps the old barrows. Access: forbidden, since the road is closed by law and custom after dark. Method: invocation at a barrow door, answered or not as the keeper chooses. Predictability: mysterious, because no two accounts agree on the price or on whether the voice is the dead person at all. Narrative function: wonder and temptation. At the table the players choose whether the journey is worth an uncertain answer, NPCs react to the transgression rather than the information, and the GM should not use the voice to settle the plot fairly, because nobody at the table could have reasoned their way to what it would say.",
        },
        {
          term: "What the profile changed",
          text: "Both versions let characters consult the dead, yet they differ in who the party must find, what they pay, whether the law is involved, and whether the answer can carry the weight of solving a mystery. Changing the access and predictability labels changed the adventure more than changing the effect itself. That is the practical test of a classification: if relabelling an axis changes nothing a character would do, the label was decoration.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Classify your own system in five passes",
      intro:
        "Work through the axes in order and write one plain sentence for each. If a sentence could describe almost any fantasy setting, it is not yet a classification:",
      items: [
        "Source: name where the power sits (world, body, patron, material or knowledge) and state what follows from that, such as what can run out, be stolen or be fought over.",
        "Access: state who can obtain it in principle, then separately who may practise it openly, and note the gate (gift, family, licence, bargain or study) that keeps the two apart if they differ.",
        "Method: describe what an observer sees, how long it takes, and what could interrupt it, in terms a scene can use.",
        "Predictability: state what a competent user can promise in advance, what they cannot, and whether that placement describes the characters' knowledge, the readers' knowledge, or both.",
        "Narrative function: pick the main job (tool, wonder, character expression, world engine or test) and name one kind of scene the magic should therefore stay out of.",
        "Cross-check one ordinary day: follow your five sentences into a market, a sickroom or a guard post and confirm that who casts, what it costs and what bystanders expect all match the profile.",
      ],
    },
  ],
  codexConnection: {
    heading: "Keep each tradition's profile together in Codex Cryptica",
    paragraphs: [
      "Record each magical tradition as its own entity with its source, access terms, method, known limits and story role in the record, then link it to the families, colleges, patrons and places that control it. When a second tradition appears, its profile sits beside the first instead of blurring into a single list of spells, and the contrasts between them stay visible in the campaign graph.",
    ],
    linkText: "Explore the worldbuilding tool",
    href: "/solutions/worldbuilding-tool",
  },
  relatedAnswers: [
    "how-do-you-create-a-magic-system",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-should-magic-have-been-discovered-in-my-world",
    "how-does-magic-affect-politics-and-government",
  ],
  relatedTopics: [
    {
      title: "Magic Systems Topic Hub",
      href: "/topics/magic-systems",
      description:
        "Follow guides, a worked example and generators across magic creation, table evaluation and world consequences.",
    },
  ],
  discovery: metadata.discovery,
  seo: {
    title: "What are the different types of magic systems? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/what-are-the-different-types-of-magic-systems.jpg",
    imageAlt:
      "A twilight estuary where licensed tide readers in layered wool sing over marked poles while a family tends a cold ash hearth on the far bank",
  },
};
