export interface ImportGuide {
  href: string;
  /** Short line above the title on the import hub. */
  eyebrow: string;
  title: string;
  summary: string;
  ctaText: string;
  icon: string;
}

/**
 * Guides for getting an AI assistant to write an importable file. The import
 * hub and the public search both use this list.
 */
export const IMPORT_GUIDES: ImportGuide[] = [
  {
    href: "/cif-import",
    eyebrow: "Notes to World, With AI",
    title: "CIF World File Guide",
    summary:
      "Have campaign notes in any form? Give ChatGPT, Claude, Gemini or a local model our prompt and it writes a CIF JSON file: characters, places and factions as linked entries, ready to import.",
    ctaText: "Open CIF Guide",
    icon: "icon-[lucide--file-json]",
  },
  {
    href: "/adventure-import",
    eyebrow: "AI-Assisted Adventure Conversion",
    title: "Adventure JSON Conversion Guide",
    summary:
      "Have a PDF or text adventure you legally own? Use our public canonical prompt and static JSON Schema with ChatGPT, Claude, Gemini, or a local model to convert it into Adventure JSON v1.",
    ctaText: "Open Conversion Guide",
    icon: "icon-[lucide--sparkles]",
  },
];
