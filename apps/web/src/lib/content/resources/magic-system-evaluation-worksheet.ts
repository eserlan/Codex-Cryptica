import { z } from "zod";

const MAGIC_INTENT_MODES = ["hard", "soft", "hybrid"] as const;
export type MagicIntentMode = (typeof MAGIC_INTENT_MODES)[number];

export const DIMENSION_STATUSES = [
  "fit",
  "needs-revision",
  "untested",
  "na",
] as const;
export type DimensionStatus = (typeof DIMENSION_STATUSES)[number];

export const EVALUATION_DIMENSION_IDS = [
  "identity",
  "consistency",
  "limits",
  "cost",
  "exploits",
  "access",
  "progression",
  "world-consequences",
  "narrative-purpose",
  "clarity",
] as const;
export type EvaluationDimensionId = (typeof EVALUATION_DIMENSION_IDS)[number];

export interface IntentModeOption {
  id: MagicIntentMode;
  label: string;
  guidance: string;
}

export interface DimensionStatusOption {
  id: DimensionStatus;
  label: string;
  summary: string;
}

export interface EvaluationDimensionDefinition {
  number: number;
  id: EvaluationDimensionId;
  title: string;
  coreQuestion: string;
  evidencePrompt: string;
  openQuestionsPrompt: string;
  naGuidance: string;
  revisionPrompt: string;
}

export interface WorksheetGoalHeader {
  systemName: string;
  intentMode: MagicIntentMode | null;
  genreAndTone: string;
  tableOrStoryGoal: string;
  intendedExperience: string;
}

export interface DimensionAssessment {
  status: DimensionStatus | null;
  evidence: string;
  openQuestions: string;
  revisionActions: string;
}

export interface RevisionPriorities {
  highestLeverageFixes: string;
  acceptedQuirks: string;
  nextPlaytestCheck: string;
}

export interface MagicWorksheetDraft {
  goals: WorksheetGoalHeader;
  dimensions: Record<EvaluationDimensionId, DimensionAssessment>;
  priorities: RevisionPriorities;
}

export interface WorkedEvaluationExample {
  title: string;
  subtitle: string;
  premiseSummary: string;
  draft: MagicWorksheetDraft;
  takeaway: string;
}

export const WORKSHEET_STORAGE_KEY =
  "codex-magic-system-evaluation-worksheet-v1";

export const INTENT_MODE_OPTIONS: readonly IntentModeOption[] = [
  {
    id: "hard",
    label: "Hard",
    guidance:
      "Rules, limits, and costs are explicit enough that characters and readers can solve problems fairly with them.",
  },
  {
    id: "soft",
    label: "Soft",
    guidance:
      "Boundaries stay mysterious to preserve awe or dread; judge tone, theme, and restraint rather than mechanical rigour.",
  },
  {
    id: "hybrid",
    label: "Hybrid",
    guidance:
      "Clear costs and stakes at the point of use, paired with an unexplained deeper source or cosmic horizon.",
  },
];

export const DIMENSION_STATUS_OPTIONS: readonly DimensionStatusOption[] = [
  {
    id: "fit",
    label: "Fit",
    summary: "Serves your stated design goals in draft or play.",
  },
  {
    id: "needs-revision",
    label: "Needs revision",
    summary: "Contradicts intent, lacks friction, or leaves a gap.",
  },
  {
    id: "untested",
    label: "Untested",
    summary: "Plausible on paper, not yet tried in a scene or session.",
  },
  {
    id: "na",
    label: "N/A",
    summary: "Intentionally outside what this magic system is trying to do.",
  },
];

export const MAGIC_EVALUATION_DIMENSIONS: readonly EvaluationDimensionDefinition[] =
  [
    {
      number: 1,
      id: "identity",
      title: "Identity",
      coreQuestion:
        "What makes this magic unmistakably yours in practice, beyond labels or spell names?",
      evidencePrompt:
        "Cite the source, ritual or physical medium, sensory cues, and one scene where the magic could not be swapped for generic wizardry.",
      openQuestionsPrompt:
        "Could a reader or player confuse this with standard elemental or slot casting? Which signature detail is only stated in notes, never shown?",
      naGuidance:
        "Rarely N/A: even minimal magic needs a recognisable feel in play or prose.",
      revisionPrompt:
        "Name one sensory marker, material medium, or social habit to reinforce on the page or at the table.",
    },
    {
      number: 2,
      id: "consistency",
      title: "Consistency",
      coreQuestion:
        "Do draft scenes, rules, and precedents obey the promises you made to the reader or table?",
      evidencePrompt:
        "List two or more scenes, abilities, or rulings side by side to check whether outcomes follow the same underlying logic.",
      openQuestionsPrompt:
        "Where did an emergency scene bend a rule for convenience, or where do two chapters treat the same effect differently?",
      naGuidance:
        "Rarely N/A: soft magic may stay unexplained, yet still owes the audience tonal and thematic fairness.",
      revisionPrompt:
        "Cut convenient exceptions, reconcile contradicting scenes, or explicitly rewrite the rule to match how play runs.",
    },
    {
      number: 3,
      id: "limits",
      title: "Limits",
      coreQuestion:
        "What can magic never accomplish, and where do its effects stall, misfire, or break down?",
      evidencePrompt:
        "Record hard prohibitions, range/time/medium constraints, and a problem the protagonists still had to solve without magic.",
      openQuestionsPrompt:
        "Which common story obstacle (distance, death, secrecy, scarcity, persuasion) would this system trivialise if pushed?",
      naGuidance:
        "Mark N/A only when magic is purely an ambient background force never wielded by protagonists to resolve scenes.",
      revisionPrompt:
        "Add one clear refusal, blind spot, or environmental failure condition that protects your campaign's main stakes.",
    },
    {
      number: 4,
      id: "cost",
      title: "Cost",
      coreQuestion:
        "What does working magic demand, risk, or take away before or after the effect lands?",
      evidencePrompt:
        "Note material reagents, time, physical strain, relational stakes, or lingering fallout observed in an actual scene or encounter.",
      openQuestionsPrompt:
        "Is the cost trivial once characters gain wealth or allies, or easily ignored between scenes?",
      naGuidance:
        "Mark N/A for soft magic built around wonder, omen, or thematic metaphor where explicit resource accounting would spoil the mood.",
      revisionPrompt:
        "Tie the price to something scarce, visible, or personal so casting remains a meaningful decision under pressure.",
    },
    {
      number: 5,
      id: "exploits",
      title: "Exploits",
      coreQuestion:
        "If clever players, wealthy guilds, or ruthless rivals push the rules hard, what breaks first?",
      evidencePrompt:
        "Test the sharpest edge cases: proxy casters, industrial scaling, loopholes in wording, or stacking minor effects.",
      openQuestionsPrompt:
        "Can someone outsource the risk, automate a ritual, or solve an entire adventure premise with a minor trick?",
      naGuidance:
        "Mark N/A for soft, non-systemic magic whose rules are deliberately unwritten so protagonists cannot optimise mechanics.",
      revisionPrompt:
        "Close the loophole in the rule itself, or embrace it as an in-world racket with clear counter-measures.",
    },
    {
      number: 6,
      id: "access",
      title: "Access",
      coreQuestion:
        "Who can learn, afford, inherit, or hold legal permission to use magic, and who cannot?",
      evidencePrompt:
        "Map the path from potential talent to practical use: tools, teachers, licences, secrecy, or cultural taboos.",
      openQuestionsPrompt:
        "If everyone knows a trick, why is it still rare in rural areas? If only elites wield it, how do ordinary folk react?",
      naGuidance:
        "Mark N/A only in small-cast tales or single-site scenarios where wider population access never enters play.",
      revisionPrompt:
        "Specify one bottleneck (training, reagent supply, law, bloodline, or geography) and show how outsiders work around it.",
    },
    {
      number: 7,
      id: "progression",
      title: "Progression",
      coreQuestion:
        "How does capability change over time: deeper mastery, narrower specialisation, or mounting wear?",
      evidencePrompt:
        "Compare a novice practitioner with a veteran in your draft or rules: what changes besides larger numbers?",
      openQuestionsPrompt:
        "Does late-stage growth erase early limits and costs, or turn veterans into unmanageable problem-solvers?",
      naGuidance:
        "Mark N/A when your system is intentionally flat, inherited, or bargain-based with no tiers, levels, or rising personal power.",
      revisionPrompt:
        "Ensure growth deepens trade-offs, obligations, or weirdness rather than merely deleting friction.",
    },
    {
      number: 8,
      id: "world-consequences",
      title: "World consequences",
      coreQuestion:
        "How have courts, trade, architecture, policing, warfare, and custom adapted to what magic does?",
      evidencePrompt:
        "Point to concrete institutions, defences, contracts, or everyday precautions built specifically around this magic.",
      openQuestionsPrompt:
        "Do magistrates, merchants, or city guards still behave as if your magic system does not exist?",
      naGuidance:
        "Mark N/A only in contemporary secret-magic worlds where the masquerade hides every trace, though even masquerades shape covert institutions.",
      revisionPrompt:
        "Add one ordinary mundane adaptation (a guild tax, building code, inspection habit, or folk ward) to an active location.",
    },
    {
      number: 9,
      id: "narrative-purpose",
      title: "Narrative purpose",
      coreQuestion:
        "Does this magic create harder choices, richer tension, and thematic resonance for your specific story or table?",
      evidencePrompt:
        "Identify a decision, dilemma, or table moment that only happens because the magic works this way.",
      openQuestionsPrompt:
        "Which parts of the system exist out of genre habit rather than serving your actual plot or campaign loop?",
      naGuidance:
        "Never N/A: every system, hard or soft, exists to serve a story, tone, or play experience.",
      revisionPrompt:
        "Trim subsystems that add bookkeeping without drama, and sharpen the rules that drive tough choices.",
    },
    {
      number: 10,
      id: "clarity",
      title: "Clarity",
      coreQuestion:
        "Can a first-time reader or player anticipate what magic can try, what it costs, and what remains uncertain?",
      evidencePrompt:
        "Note where the rules are explained in play or prose, and feedback from a player or beta reader.",
      openQuestionsPrompt:
        "Would a player know whether an action is possible before asking, or do rulings feel arbitrary after the fact?",
      naGuidance:
        "Rarely N/A: mystery about origins is fine, yet expectations around scene stakes should still feel fair.",
      revisionPrompt:
        "Distil the essentials into two plain sentences for players or trim exposition to what a scene needs.",
    },
  ];

function createEmptyDimensionAssessment(): DimensionAssessment {
  return {
    status: null,
    evidence: "",
    openQuestions: "",
    revisionActions: "",
  };
}

export function createBlankWorksheetDraft(): MagicWorksheetDraft {
  return {
    goals: {
      systemName: "",
      intentMode: null,
      genreAndTone: "",
      tableOrStoryGoal: "",
      intendedExperience: "",
    },
    dimensions: {
      identity: createEmptyDimensionAssessment(),
      consistency: createEmptyDimensionAssessment(),
      limits: createEmptyDimensionAssessment(),
      cost: createEmptyDimensionAssessment(),
      exploits: createEmptyDimensionAssessment(),
      access: createEmptyDimensionAssessment(),
      progression: createEmptyDimensionAssessment(),
      "world-consequences": createEmptyDimensionAssessment(),
      "narrative-purpose": createEmptyDimensionAssessment(),
      clarity: createEmptyDimensionAssessment(),
    },
    priorities: {
      highestLeverageFixes: "",
      acceptedQuirks: "",
      nextPlaytestCheck: "",
    },
  };
}

export const WORKED_EXAMPLE: WorkedEvaluationExample = {
  title: "Salt-Wick Oaths",
  subtitle: "Completed self-assessment (soft-leaning hybrid folk magic)",
  premiseSummary:
    "A coastal mystery novel and low-prep investigative RPG setting where desperate sailors and townsfolk burn tallow-and-brine wicks beside a living witness to summon weather calm, bearing-smoke, or binding promises, while the drowned deep stays unexplained.",
  draft: {
    goals: {
      systemName: "Salt-Wick Oaths",
      intentMode: "hybrid",
      genreAndTone: "Fog-bound maritime gothic, quiet dread, wintry pragmatism",
      tableOrStoryGoal:
        "Give investigators and communities narrow, risky supernatural aid at sea without turning magic into artillery or solving murders automatically.",
      intendedExperience:
        "Every spell feels like a public wager under bad weather: witnesses matter, the ocean stays uncanny, and safety always trades against private attachment.",
    },
    dimensions: {
      identity: {
        status: "fit",
        evidence:
          "Magic only ignites by lighting a brine-soaked tallow wick beside at least one living witness and speaking a clear stake aloud; smoke settles toward owed debts or lost hulls.",
        openQuestions:
          "Do readers immediately distinguish an oath-wick from an ordinary harbour flare in Chapter 1?",
        revisionActions:
          "Add one line describing the pale green copper smell of lit oath-tallow so observers recognise it at once.",
      },
      consistency: {
        status: "needs-revision",
        evidence:
          "Draft Chapter 2 lets the protagonist light an oath-wick alone inside a barred lighthouse cellar, contradicting the Chapter 1 rule that a living witness must hear the vow.",
        openQuestions:
          "Can an heirloom ship's bell ever substitute for a witness, or was the cellar scene an accidental slip?",
        revisionActions:
          "Cut the solo cellar lighting and force the protagonist to wake the keeper's hostile apprentice to stand witness.",
      },
      limits: {
        status: "fit",
        evidence:
          "Oath-wicks only buy an hour of leeward calm, trace an owed obligation through fog, or seal a promise; they never strike enemies, mend bone, or produce bright lantern light.",
        openQuestions:
          "Could a caster word a defensive vow to compel someone else's crew to stay docked?",
        revisionActions:
          "State in the opening rules note that a vow binds only the speaker's own hand, hearth, or vessel.",
      },
      cost: {
        status: "fit",
        evidence:
          "Speaking an oath leaves salt-crust in the throat and claims one unchosen keepsake from the speaker's cabin or pockets by dawn; breaking it robs the oath-breaker of the scent of smoke and rot.",
        openQuestions:
          "Will players game the dawn price by carrying disposable pocket trinkets before casting?",
        revisionActions:
          "Clarify that the wick takes an object tied to a genuine memory or daily reliance, never loose gravel or spare copper.",
      },
      exploits: {
        status: "needs-revision",
        evidence:
          "Nothing currently stops a rich merchant factor from hiring destitute dockhands to swear sea-calming oaths and absorb the keepsake loss in his stead.",
        openQuestions:
          "Does proxy swearing ruin the atmosphere, or sharpen the class tension of the port?",
        revisionActions:
          "Keep proxy swearing possible as a cruel harbour practice, and add one constraint: the calm holds only while the sworn speaker remains aboard and awake.",
      },
      access: {
        status: "fit",
        evidence:
          "Anyone who learns the phrasing and obtains cured brine-tallow from the Parish Chandlery can light a wick, though chandlers ration clean tallow during winter gales.",
        openQuestions:
          "Do inland peat villages have a weaker cousin of the craft, or does it stop at the tide-line?",
        revisionActions:
          "Establish one clear boundary: beyond the smell of salt water, oath-smoke sinks straight down and dies.",
      },
      progression: {
        status: "na",
        evidence:
          "Marked N/A deliberately: this system models flat folk bargains rather than spell tiers, character levels, or growing personal potency.",
        openQuestions:
          "None; veteran lighthouse keepers burn the same single-wick oaths as deckhands, differing only in nerve and witness choice.",
        revisionActions:
          "Keep mechanical advancement out of the magic notes; express experience through sharper phrasing and trusted witnesses.",
      },
      "world-consequences": {
        status: "needs-revision",
        evidence:
          "The harbour guild taxes cured tallow, yet Admiralty salvage courts and marine insurers still settle wreck claims as though magic had never entered the port.",
        openQuestions:
          "How do harbour magistrates treat lingering oath-smoke over a disputed wreck?",
        revisionActions:
          "Introduce the Admiralty Court's ash-clerk who stamps dying vows onto lead strips before the smoke clears, and make forged witness tallies a hanging offence.",
      },
      "narrative-purpose": {
        status: "fit",
        evidence:
          "Requiring a witness turns every quiet ritual into a social risk and exposes loyalties without handing investigators an easy answer to who sabotaged the beacon.",
        openQuestions:
          "Does the two-minute burn drag during urgent squall scenes at the gaming table?",
        revisionActions:
          "Test one storm-deck crossing in play to check whether shouting an oath above wind feels tense rather than slow.",
      },
      clarity: {
        status: "untested",
        evidence:
          "The core bargain is clear in my notes, but two readers asked whether an enemy can snuff a lit wick before the smoke settles.",
        openQuestions:
          "What happens if seawater, gale wind, or a rival's boot puts out an active wick mid-vow?",
        revisionActions:
          "Add a two-sentence interruption rule (snuffing an active wick voids the calm and leaves both speaker and snuffer salt-blind until high tide) and re-read Chapters 1 to 3.",
      },
    },
    priorities: {
      highestLeverageFixes:
        "1) Repair the Chapter 2 witness contradiction.\n2) Add the aboard-and-awake constraint to proxy oaths.\n3) Write the Admiralty ash-clerk detail and the interrupted-wick rule.",
      acceptedQuirks:
        "Progression remains N/A; deep-sea origins stay unexplained; magic never deals direct combat damage.",
      nextPlaytestCheck:
        "Play or draft one gale-force crossing scene checking whether witness negotiation and snuffing risk keep pace sharp.",
    },
  },
  takeaway:
    "Notice there is no total score: five Fit verdicts do not cancel out three targeted gaps, and Progression sits cleanly at N/A because flat folk bargains are part of the goal.",
};

export interface StatusTally {
  fit: number;
  needsRevision: number;
  untested: number;
  na: number;
  unassessed: number;
}

/**
 * Counts how many dimensions sit in each status without computing a pass score.
 */
export function summarizeAssessmentStatuses(
  draft: MagicWorksheetDraft,
): StatusTally {
  const tally: StatusTally = {
    fit: 0,
    needsRevision: 0,
    untested: 0,
    na: 0,
    unassessed: 0,
  };

  for (const dimension of MAGIC_EVALUATION_DIMENSIONS) {
    const status = draft.dimensions[dimension.id]?.status ?? null;
    if (status === "fit") tally.fit += 1;
    else if (status === "needs-revision") tally.needsRevision += 1;
    else if (status === "untested") tally.untested += 1;
    else if (status === "na") tally.na += 1;
    else tally.unassessed += 1;
  }

  return tally;
}

export function hasWorksheetContent(draft: MagicWorksheetDraft): boolean {
  const { goals, dimensions, priorities } = draft;
  if (
    goals.systemName.trim() ||
    goals.intentMode !== null ||
    goals.genreAndTone.trim() ||
    goals.tableOrStoryGoal.trim() ||
    goals.intendedExperience.trim()
  ) {
    return true;
  }
  if (
    priorities.highestLeverageFixes.trim() ||
    priorities.acceptedQuirks.trim() ||
    priorities.nextPlaytestCheck.trim()
  ) {
    return true;
  }
  return MAGIC_EVALUATION_DIMENSIONS.some((dimension) => {
    const entry = dimensions[dimension.id];
    return (
      entry.status !== null ||
      Boolean(entry.evidence.trim()) ||
      Boolean(entry.openQuestions.trim()) ||
      Boolean(entry.revisionActions.trim())
    );
  });
}

function cleanText(value: string): string {
  return value.replace(/\r\n/g, "\n").trim();
}

function formatStatusLine(selected: DimensionStatus | null): string {
  return DIMENSION_STATUS_OPTIONS.map((option) => {
    const mark = selected === option.id ? "x" : " ";
    return `[${mark}] ${option.label}`;
  }).join("  ");
}

function formatIntentLine(selected: MagicIntentMode | null): string {
  return INTENT_MODE_OPTIONS.map((option) => {
    const mark = selected === option.id ? "x" : " ";
    return `[${mark}] ${option.label}`;
  }).join("  ");
}

function formatBlockField(
  label: string,
  value: string,
  prompt: string,
  includePrompts: boolean,
): string[] {
  const cleaned = cleanText(value);
  if (cleaned) {
    const split = cleaned.split("\n");
    if (split.length === 1) {
      return [`- **${label}:** ${split[0]}`];
    }
    return [`- **${label}:**`, ...split.map((line) => `  ${line}`)];
  }
  if (includePrompts) {
    return [`- **${label}:** _${prompt}_`];
  }
  return [`- **${label}:**`];
}

export interface BuildWorksheetMarkdownOptions {
  /** Include prompt cues for blank fields (useful for templates copied to notes). */
  includePrompts?: boolean;
}

export function buildWorksheetMarkdown(
  draft: MagicWorksheetDraft,
  options: BuildWorksheetMarkdownOptions = {},
): string {
  const includePrompts = options.includePrompts ?? true;
  const systemName = cleanText(draft.goals.systemName).replace(/\s+/g, " ");
  const title = systemName
    ? `Magic System Evaluation Worksheet: ${systemName}`
    : "Magic System Evaluation Worksheet";

  const lines: string[] = [
    `# ${title}`,
    "",
    "> Self-assessment against intended design goals. There is no universal pass score; mark **N/A** where a dimension does not serve your system.",
    "",
    "## Intended Design Goals",
    "",
    `- **System name:** ${systemName || (includePrompts ? "_Working name of your magic system_" : "")}`,
    `- **Design intent:** ${formatIntentLine(draft.goals.intentMode)}`,
    ...formatBlockField(
      "Genre & tone",
      draft.goals.genreAndTone,
      "e.g. atmospheric coastal mystery, tactical dungeon fantasy, bleak folk horror",
      includePrompts,
    ),
    ...formatBlockField(
      "What the magic is meant to do",
      draft.goals.tableOrStoryGoal,
      "What conflicts, play loops, or story themes must this system create or protect?",
      includePrompts,
    ),
    ...formatBlockField(
      "Intended reader or player experience",
      draft.goals.intendedExperience,
      "What should using or witnessing this magic feel like?",
      includePrompts,
    ),
    "",
    "## Ten Evaluation Dimensions",
  ];

  for (const dimension of MAGIC_EVALUATION_DIMENSIONS) {
    const assessment = draft.dimensions[dimension.id];
    lines.push(
      "",
      `### ${dimension.number}. ${dimension.title}`,
      "",
      `*${dimension.coreQuestion}*`,
      "",
      `- **Status (fit against goals):** ${formatStatusLine(assessment.status)}`,
      ...formatBlockField(
        "Evidence",
        assessment.evidence,
        dimension.evidencePrompt,
        includePrompts,
      ),
      ...formatBlockField(
        "Open questions",
        assessment.openQuestions,
        dimension.openQuestionsPrompt,
        includePrompts,
      ),
      ...formatBlockField(
        "Revision actions",
        assessment.revisionActions,
        dimension.revisionPrompt,
        includePrompts,
      ),
    );
  }

  lines.push(
    "",
    "## Revision Priorities",
    "",
    ...formatBlockField(
      "Highest-leverage fixes",
      draft.priorities.highestLeverageFixes,
      "List the 1 to 3 edits that resolve the sharpest contradictions or play gaps.",
      includePrompts,
    ),
    ...formatBlockField(
      "Accepted quirks & deliberate N/A choices",
      draft.priorities.acceptedQuirks,
      "Record anything left mysterious or marked N/A on purpose so later drafts do not over-explain it.",
      includePrompts,
    ),
    ...formatBlockField(
      "Next scene, chapter, or session test",
      draft.priorities.nextPlaytestCheck,
      "Name one concrete scene or table encounter that will test these revisions.",
      includePrompts,
    ),
  );

  return lines.join("\n").trimEnd();
}

const textFieldSchema = z.string().max(4000).catch("");

const dimensionAssessmentSchema = z
  .object({
    status: z.enum(DIMENSION_STATUSES).nullable().catch(null),
    evidence: textFieldSchema,
    openQuestions: textFieldSchema,
    revisionActions: textFieldSchema,
  })
  .catch(() => createEmptyDimensionAssessment());

const worksheetDraftSchema = z.object({
  goals: z.object({
    systemName: textFieldSchema,
    intentMode: z.enum(MAGIC_INTENT_MODES).nullable().catch(null),
    genreAndTone: textFieldSchema,
    tableOrStoryGoal: textFieldSchema,
    intendedExperience: textFieldSchema,
  }),
  dimensions: z.object({
    identity: dimensionAssessmentSchema,
    consistency: dimensionAssessmentSchema,
    limits: dimensionAssessmentSchema,
    cost: dimensionAssessmentSchema,
    exploits: dimensionAssessmentSchema,
    access: dimensionAssessmentSchema,
    progression: dimensionAssessmentSchema,
    "world-consequences": dimensionAssessmentSchema,
    "narrative-purpose": dimensionAssessmentSchema,
    clarity: dimensionAssessmentSchema,
  }),
  priorities: z.object({
    highestLeverageFixes: textFieldSchema,
    acceptedQuirks: textFieldSchema,
    nextPlaytestCheck: textFieldSchema,
  }),
});

export type WorksheetStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

function resolveDefaultStorage(): WorksheetStorage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function parseWorksheetDraft(raw: unknown): MagicWorksheetDraft {
  const blank = createBlankWorksheetDraft();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return blank;
  }
  const input = raw as Record<string, unknown>;
  const rawGoals =
    input.goals &&
    typeof input.goals === "object" &&
    !Array.isArray(input.goals)
      ? input.goals
      : {};
  const rawDimensions =
    input.dimensions &&
    typeof input.dimensions === "object" &&
    !Array.isArray(input.dimensions)
      ? (input.dimensions as Record<string, unknown>)
      : {};
  const rawPriorities =
    input.priorities &&
    typeof input.priorities === "object" &&
    !Array.isArray(input.priorities)
      ? input.priorities
      : {};

  const normalized = {
    goals: { ...blank.goals, ...rawGoals },
    dimensions: Object.fromEntries(
      EVALUATION_DIMENSION_IDS.map((id) => [
        id,
        rawDimensions[id] &&
        typeof rawDimensions[id] === "object" &&
        !Array.isArray(rawDimensions[id])
          ? { ...blank.dimensions[id], ...rawDimensions[id] }
          : blank.dimensions[id],
      ]),
    ),
    priorities: { ...blank.priorities, ...rawPriorities },
  };

  const parsed = worksheetDraftSchema.safeParse(normalized);
  return parsed.success ? parsed.data : blank;
}

export function loadWorksheetDraft(
  storage: WorksheetStorage | undefined = resolveDefaultStorage(),
): MagicWorksheetDraft {
  if (!storage) return createBlankWorksheetDraft();
  try {
    const raw = storage.getItem(WORKSHEET_STORAGE_KEY);
    if (!raw) return createBlankWorksheetDraft();
    return parseWorksheetDraft(JSON.parse(raw));
  } catch {
    return createBlankWorksheetDraft();
  }
}

export function saveWorksheetDraft(
  draft: MagicWorksheetDraft,
  storage: WorksheetStorage | undefined = resolveDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    if (!hasWorksheetContent(draft)) {
      storage.removeItem(WORKSHEET_STORAGE_KEY);
      return true;
    }
    storage.setItem(WORKSHEET_STORAGE_KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearWorksheetDraft(
  storage: WorksheetStorage | undefined = resolveDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(WORKSHEET_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
