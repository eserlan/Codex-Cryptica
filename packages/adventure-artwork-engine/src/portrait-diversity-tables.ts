import {
  genreStyleBucket,
  type GenreStyleBucket,
} from "../../schema/src/npc-portrait-identity";
export { genreStyleBucket, type GenreStyleBucket };

export interface PortraitAxisOption<TPrompt = string> {
  readonly id: string;
  readonly label: string;
  readonly prompt: TPrompt;
}

export interface PortraitPoseOption extends PortraitAxisOption<
  Record<GenreStyleBucket, string>
> {
  readonly interiorOnly?: boolean;
  readonly incompatibleFramings?: readonly string[];
}

export interface PortraitLightingOption extends PortraitAxisOption<
  Record<GenreStyleBucket, string>
> {
  readonly dayCompatible?: boolean;
  readonly nightCompatible?: boolean;
  readonly interiorOnly?: boolean;
  readonly exteriorOnly?: boolean;
}

export const PORTRAIT_POSES: readonly PortraitPoseOption[] = [
  {
    id: "seated-command",
    label: "Seated command",
    interiorOnly: true,
    incompatibleFramings: ["close-up"],
    prompt: {
      tech: "seated behind an executive desk with hands clasped",
      historical: "seated at a carved timber table with hands clasped",
    },
  },
  {
    id: "leaning-negotiation",
    label: "Leaning negotiation",
    prompt: {
      tech: "leaning forward mid-negotiation across a briefing surface",
      historical: "leaning forward mid-negotiation across a wooden counter",
    },
  },
  {
    id: "hunched-study",
    label: "Hunched study",
    incompatibleFramings: ["close-up"],
    prompt: {
      tech: "hunched intently over a glowing portable terminal",
      historical: "hunched intently over an open ledger or tome",
    },
  },
  {
    id: "preparing-craft",
    label: "Preparing gear",
    incompatibleFramings: ["close-up"],
    prompt: {
      tech: "preparing diagnostic instruments and field equipment",
      historical: "preparing tools, remedies, or field supplies by hand",
    },
  },
  {
    id: "imposing-stance",
    label: "Imposing stance",
    incompatibleFramings: ["close-up"],
    prompt: {
      tech: "standing squarely with arms crossed in a grounded silhouette",
      historical: "standing squarely with arms crossed in an imposing stance",
    },
  },
  {
    id: "side-tinkering",
    label: "Side work",
    incompatibleFramings: ["close-up"],
    prompt: {
      tech: "working on exposed machinery at a bench, angled toward the viewer",
      historical: "working on craft gear at a bench, angled toward the viewer",
    },
  },
  {
    id: "mid-stride",
    label: "Mid-stride",
    incompatibleFramings: ["close-up"],
    prompt: {
      tech: "striding purposefully forward in mid-motion",
      historical: "striding purposefully forward in mid-motion",
    },
  },
  {
    id: "glancing-over-shoulder",
    label: "Over-shoulder glance",
    prompt: {
      tech: "turned partially away while glancing back over one shoulder toward the viewer",
      historical:
        "turned partially away while glancing back over one shoulder toward the viewer",
    },
  },
  {
    id: "watchful-perch",
    label: "Watchful lean",
    prompt: {
      tech: "leaning lightly against a structural support while scanning the room",
      historical: "leaning casually against a nearby post while keeping watch",
    },
  },
  {
    id: "gesturing-address",
    label: "Gesturing mid-speech",
    prompt: {
      tech: "caught mid-sentence with one hand raised in emphasis",
      historical: "caught mid-sentence with an expressive hand gesture",
    },
  },
  {
    id: "crouched-inspecting",
    label: "Crouched inspection",
    incompatibleFramings: ["close-up", "medium-close"],
    prompt: {
      tech: "crouching low to inspect hardware or ground-level details",
      historical: "crouching low to inspect tracks or ground-level clues",
    },
  },
  {
    id: "arms-behind-back",
    label: "Hands behind back",
    incompatibleFramings: ["close-up"],
    prompt: {
      tech: "standing upright with hands clasped neatly behind the back",
      historical: "standing upright with hands clasped behind the back",
    },
  },
] as const;

export const PORTRAIT_FRAMINGS: readonly PortraitAxisOption[] = [
  {
    id: "close-up",
    label: "Close-up",
    prompt: "tight close-up head-and-shoulders framing",
  },
  {
    id: "medium-close",
    label: "Medium close-up",
    prompt: "medium close-up chest-up framing",
  },
  {
    id: "waist-up",
    label: "Waist-up",
    prompt: "waist-up half-body framing",
  },
  {
    id: "three-quarter",
    label: "Three-quarter",
    prompt: "three-quarter length framing from knees up",
  },
  {
    id: "environmental-medium",
    label: "Environmental",
    prompt:
      "environmental three-quarter framing showing immediate surroundings",
  },
  {
    id: "full-figure",
    label: "Full figure",
    prompt:
      "full-length vertical portrait framing with clear character silhouette",
  },
] as const;

export const PORTRAIT_CAMERA_ANGLES: readonly PortraitAxisOption[] = [
  {
    id: "eye-level",
    label: "Eye-level",
    prompt: "eye-level camera angle",
  },
  {
    id: "low-angle",
    label: "Low angle",
    prompt: "subtle low-angle perspective looking slightly upward",
  },
  {
    id: "high-angle",
    label: "High angle",
    prompt: "subtle high-angle perspective looking slightly downward",
  },
  {
    id: "three-quarter-angle",
    label: "Three-quarter angle",
    prompt: "three-quarter perspective turned toward the viewer",
  },
  {
    id: "front-facing",
    label: "Front-facing",
    prompt: "front-facing portrait oriented toward the viewer",
  },
] as const;

export const PORTRAIT_EXPRESSIONS: readonly PortraitAxisOption[] = [
  {
    id: "focused-calm",
    label: "Focused",
    prompt: "focused, composed expression",
  },
  {
    id: "wry-smile",
    label: "Wry smile",
    prompt: "knowing wry half-smile",
  },
  {
    id: "guarded-suspicious",
    label: "Guarded",
    prompt: "guarded, wary gaze",
  },
  {
    id: "warm-welcoming",
    label: "Warm",
    prompt: "warm, approachable expression",
  },
  {
    id: "weary-steely",
    label: "Weary & resolute",
    prompt: "weary yet resolute expression",
  },
  {
    id: "amused-curious",
    label: "Amused",
    prompt: "curious, subtly amused expression",
  },
  {
    id: "intense-determined",
    label: "Intense",
    prompt: "intense, determined expression",
  },
  {
    id: "cold-appraising",
    label: "Cold",
    prompt: "cold, appraising stare with a closed, unsmiling mouth",
  },
] as const;

export const PORTRAIT_AGES: readonly PortraitAxisOption[] = [
  {
    id: "child",
    label: "Child",
    prompt: "child",
  },
  {
    id: "teen",
    label: "Teen",
    prompt: "teenager",
  },
  {
    id: "young",
    label: "Young adult",
    prompt: "young adult",
  },
  {
    id: "adult",
    label: "Adult",
    prompt: "adult in their thirties",
  },
  {
    id: "middle-aged",
    label: "Middle-aged",
    prompt: "weathered middle-aged adult",
  },
  {
    id: "aged",
    label: "Aged",
    prompt: "older silver-haired figure",
  },
] as const;

export const PORTRAIT_PHYSIQUES: readonly PortraitAxisOption[] = [
  {
    id: "lean-wiry",
    label: "Lean",
    prompt: "lean, wiry build",
  },
  {
    id: "broad-stocky",
    label: "Broad-stocky",
    prompt: "broad-shouldered, sturdy build",
  },
  {
    id: "athletic",
    label: "Athletic",
    prompt: "athletic, agile build",
  },
  {
    id: "heavy-set",
    label: "Heavy-set",
    prompt: "heavy-set, solid build",
  },
  {
    id: "average-build",
    label: "Average",
    prompt: "unremarkable everyday build",
  },
] as const;

export const PORTRAIT_GENDER_PRESENTATIONS: readonly PortraitAxisOption[] = [
  {
    id: "female",
    label: "Female",
    prompt: "female presentation",
  },
  {
    id: "male",
    label: "Male",
    prompt: "male presentation",
  },
  {
    id: "androgynous",
    label: "Androgynous",
    prompt: "androgynous presentation",
  },
] as const;

export const PORTRAIT_LIGHTING_MOODS: readonly PortraitLightingOption[] = [
  {
    id: "underlit-glow",
    label: "Underlit glow",
    dayCompatible: false,
    nightCompatible: true,
    prompt: {
      tech: "illuminated from below by cool screen glow",
      historical: "illuminated from below by warm lantern or brazier glow",
    },
  },
  {
    id: "rim-lit",
    label: "Rim-lit",
    dayCompatible: true,
    nightCompatible: true,
    prompt: {
      tech: "crisp cool rim lighting carving out the silhouette",
      historical: "crisp rim lighting carving out the silhouette",
    },
  },
  {
    id: "high-contrast",
    label: "High contrast",
    dayCompatible: false,
    nightCompatible: true,
    prompt: {
      tech: "high-contrast chiaroscuro lighting with deep shadows",
      historical: "high-contrast chiaroscuro lighting with deep shadows",
    },
  },
  {
    id: "overcast-soft",
    label: "Overcast soft",
    dayCompatible: true,
    nightCompatible: false,
    exteriorOnly: true,
    prompt: {
      tech: "soft diffused overcast daylight",
      historical: "soft diffused overcast daylight",
    },
  },
  {
    id: "warm-ambient",
    label: "Warm ambient",
    dayCompatible: true,
    nightCompatible: true,
    interiorOnly: true,
    prompt: {
      tech: "warm interior ambient tungsten lighting",
      historical: "warm candlelight and hearthside amber glow",
    },
  },
  {
    id: "moody-backlit",
    label: "Moody backlit",
    dayCompatible: true,
    nightCompatible: true,
    prompt: {
      tech: "atmospheric backlighting with soft haze",
      historical: "atmospheric backlighting with gentle mist",
    },
  },
] as const;
