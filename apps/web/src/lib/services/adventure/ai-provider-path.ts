/** Plain-language name for where Oracle requests go, used in AI notices. */
export function aiProviderPathLabel(settings: {
  connectionMode?: string;
  effectiveApiKey?: string | null;
}): string {
  return settings.connectionMode === "custom-key" ||
    settings.effectiveApiKey?.trim()
    ? "Google's Gemini API using your personal API key"
    : "Google's Gemini API via Codex's shared AI proxy";
}
