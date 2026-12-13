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
        "For each dimension below, choose the worksheet status that fits: Fit, Needs revision, Untested, or N/A. Use Fit when the dimension serves your stated intent; your evidence can note whether that fit is strong or merely workable. Choose Needs revision when the draft already contradicts itself or its stated intent; a scene or session is not required to identify that problem. Choose Untested when the available text and play evidence cannot support a verdict, and N/A when the dimension is intentionally outside the system's aims. Tie each verdict to evidence you can point to: a quoted rule, a scene, a price, or a moment in play. A line reference or scene turns a judgement into a revision the writer can check.",
      ],
    },
    {
      kind: "list",
      heading: "The ten-dimension rubric",
      intro:
        "Work through each dimension in order. The evidence prompt tells you what to look for in the draft. If the stated intent depends on evidence that is missing, mark Needs revision; if the available evidence cannot support a verdict, mark Untested.",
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
        "Choose the revision with the greatest impact on the stated intent, using the evidence and consequences to compare priorities. Phrase it as an action you can check: 'Limit each tideworking to one wagon crossing and show the caller paying a memory' is more useful than 'Make the cost clearer'. Keep the intent sentence at the top of your notes, then retest the changed dimension and any dimensions affected by the change. A revision to a limit may also change Exploits, Cost and World consequences; a verdict moves from Needs revision to Fit only when the evidence supports it.",
      ],
    },
    {
      kind: "example",
      heading: "Worked critique: a tidecalling draft, before and after",
      paragraphs: [
        "The draft under review is four paragraphs long. It says that tidecallers speak to rivers and the sea, that talent appears in harbour families, that callers can calm water, summon currents and 'call the tide to their aid in need', and that overuse causes 'a growing chill'. A short scene shows a caller repeatedly parting a flooded river so merchant caravans avoid the bridge toll; the chill fades after each working and is tolerable beside the saved toll. The writer intended hybrid magic: a dependable craft for ordinary crossings, with older sea workings that nobody fully understands.",
      ],
      items: [
        {
          term: "Before: where the evidence fails",
          text: "The text supports Needs revision for Consistency and Limits: 'in need' has no boundary, and parting a river goes beyond calming water without explanation. Cost is Needs revision because the repeated chill is tolerable and fades, while the caller can keep saving each caravan the toll; the apparent price does not match the benefit. Exploits is Needs revision under those conditions: repeatable access to a river crossing makes bypassing the bridge the dominant choice, even if it does not erase every trade route. Identity is Fit: speech to water and harbour families give the draft a clear mood. Access is Untested because the draft says talent runs in families but gives no evidence about training or who can call. Clarity is Needs revision: the text does not say whether callers move water, persuade it or command it. These verdicts follow from the draft itself; a scene is not needed to identify its contradiction.",
        },
        {
          term: "After: the revised rules",
          text: "The revision keeps the intent and makes the everyday core hard. A caller persuades water that already wants to move: each working can hold an existing ford passable for one wagon, or calm chop around one boat. It cannot part standing water or create a crossing where no ford exists. Each working costs a memory connected with water, chosen by the caller at first and taken at random when they are exhausted; harbour guilds keep written tide diaries so that senior callers can read back what they have spent. Talent runs in families, but the guild controls training and licences, and a caller works a river legally only within sight of a licensed tide post. The soft sea working is available once in a caller's lifetime, after licensed training, when ordinary craft cannot meet the need; the caller may ask the open sea for something beyond the known limits, but neither price nor answer is known in advance.",
        },
        {
          term: "After: what changes in the scene",
          text: "The ford is within sight of a licensed tide post, but the current is too strong for wagons. The caller may legally hold it safe for one wagon per working. The group chooses to cross with one wagon, spending one working and the memory of learning to swim with the caller's older sister. The caller can no longer recall that day or the promise they made there, and the sister recognises that the promise has been forgotten. The merchant could pay for another crossing, though the caller may refuse. The group could instead wait for the water to fall or take the longer road to a bridge; either choice costs time, but no memory. The sea working is unavailable because waiting or taking the bridge can meet the need through ordinary craft. This shows a bounded crossing and a paid cost, while leaving the repeatable toll bypass open for testing: one crossing does not show whether callers can profitably repeat the working with memories they are willing to lose.",
        },
        {
          term: "After: verdicts from the crossing",
          text: "Limits is Fit for this scene: the ford already exists, and one working carries one wagon across water that was unsafe at its current level. Cost is Fit for this scene: the caller spends one working and loses a specific memory, with the sister's recognition making the loss visible. Narrative purpose is Fit for this scene because the group chooses between spending a memory now and losing time by waiting or taking the bridge. Exploits remains Untested: a single crossing cannot show whether callers can profitably repeat the working with memories they are willing to lose. Test repeated crossings before judging whether the toll bypass is resolved.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "Use the worksheet to record the critique",
      paragraphs: [
        "Use the checklist on paper or in a notes file, or open the browser worksheet to set a status, record evidence and enter revision priorities for each fixed dimension. You can copy or print the completed worksheet. Use Fit, Needs revision, Untested or N/A; evidence can still describe a fit as strong or workable. Keep the intent sentence beside the draft, and choose the next revision by its impact on that intent.",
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
    title: "How do you evaluate a magic system? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-evaluate-a-magic-system.jpg",
    imageAlt:
      "Scholars review parchment drafts of a magic system at a stone table in a guild library, with a storm beyond one window and ordered wards glowing beyond another",
  },
};
