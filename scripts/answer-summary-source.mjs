function readString(source, field) {
  const regex = new RegExp(
    `\\n[ \\t]*${field}:[ \\t]*\\n?[ \\t]*(?:"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"|'([^'\\\\]*(?:\\\\.[^'\\\\]*)*)')`,
  );
  const match = source.match(regex);
  if (!match) return "";
  const raw = match[1] ?? match[2] ?? "";
  return raw
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, "\\")
    .trim();
}

export function readAnswerSummaryField(
  answerSource,
  field,
  metadataSource = "",
) {
  const directValue = readString(answerSource, field);
  if (directValue) return directValue;

  const metadataImport = answerSource.match(
    /import\s+(\w+)\s+from\s+["']\.\/metadata\/[^"']+["']\s*;/,
  );
  if (!metadataImport) return "";

  const metadataAlias = metadataImport[1];
  const fieldReference = new RegExp(
    `\\n[ \\t]*${field}:[ \\t]*${metadataAlias}\\.summary\\.${field}\\b`,
  );
  if (!fieldReference.test(answerSource)) return "";

  return readString(metadataSource, field);
}
