/**
 * Cytoscape's internal style parser can be sensitive to complex font-family strings
 * (e.g. comma-separated fallbacks or quotes). This helper sanitizes the string
 * to provide a single, clean font name.
 */
export const sanitizeFontForCytoscape = (fontFamily?: string): string => {
  if (!fontFamily) return "sans-serif";
  // Take the first font in the list, trim extra whitespace and quotes (Cytoscape parser is sensitive)
  const firstFont = fontFamily.split(",")[0].trim().replace(/['"]/g, "");
  return firstFont || "sans-serif";
};
