/** Shared dependency-free source embedded in downloadable scripts. */
export const STABLE_JSON_SOURCE = `function stableJson(value) {
  return JSON.stringify(value, (_key, entry) =>
    entry !== null && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.keys(entry).sort().map((key) => [key, entry[key]]))
      : entry,
  );
}`;

/** Keep both writers atomic and clean up failed temporary writes identically. */
export function atomicWriteSource(
  fileName: string,
  value: string,
  successSource: string,
): string {
  return `const output = path.resolve(${JSON.stringify(fileName)});
const temporary = path.join(path.dirname(output), "." + path.basename(output) + "." + process.pid + "." + Date.now() + ".tmp");
try {
  fs.writeFileSync(temporary, JSON.stringify(${value}, null, 2) + "\\n", { flag: "wx" });
  fs.renameSync(temporary, output);
${successSource}
} catch (error) {
  try { fs.unlinkSync(temporary); } catch { /* Nothing to clean up. */ }
  throw error;
}`;
}
