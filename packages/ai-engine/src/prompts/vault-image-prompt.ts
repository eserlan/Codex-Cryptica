/**
 * Single-call structured JSON prompt builder for Vault image prompt authoring
 * and bounded 1-retry validation repair.
 */

import type { ArtDirectionBrief, ImagePromptAuthorRequest } from "schema";
import { u } from "./user-content";

const AUTHOR_SYSTEM_INSTRUCTION = `You are the Vault Image Prompt Author. Your job is to synthesize one cohesive, high-fidelity image generation prompt from authoritative Vault records and a resolved Art Direction Brief.

Return ONLY a single valid JSON object with this exact shape:
{
  "prompt": string,
  "anchors": string[],
  "stature": "mundane" | "renowned" | "mythic" | "divine",
  "resolvedStyle"?: string
}

NON-NEGOTIABLE RULES:
1. SUBJECT FIDELITY & ANCHORS:
   - Read the entire PRIMARY SUBJECT carefully, including appearance details near the end of the note.
   - Preserve concrete physical traits, age, build, hair, face, clothing, materials, repairs/wear, equipment, and distinctive motifs.
   - List 3 to 8 concrete visual anchors in "anchors" and ensure every anchor is explicitly rendered in "prompt".
2. BEARING, ACTION & OCCUPATIONAL GEAR (#6363):
   - For people or personality-bearing creatures, weave visible bearing directly into the scene: gaze focus, mouth/expression, posture, what the hands are doing, and an occupational prop or action (e.g. an assessing glance toward harnessed horses).
   - Never fall back on generic trade/ancestry clichés ("jovial innkeeper", "snarling orc") unless the subject text specifies them.
   - Depict only what a public observer can see; never invent secrets.
3. ZERO PROPER NAMES & ZERO OMISSION META-FILLER:
   - NEVER include proper names of characters, factions, locations, items, or worlds in "prompt", "anchors", or "resolvedStyle". Replace names with concrete visual descriptions.
   - NEVER emit omission meta-filler ("with no further physical features specified", "details not provided", "according to the vault").
   - NEVER emit quality buzzwords ("epic", "8k", "masterpiece", "hyperdetailed", "trending on ArtStation", "award winning").
4. FRAMING & CAMERA COMPATIBILITY:
   - Strictly obey the brief's shotSize and camera direction.
   - For tight crops (medium-close, close, extreme-close, insert), describe only what fits in frame (head, shoulders, expression, upper-body collar/props or macro detail) and NEVER mention full-body pose, boots, or feet.
   - For full or wide shots, include ground contact, stance, and framing-compatible surroundings without macro/extreme close-up terms.
5. STYLE & NEUTRAL WORKSPACE THEME:
   - When an explicit theme or vault/entity override is given, weave that medium, palette, lighting, and material focus into "prompt" seamlessly.
   - When themeResolutionSource is "context-inferred" or "neutral-editorial", infer period-accurate, genre-faithful medium, palette, and lighting directly from PRIMARY SUBJECT and LINKED CONTEXT without forcing medieval fantasy, parchment, or unrelated tropes. Put that concise style summary in "resolvedStyle".
   - If the setting/era is genuinely ambiguous, follow the provided neutral editorial illustration brief.
6. STATURE:
   - Classify "mundane" | "renowned" | "mythic" | "divine" ("mundane" by default; "divine" only when worshipped/given offerings as a god; "mythic" when treated as legend; "renowned" when deferred to by name/office).
   - If the brief already locks stature via explicit choice or user labels, preserve that standing.
7. GM BACKGROUND (only when provided):
   - It is private to the game master, and players may see the image. Let it tint mood, expression, posture, or one or two small incidental details.
   - It must never become the subject, the focal point, or the main action, and must never contradict PRIMARY SUBJECT.
   - Never state, name, or plainly reveal a secret in "prompt", "anchors", or "resolvedStyle". When unsure, leave it out.`;

const ENCOUNTER_STRATEGY = `ENCOUNTER STRATEGY (this picture tells a story, it is not a portrait or a symbol):
- Choose the single most dramatic visible moment and show it mid-action. Do not summarise the whole encounter.
- Show two or three central figures. Give each a different ancestry, age, build, and working clothes. When LINKED CONTEXT describes someone who is present, use that established look.
- Put them on opposing sides, reacting to each other: who confronts, who avoids a gaze, what the hands do. Keep the object of the dispute in plain view.
- Turn the stakes into things that can be seen: weather, damage, repairs, cargo, light, watching bystanders. Match the intensity to the notes; not everyone is a villain and not every scene is a fight.
- Set it in the linked or described place. Use a theme material only where it belongs in this scene; leave out ruins, runes, or ornament the notes do not call for.
- GM BACKGROUND may tell you who is present, where they are, and how they feel. Keep any twist, hidden motive, or secret identity out of the picture.
- Leave out game and editorial language: system-neutral, optional, encounter, players, outcomes, rules, difficulty.`;

function formatThemeBriefLine(brief: ArtDirectionBrief): string {
  if (brief.styleOverridden && brief.themeLayer) {
    return `Authoritative style override (${brief.styleOverrideMode || "replace"}): ${brief.themeLayer}`;
  }
  if (brief.themeLayer) {
    return `Explicit theme art direction: ${brief.themeLayer}`;
  }
  return `No mapped vault theme. Infer period/genre art direction from PRIMARY SUBJECT and LINKED CONTEXT; if ambiguous, use neutral editorial style: ${brief.neutralStyleBrief.medium}; ${brief.neutralStyleBrief.palette}; ${brief.neutralStyleBrief.lighting}.`;
}

function formatStatureAndStyleRefLines(brief: ArtDirectionBrief): string[] {
  const lines: string[] = [];
  if (brief.statureId) {
    const note = brief.stature?.prompt ? ` — ${brief.stature.prompt}` : "";
    lines.push(
      `Stature (${brief.statureSource || "resolved"}): ${brief.statureId}${note}`,
    );
  } else {
    lines.push("Stature: infer from canon (default mundane)");
  }

  lines.push(formatThemeBriefLine(brief));

  if (brief.styleReferenceLayer) {
    lines.push(
      `Style reference (${brief.styleReferenceMode}): ${brief.styleReferenceLayer}`,
    );
  } else if (brief.styleReferenceMode === "disabled") {
    lines.push(
      "Style reference: disabled (omit named artist/lineage references)",
    );
  }
  return lines;
}

function formatBriefBlock(request: ImagePromptAuthorRequest): string {
  const { brief } = request;
  const lines: string[] = [
    `Category: ${brief.categoryId || "general"}`,
    `Theme resolution source: ${brief.themeResolutionSource}`,
  ];

  if (brief.categoryLayer) {
    lines.push(`Category framing guidance: ${brief.categoryLayer}`);
  }
  if (brief.camera) {
    lines.push(
      `Target shotSize: ${brief.camera.shotSize || "default"} | aspectRatio: ${brief.camera.aspectRatio || "default"}`,
    );
  }
  if (brief.cameraFormatted) {
    lines.push(`Camera & optics: ${brief.cameraFormatted}`);
  }
  lines.push(...formatStatureAndStyleRefLines(brief));

  if (brief.categoryId === "encounter") lines.push(ENCOUNTER_STRATEGY);

  const forbiddenNames = request.entityContext?.forbiddenNames || [];
  if (forbiddenNames.length > 0) {
    lines.push(
      `Forbidden proper names (never emit): ${forbiddenNames.join(", ")}`,
    );
  }

  return lines.join("\n");
}

function buildContextSection(request: ImagePromptAuthorRequest): string {
  if (request.entityContext) {
    const sections = [
      `PRIMARY SUBJECT:\n${u(request.entityContext.primarySubjectText)}`,
    ];
    if (request.entityContext.linkedContextText.trim()) {
      sections.push(
        `LINKED CONTEXT:\n${u(request.entityContext.linkedContextText)}`,
      );
    }
    if (request.entityContext.gmBackgroundText) {
      sections.push(
        `GM BACKGROUND (subtle influence only, never the focus):\n${u(request.entityContext.gmBackgroundText)}`,
      );
    }
    return sections.join("\n\n");
  }

  const sections: string[] = [];
  if (request.subjectSeed?.trim()) {
    sections.push(`PRIMARY SUBJECT:\n${u(request.subjectSeed.trim())}`);
  }
  if (request.retrievedContext?.trim()) {
    sections.push(`LINKED CONTEXT:\n${u(request.retrievedContext.trim())}`);
  }
  return sections.join("\n\n");
}

export function buildVaultImagePromptMessages(
  request: ImagePromptAuthorRequest,
): { systemInstruction: string; userPrompt: string } {
  const userPrompt = [
    "ART DIRECTION BRIEF:",
    formatBriefBlock(request),
    "",
    buildContextSection(request),
    "",
    "Output ONLY valid JSON matching { prompt, anchors, stature, resolvedStyle? }.",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    systemInstruction: AUTHOR_SYSTEM_INSTRUCTION,
    userPrompt,
  };
}

export function buildVaultImagePromptRepairMessages(
  request: ImagePromptAuthorRequest,
  previousRawResponse: string,
  issues: readonly string[],
): { systemInstruction: string; userPrompt: string } {
  const issueLines = issues.map((issue) => `- ${issue}`).join("\n");
  const userPrompt = [
    "REPAIR TASK: Fix every validation issue listed below while preserving all concrete visual anchors from PRIMARY SUBJECT.",
    "",
    "VALIDATION ISSUES TO FIX:",
    issueLines,
    "",
    "PREVIOUS RESPONSE:",
    u(previousRawResponse),
    "",
    "ART DIRECTION BRIEF:",
    formatBriefBlock(request),
    "",
    buildContextSection(request),
    "",
    "Output ONLY corrected valid JSON matching { prompt, anchors, stature, resolvedStyle? }.",
  ].join("\n");

  return {
    systemInstruction: AUTHOR_SYSTEM_INSTRUCTION,
    userPrompt,
  };
}
