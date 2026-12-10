import type { MagicEvaluation } from "./model";

/**
 * Original British-English worked example distinct from Ash-Weaving,
 * Harbour Cords, Kiln-Glass Sigils, and Salt-Wick Oaths.
 */
export const WORKED_EXAMPLE_MAGIC_EVALUATION: MagicEvaluation = {
  version: 1,
  profile: {
    name: "Copper-Thorn Grafting",
    intent: "hybrid",
    genreTone: "Low-fantasy fenland intrigue & survival",
    premiseAndRules:
      "Grafters bind splinters of living marsh blackthorn wrapped in hammered copper wire beneath the skin of wood, stone, or willing hands. While fed with clean rainwater and copper oxide, a pair of grafts forms one narrow sympathetic link across up to a league: paired locks bolt together, a customs bailiff's wrist vibrates near forged coin, or a barge keel repels leeches and rot. Beyond parish craft, elder bog-oaks beneath drowned abbeys accept unmeasured grafts that answer in dreams and marsh blight rather than guild rules.",
    storyOrTableGoal:
      "Give smugglers, customs officers, and player characters practical, physical craft with clear trade-offs in town, while keeping the flooded abbey roots eerie, perilous, and impossible to turn into safe industrial tools.",
  },
  dimensions: {
    identity: {
      status: "fit",
      evidence:
        "Wire-and-thorn surgery, verdigris staining beneath the fingernails, and a low metallic hum near running water make every graft unmistakable at the table.",
      openQuestions: "",
      revisionAction: "",
      acceptedQuirk:
        "Surgical healing downtime keeps grafting deliberate and visceral rather than quick spellcasting.",
    },
    consistency: {
      status: "fit",
      evidence:
        "Parish pairs transmit only simple binary triggers (tension, heat, or weight), whereas abbey-root bargains remain strictly tied to dream omens and blight.",
      openQuestions: "",
      revisionAction: "",
      acceptedQuirk: "",
    },
    limits: {
      status: "needs-revision",
      evidence:
        "Sympathetic pairs lose signal beyond a league and snap permanently if the copper wire corrodes through.",
      openQuestions:
        "Can an opponent sever a hostile pair from afar, or jam the signal across a salt marsh?",
      revisionAction:
        "Cap active pairs per host at three and add a clear signal-jamming rule in salt water or iron cages.",
      acceptedQuirk: "",
    },
    cost: {
      status: "fit",
      evidence:
        "Every graft requires daily clean rainwater, stiffens the host joint with green oxide over months, and betrays the wearer to quiet iron-scale customs checks.",
      openQuestions: "",
      revisionAction: "",
      acceptedQuirk: "",
    },
    exploits: {
      status: "needs-revision",
      evidence:
        "Smugglers already graft paired splinters into ledger clasps and boot heels to detect tampering.",
      openQuestions:
        "Could a wealthy merchant guild daisy-chain paired bolts every league to build an instant telegraph across the realm?",
      revisionAction:
        "Rule that relayed vibrations lose fidelity after a single hand-off so chains decay into unreadable static.",
      acceptedQuirk: "",
    },
    access: {
      status: "fit",
      evidence:
        "Safe grafting demands guild-stamped copper wire, sterile bone needles, and blackthorn harvested during winter frost; back-alley grafts risk marsh-rot fever.",
      openQuestions: "",
      revisionAction: "",
      acceptedQuirk: "",
    },
    progression: {
      status: "na",
      evidence:
        "Marked N/A because advancement tracks guild trust and unusual sympathetic pairings rather than tiered spellcaster levels.",
      openQuestions: "",
      revisionAction: "",
      acceptedQuirk:
        "Deliberate N/A: veteran grafters do not gain bigger effects, only riskier and more politically sensitive pairs.",
    },
    "world-consequences": {
      status: "fit",
      evidence:
        "Toll bridges maintain salt-brine sluices to corrode contraband grafts, and excise houses lock rainwater cisterns during summer droughts.",
      openQuestions: "",
      revisionAction: "",
      acceptedQuirk: "",
    },
    "narrative-purpose": {
      status: "untested",
      evidence:
        "Street-level customs tension works well on paper; the drowned-abbey root network is only sketched in campaign notes.",
      openQuestions:
        "Has an abbey-root dream bargain actually complicated a clean smuggling job in play yet?",
      revisionAction:
        "Playtest one toll-bridge inspection alongside one abbey-root omen during Session 2.",
      acceptedQuirk: "",
    },
    clarity: {
      status: "fit",
      evidence:
        "Players receive a half-page Guild Graft Card separating reliable parish pairs (known craft) from abbey-root bargains (uncertain omens).",
      openQuestions: "",
      revisionAction: "",
      acceptedQuirk: "",
    },
  },
  priorityOrder: [
    "exploits",
    "limits",
    "narrative-purpose",
    "identity",
    "consistency",
    "cost",
    "access",
    "progression",
    "world-consequences",
    "clarity",
  ],
  pinnedPriorities: ["narrative-purpose"],
};
