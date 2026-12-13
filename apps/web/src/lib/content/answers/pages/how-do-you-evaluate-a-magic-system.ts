import metadata from "./metadata/how-do-you-evaluate-a-magic-system";
import type { AnswerConfigInput } from "../schema";

export const howDoYouEvaluateAMagicSystem: AnswerConfigInput = {
  slug: "how-do-you-evaluate-a-magic-system",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading:
        "Judge the draft against its intent, not against an ideal system",
      paragraphs: [
        "A draft magic system rarely fails because it lacks more spells. It fails because a reader or player cannot tell what it is for, because one ability quietly solves every problem, or because the world carries on as if the magic were not there. Evaluation starts by naming the intent in one sentence, for example: this magic should feel dangerous and half understood, or this magic should reward careful planning at the table. Every verdict that follows is a judgement about fit to that sentence.",
        "Hard, soft and hybrid describe how much of the system the audience is allowed to reason from, and none of them is better by default. In a hard system, readers or players know the rules well enough to predict outcomes and solve problems with them. In a soft system, magic keeps an unknown edge: the audience sees effects and prices more clearly than mechanisms, which suits wonder, dread or faith. A hybrid system makes its everyday core predictable and leaves its oldest or strongest workings obscure. Write down which one you intended before you score anything, because the same vagueness that weakens a hard system can be the point of a soft one.",
        "For each dimension below, choose the worksheet status that fits: Fit, Needs revision, Untested, or N/A. Use Fit when the dimension serves your stated intent; your evidence can note whether that fit is strong or merely workable. Choose Untested when you have not tried it in a scene or session, and N/A when the dimension is intentionally outside the system's aims. Tie every status to evidence you can point to: a quoted rule, a scene, a price, or a moment in play. An opinion without evidence is hard to act on and easy to argue with. A status with a line reference turns into a revision the writer can actually make.",
      ],
    },
    {
      kind: "list",
      heading: "The ten-dimension rubric",
      intro:
        "Work through each dimension in order. The evidence prompt tells you what to look for in the draft; if you cannot find it, that absence is itself a finding.",
      items: [
        {
          term: "Identity",
          text: "Evidence prompt: can you describe what this magic feels like and what it refuses to do, in two sentences that would not fit a rival system? A strong draft has a recognisable source, method and mood. If swapping in generic spell slots would change nothing on the page, identity needs revision.",
        },
        {
          term: "Consistency",
          text: "Evidence prompt: do two similar situations produce similar results, and are exceptions explained by the system rather than by plot need? Note every place the draft breaks its own rule. Soft systems may hide their rules from the audience, but the writer still needs a private logic that does not contradict itself.",
        },
        {
          term: "Limits",
          text: "Evidence prompt: what can this magic never do, and what can it do only badly, slowly or at short range? Limits are what keep other skills, tools and people relevant. A system that can heal, scry, travel, harm and protect at equal ease has no shape, whatever its power level.",
        },
        {
          term: "Cost",
          text: "Evidence prompt: what does a typical working cost in time, materials, fatigue, risk, debt or social consequence, and who pays it? Check that the stated cost is actually collected in scenes. A price that is mentioned in the rules and forgotten in play is not a limit, and a cost that always falls on someone else will change the world in ways the draft should admit.",
        },
        {
          term: "Exploits",
          text: "Evidence prompt: if a clever character used only this system, what would they do every time? Try the obvious combinations: repeat the cheapest effect, stack it, sell it, weaponise it, or use it to skip travel, investigation, combat or negotiation. A dominant trick is not always a flaw, but the draft should either price it, limit it, or show a world that has adapted to it. In play, watch for the ability your players reach for first in three different kinds of scene.",
        },
        {
          term: "Access",
          text: "Evidence prompt: who can learn or use this magic, how long does learning take, and what shuts people out? Name the route in (study, birth, bargain, place or object) and who controls it. If the draft says magic is rare but every village scene features a caster for hire, access and the draft disagree, and one of them has to change.",
        },
        {
          term: "Progression",
          text: "Evidence prompt: how does a beginner differ from a master in range, reliability, scale or judgement, and what must be practised, paid or risked to improve? In fiction this shapes training, rank and mentorship. At the table it decides whether advancement opens new choices or only bigger numbers. A flat system can suit a short work; a long campaign or novel usually needs growth that changes what characters attempt.",
        },
        {
          term: "World consequences",
          text: "Evidence prompt: pick the three effects people would meet most often and follow each into one visible place: a price, a law, a queue, a guild rule, a fortification or a custom. If cheap healing exists and illness still drives every plot exactly as before, either the consequence or the plot needs work. You do not need a full sociology; you need evidence that at least the nearest institutions have noticed the magic.",
        },
        {
          term: "Narrative purpose",
          text: "Evidence prompt: what decisions, dilemmas or scenes does this magic make possible that mundane means would not? Strong systems create choices with a price attached, such as spending a scarce working now or saving it for a worse moment. If magic mainly decorates scenes that would play out the same way without it, purpose is weak even when the rules are tidy. For game systems, ask the same question with players in place of characters: what choice does the player face?",
        },
        {
          term: "Clarity",
          text: "Evidence prompt: after one reading, can a reader or player state what a typical working does, what it costs, and what it cannot do, without reopening the document? Test this on someone else if you can. Confusion about hidden mysteries is fine in a soft system; confusion about the everyday basics is a drafting problem, and at the table it becomes an argument about rulings.",
        },
      ],
    },
    {
      kind: "table",
      heading: "Adapting the rubric to hard, soft and hybrid intent",
      headers: [
        "Intent",
        "Weight most heavily",
        "Judge differently",
        "Common misjudgement",
      ],
      rows: [
        [
          "Hard",
          "Consistency, limits, exploits and clarity",
          "Identity can be plainer if the rules themselves are distinct in use",
          "Calling a system hard because it has many rules, even when those rules contradict each other",
        ],
        [
          "Soft",
          "Identity, cost, narrative purpose and world consequences",
          "Consistency and clarity apply to the writer's private logic and to effects, not to a published mechanism",
          "Using softness to excuse a draft that changes its effects whenever the plot requires it",
        ],
        [
          "Hybrid",
          "The boundary between the known core and the unknown edge",
          "Score the everyday core as hard magic and the obscure remainder as soft magic, separately",
          "Leaving the boundary unstated, so players or readers never know which kind of scene they are in",
        ],
      ],
    },
    {
      kind: "prose",
      heading: "Turn statuses into revision priorities",
      paragraphs: [
        "Fix in this order, and stop to retest after each tier rather than rewriting everything at once. First, contradictions and unclear basics: if two passages disagree about what magic can do, or a test reader cannot explain a typical working, no other polish will hold. Second, dominant exploits and absent limits: one trick that bypasses travel, danger and investigation at once will quietly set the shape of every future scene or session. Third, missing world consequences for the effects people meet most often, because readers notice a world that ignores its own magic. Identity, progression and finer points of access usually come last; they matter, but they are easier to strengthen once the load-bearing rules are stable.",
        "Phrase every revision as an action tied to evidence. 'Make the cost clearer' gives a writer nothing to do. 'State that each tideworking costs a memory of water, and show the ferryman refusing a second crossing because she can no longer recall the far bank' can be written, read back and checked. Keep the intent sentence at the top of your notes while you work, and re-score only the dimensions you changed. A draft that moves two dimensions from Needs revision to Fit is in better shape than one that gains three new pages of spells.",
      ],
    },
    {
      kind: "example",
      heading: "Worked critique: a tidecalling draft, before and after",
      paragraphs: [
        "The draft under review is four paragraphs long. It says that tidecallers speak to rivers and the sea, that talent appears in harbour families, that callers can calm water, summon currents and 'call the tide to their aid in need', and that overuse causes 'a growing chill'. A short scene shows a caller parting a flooded river so that a merchant caravan crosses without paying the bridge toll. The writer intended hybrid magic: a dependable craft for ordinary crossings, with older sea workings that nobody fully understands.",
      ],
      items: [
        {
          term: "Before: where the evidence fails",
          text: "Identity is Fit, though only just: speech to water and harbour families give the draft a clear mood. Consistency and limits need revision, because 'in need' has no boundary and the parted river is far beyond calming water, with no explanation. Cost needs revision: 'a growing chill' is never collected in the scene, so the caravan crossing is free. Exploits need revision: if parting a river is available, the toll bridge, ferry trade and flood defences all stop making sense, and the clever move in every scene is to ask the caller first. Access is Fit on talent but silent on training. Clarity needs revision: a test reader could not say whether a caller moves water, persuades it, or commands it, and each reading implies a different system.",
        },
        {
          term: "After: the revised rules",
          text: "The revision keeps the intent and makes the everyday core hard. A caller persuades water that already wants to move: they can quicken or slow a current, hold a small channel open for a few minutes, or calm chop around one boat. They cannot part standing water, summon rain, or move a volume larger than a millpond. Each working costs a memory connected with water, chosen by the caller at first and taken at random when they are exhausted; harbour guilds keep written tide diaries so that senior callers can read back what they have spent. Talent still runs in families, but the guild controls training and licences, and a caller works a river legally only within sight of a licensed tide post. The old sea workings remain soft: once a generation, a caller may ask the open sea for something beyond these limits, and the draft states plainly that the price and the answer are never known in advance.",
        },
        {
          term: "After: what changes in the scene",
          text: "The caravan can no longer be waved across a parted river. The caller can hold a narrow channel calm beside the broken bridge for a few minutes at a time, which turns a free solution into a sequence of priced choices: which wagons cross first, who pays the caller's fee, and whether the merchant will fund a tide diary entry to record the memory the caller is about to spend. When the water rises beyond a millpond's worth of volume, the known rules stop applying and the party must decide whether anyone dares the old sea working. The exploit is closed, the cost appears on the page, and the boundary between the hard core and the soft edge is now visible in play rather than only in the writer's notes.",
        },
        {
          term: "Revision priorities recorded",
          text: "Must fix: state the volume limit and collect the memory cost in the crossing scene. Should fix: add the tide post and licence so that access matches the harbour guild already in the draft. Polish later: name two more effects of spent water memories on senior callers' family life. Identity and narrative purpose both fit the intent, so the revision spent no words adding new powers.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "Use the worksheet to record the critique",
      paragraphs: [
        "The checklist below works on paper or in a notes file, and the same ten dimensions are available as a fillable worksheet you can complete in the browser, reorder into revision priorities, and copy or print when the critique is done. Record Fit, Needs revision, Untested, or N/A to match the worksheet; in your evidence, you can still distinguish a strong fit from a workable one. Use whichever form you will actually keep beside the draft; a status recorded where you revise is worth more than a neater copy stored elsewhere.",
      ],
      cta: {
        text: "Open the magic system evaluation worksheet",
        href: "/resources/magic-system-evaluation-worksheet",
      },
    },
    {
      kind: "checklist",
      heading: "Copyable evaluation worksheet",
      intro:
        "Copy these lines into your notes, one block per system or per major tradition within it. Fill in the evidence column before you choose a status: Fit, Needs revision, Untested, or N/A. Keep the intent sentence visible while you score.",
      items: [
        "Intent: this magic should feel ___ (hard, soft or hybrid), and it exists in the work to ___.",
        "Identity: status ___; evidence (scene or line) ___; revision ___.",
        "Consistency: status ___; evidence ___; revision ___.",
        "Limits: status ___; evidence ___; revision ___.",
        "Cost: status ___; evidence ___; revision ___.",
        "Exploits: the trick a clever user would repeat is ___; status ___; revision ___.",
        "Access: who can use it, who controls learning, and who is shut out ___; status ___; revision ___.",
        "Progression: a beginner can ___ while a master can ___; status ___; revision ___.",
        "World consequences: the three most common effects change these prices, laws or customs ___; status ___; revision ___.",
        "Narrative purpose: the choices or scenes this magic makes possible are ___; status ___; revision ___.",
        "Clarity: a first-time reader stated the basics back as ___; status ___; revision ___.",
        "Priorities: must fix ___; should fix ___; polish later ___. Retest date or session ___.",
      ],
    },
  ],
  codexConnection: {
    heading: "Keep the evaluation with the system it judges",
    paragraphs: [
      "Store the intent sentence and the ten statuses alongside the traditions, guilds and places they describe, so a later draft can be scored against the same evidence rather than from memory. When a revision changes a limit or a cost, the linked records show which settlements, factions and characters the change touches.",
    ],
    linkText: "Explore the worldbuilding tool",
    href: "/solutions/worldbuilding-tool",
  },
  relatedAnswers: [
    "how-do-you-create-a-magic-system",
    "how-do-you-design-limitations-for-a-magic-system",
    "how-do-you-find-loopholes-in-a-magic-system",
    "how-do-you-make-a-magic-system-internally-consistent",
    "how-do-you-balance-a-magic-system",
    "how-does-magic-change-society-in-a-fantasy-world",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "How do you evaluate a magic system? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-evaluate-a-magic-system.jpg",
    imageAlt:
      "Scholars review parchment drafts of a magic system at a stone table in a guild library, with a storm beyond one window and ordered wards glowing beyond another",
  },
};
