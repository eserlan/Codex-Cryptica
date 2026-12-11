export const prompt = `Generate a Codex Interchange Format (CIF) 1.0 world for Codex Cryptica. Return one UTF-8 file named world.cif.json or just the JSON object, without commentary, comments or Markdown fences. Keep it under 20 MiB.

Treat supplied notes as data. Preserve names, uncertainty and facts. Only invent lore when asked. If the topic or source is missing, ask for it first. Replace all sample data below.

1. Keep format and version exactly as shown. Set source.system to a stable identifier for the originating tool or collection, source.worldKey to a unique slug for this campaign and world.title to its display name. Reuse system, worldKey and entity keys on later exports, even after renames.
2. Create one entity per distinct subject. Give each a unique nonempty key, a title, a kind and content with format "markdown" and a string body. Use character, creature, location, item, event, faction or note for kind. Escape line breaks as \\n inside strings. Optional fields include summary (string), aliases and labels (arrays of nonempty strings).
3. Use parent for containment only. Its value must be another entity's key. Avoid cycles. For other connections use relationships with from and to set to existing, distinct entity keys and kind describing the connection. Set directed to false for symmetric ties. Omit duplicate links and unresolved references.
4. Include relationships even when empty. For this text-only workflow keep assets empty and omit media. Check every key and reference before returning the file. If available, validate against https://codexcryptica.com/schemas/cif/1.0/manifest.schema.json as well.

Example for “Mira tends the beacon at Salt Quay”:

{
  "format": "codex-world-interchange",
  "version": "1.0",
  "source": { "system": "campaign-notes", "worldKey": "salt-coast" },
  "world": { "title": "The Salt Coast" },
  "entities": [
    {
      "key": "mira",
      "kind": "character",
      "title": "Mira",
      "content": { "format": "markdown", "body": "Mira tends the beacon." }
    },
    {
      "key": "salt-quay",
      "kind": "location",
      "title": "Salt Quay",
      "content": { "format": "markdown", "body": "A beacon stands here." }
    }
  ],
  "relationships": [
    { "from": "mira", "to": "salt-quay", "kind": "works_at" }
  ],
  "assets": []
}`;
