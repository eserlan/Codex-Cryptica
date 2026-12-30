# Codex Interchange Format (CIF)

**Status:** Implemented

**Versions:** 1.1 (current) and 1.0

**Audience:** tool authors, migration-script authors, and people preparing a world for Codex Cryptica

Codex Interchange Format (CIF) is a portable format for moving a world and its
relationships into Codex Cryptica. It is designed to be easy to generate,
inspect, validate, and migrate from other worldbuilding tools.

> CIF import is live: a `.cif.json` or `.cif.zip` package can be uploaded
> through the importer, no AI key required. Text-only packages shipped in
> phase 1 (#1735) and ZIP packages with image assets in phase 2 (#1760).
> Documents in other formats still go through the separate analysis flow.

## Goals

- Preserve a world as entities, relationships, and assets without relying on
  Codex Cryptica's internal IDs or storage layout.
- Use Markdown for prose so exported content remains readable outside any one
  application.
- Retain source provenance to support repeat imports, updates, and clear
  conflict review.
- Allow source-specific data to survive a migration without making every
  importer understand it.
- Keep the core format small. Advanced features belong in optional modules,
  not in the first version of every importer.

## Package forms

Use one of these package forms:

| Form        | Use when                                                | Contents                                    |
| ----------- | ------------------------------------------------------- | ------------------------------------------- |
| `.cif.json` | The world has no local binary files.                    | One UTF-8 JSON document.                    |
| `.cif.zip`  | The world includes images, audio, maps, or other files. | `manifest.json` and an `assets/` directory. |

The JSON object described below is the package manifest. A text-only package
may use it directly as its `.cif.json` file. In a ZIP package it is stored as
`manifest.json`.

## Core manifest

Every manifest has this shape:

```json
{
  "format": "codex-world-interchange",
  "version": "1.1",
  "source": {},
  "world": {},
  "entities": [],
  "relationships": [],
  "assets": []
}
```

`format` must be exactly `codex-world-interchange`. `version` identifies the
format version, not the version of the program that generated the file.

### Versions

| Version | Use when                                                                    |
| ------- | --------------------------------------------------------------------------- |
| 1.1     | Always, for new packages. It can carry GM-only text and hidden records.     |
| 1.0     | You already produce it. It still imports, but it has no place for a secret. |

The two versions treat `content.body` differently. In 1.0 it goes to the
entry's GM Notes and only `summary` is public. In 1.1 both are public, and only
`gmOnlyLore` goes to the GM Notes. Move secrets out of `content` before you
change a package from 1.0 to 1.1.

A published version doesn't change. New fields, such as richer artwork, need a
new version number, because an importer refuses a 1.1 package with fields it
doesn't know.

## Machine-readable schema

The structural contracts are published as JSON Schema 2020-12 documents:

- [CIF 1.1 manifest schema](../schemas/cif/1.1/manifest.schema.json), also at
  <https://codexcryptica.com/schemas/cif/1.1/manifest.schema.json>
- [Example companion with GM-only text and hidden records](../schemas/cif/1.1/examples/companion.cif.json)
- [Invalid example: unknown visibility](../schemas/cif/1.1/examples/invalid-unknown-visibility.cif.json)
- [CIF 1.0 manifest schema](../schemas/cif/1.0/manifest.schema.json)
- [Valid text-only example](../schemas/cif/1.0/examples/valid-text-only.cif.json)
- [Invalid example: missing an entity title](../schemas/cif/1.0/examples/invalid-missing-entity-title.cif.json)

Tool authors should validate generated manifests against this schema before
writing a package. The schema validates the JSON shape, required fields,
Markdown-only content, and inline constraints such as non-empty keys and a
64-character SHA-256 digest.

Some package rules require validation beyond JSON Schema. An importer must
also check that entity and asset keys are unique; every parent, relationship,
and media reference resolves; and ZIP asset files have safe paths, exist in
the archive, and match their declared digests. These checks are intentionally
part of the importer's package validation rather than the schema.

### Source

The `source` object describes where this package came from. It is required so
an importer can recognize a later export of the same source world.

```json
{
  "system": "example-world-tool",
  "worldKey": "shattered-coast",
  "exportedAt": "2026-07-16T12:00:00Z"
}
```

- `system` is a stable identifier for the producing tool or script.
- `worldKey` is the producer's stable ID for this world, if it has one.
- `exportedAt` is an ISO 8601 timestamp.

Producers may add a `name`, `version`, or other non-sensitive context here.
Never put API keys, account tokens, or private file-system paths in a CIF
package.

### World

The `world` object holds information about the overall setting.

```json
{
  "title": "The Shattered Coast",
  "description": "A nautical fantasy campaign.",
  "labels": ["fantasy", "campaign"]
}
```

`title` is required. `description` and `labels` are optional. CIF uses the
term **labels** consistently; do not emit `tags` as a separate public concept.

## Entities

An entity is a person, place, faction, event, item, document, creature, or any
other piece of world knowledge. Every entity needs a package-local `key`.

```json
{
  "key": "characters/captain-lyra",
  "kind": "character",
  "title": "Captain Lyra Venn",
  "summary": "A privateer with a debt to the crown.",
  "content": {
    "format": "markdown",
    "body": "## Appearance\n\nLyra wears a weathered blue coat."
  },
  "labels": ["pirates", "captains"],
  "aliases": ["Lyra", "The Storm Wren"],
  "media": [{ "assetKey": "art/lyra.png", "role": "portrait" }],
  "source": {
    "id": "npc-42",
    "url": "https://example.invalid/npcs/42"
  }
}
```

### Entity rules

- `key` is required and must be unique within the package. Use a stable,
  readable identifier such as `characters/captain-lyra`; do not use a random
  destination UUID.
- `kind` is required. Common values include `character`, `location`, `faction`,
  `event`, `item`, `creature`, `document`, and `note`. A producing tool may use
  another meaningful value; an importer can map unknown kinds to a configured
  Codex Cryptica category and report that decision.
- `title` is required and should be a human-readable name.
- `summary` is an optional short plain-text description. It is public.
- `content.format` must be `markdown`. Put the full long-form text in
  `content.body`. It is public in CIF 1.1 (see [Versions](#versions) for 1.0).
- `gmOnlyLore` and `visibility` are optional and need CIF 1.1. See
  [Private content](#private-content).
- `labels` and `aliases` are optional arrays of non-empty strings.
- `source.id` is the entity's stable ID in the producing system, if available.
  It is not a Codex Cryptica ID.

The optional `parent` field expresses a structural hierarchy and refers to
another entity key:

```json
{ "key": "places/salt-harbor/docks", "parent": "places/salt-harbor" }
```

Use a relationship, not `parent`, when the meaning is narrative or semantic
(for example, a faction controlling a city).

### Dates

Dates are optional and intentionally allow incomplete fictional dates:

```json
{
  "dates": {
    "start": { "value": "1142", "precision": "year" },
    "end": { "value": "1143-07-18", "precision": "day" }
  }
}
```

Valid precisions are `year`, `month`, and `day`. A custom calendar
can be represented in an extension until a dedicated calendar module exists.

## Relationships

Relationships form the world graph. They refer to entities by package-local
keys, never by titles.

```json
{
  "key": "lyra-serves-crown-navy",
  "from": "characters/captain-lyra",
  "to": "factions/crown-navy",
  "kind": "serves",
  "label": "Privateer charter",
  "directed": true,
  "source": { "id": "relation-17" }
}
```

- `from`, `to`, and `kind` are required.
- Both endpoints must refer to existing entity keys.
- `directed` defaults to `true`. Set it to `false` for symmetric relationships
  such as `spouse_of` or `sibling_of`.
- `label` is optional explanatory text. Keep the machine-readable relationship
  in `kind`; do not encode it only in `label`.
- Relationship `key`s are optional but strongly recommended for repeatable
  updates and useful error reports.

## Private content

CIF 1.1 can hold what the GM knows and the players don't:

```json
{
  "key": "people/hesper-vane",
  "kind": "character",
  "title": "Hesper Vane",
  "content": { "format": "markdown", "body": "Hesper keeps the inn." },
  "gmOnlyLore": { "format": "markdown", "body": "Hesper stole the bell." },
  "visibility": "visible"
}
```

| Field                     | Values                         | When it is left out                                        |
| ------------------------- | ------------------------------ | ---------------------------------------------------------- |
| `entity.gmOnlyLore`       | `{ format: "markdown", body }` | New entry: no GM Notes. Existing entry: notes are kept.    |
| `entity.visibility`       | `visible` or `hidden`          | New entry: the vault's default. Existing entry: unchanged. |
| `relationship.visibility` | `visible` or `hidden`          | New link: shown. Existing link: unchanged.                 |

- An empty `gmOnlyLore.body` asks to clear the GM Notes.
- Visibility is not inherited. Mark each child of a hidden parent.
- A `hidden` label still hides an entry marked `visible`. An entry marked
  `visible` also stays hidden in a vault that hides entries by default.
- Titles, summaries, aliases, labels and `content` of a visible entry are
  public. Don't mention a secret there.
- When an update would reveal an entry or link, or replace or clear GM Notes,
  the importer asks the GM to confirm each change. Unconfirmed changes are left
  out and listed in the report.
- CIF 1.0 has no private fields. A 1.0 package that uses `gmOnlyLore`,
  `visibility` or `hidden` on an entity or relationship is refused, because
  importing it would show the secret.
- An unknown field or value in a 1.1 package is refused. Producer data belongs
  under `extensions`. Don't put secrets there.

**A CIF package is not encrypted.** Visibility controls what players see in
Codex Cryptica. Anyone who has the file can read all of it, so send it to GMs
only.

## Assets and media

Assets are first-class package records. In a ZIP package, `path` is relative to
the package root and must stay inside `assets/`.

```json
{
  "key": "art/lyra.png",
  "path": "assets/lyra.png",
  "mediaType": "image/png",
  "sha256": "<hex-encoded SHA-256 digest>",
  "title": "Portrait of Captain Lyra"
}
```

An entity attaches an asset through its `media` array:

```json
{ "assetKey": "art/lyra.png", "role": "portrait" }
```

Useful media roles include `portrait`, `cover`, `map`, `illustration`, and
`attachment`. The asset `key` must be unique, and every `assetKey` must resolve
to an asset in the same package.

For a `.cif.json` package, use only publicly accessible URLs in an optional
`url` field. Do not embed base64 file data in the manifest.

## Extensions

Source-specific information may be retained under `extensions` at the world,
entity, relationship, or asset level:

```json
{
  "extensions": {
    "world-anvil": {
      "articleId": "12345",
      "template": "character"
    }
  }
}
```

Use a stable, producer-owned namespace as the property name. Consumers that do
not recognize an extension must ignore it safely and report it as preserved or
unsupported; they must not reject an otherwise valid core package.

## Complete example

```json
{
  "format": "codex-world-interchange",
  "version": "1.1",
  "source": {
    "system": "example-export-script",
    "worldKey": "shattered-coast",
    "exportedAt": "2026-07-16T12:00:00Z"
  },
  "world": {
    "title": "The Shattered Coast",
    "labels": ["fantasy", "campaign"]
  },
  "entities": [
    {
      "key": "characters/captain-lyra",
      "kind": "character",
      "title": "Captain Lyra Venn",
      "summary": "A privateer with a debt to the crown.",
      "content": {
        "format": "markdown",
        "body": "## Appearance\n\nLyra wears a weathered blue coat."
      },
      "labels": ["pirates"],
      "media": [{ "assetKey": "art/lyra.png", "role": "portrait" }],
      "source": { "id": "npc-42" }
    },
    {
      "key": "factions/crown-navy",
      "kind": "faction",
      "title": "The Crown Navy",
      "content": { "format": "markdown", "body": "The royal fleet." }
    }
  ],
  "relationships": [
    {
      "key": "lyra-serves-crown-navy",
      "from": "characters/captain-lyra",
      "to": "factions/crown-navy",
      "kind": "serves",
      "label": "Privateer charter",
      "directed": true
    }
  ],
  "assets": [
    {
      "key": "art/lyra.png",
      "path": "assets/lyra.png",
      "mediaType": "image/png",
      "sha256": "<hex-encoded SHA-256 digest>"
    }
  ]
}
```

## Validation checklist

Before distributing a package, validate that:

- The manifest is valid UTF-8 JSON, names its CIF version, and passes that
  version's published JSON Schema.
- Every entity key and asset key is unique.
- Every relationship endpoint and parent reference resolves to an entity.
- Every entity media reference resolves to an asset.
- Every ZIP asset path is relative, stays under `assets/`, and matches its
  declared SHA-256 digest.
- Required titles, keys, kinds, and Markdown content are present.
- No credentials or user-specific private paths are included in provenance or
  extensions.
- GM secrets appear only in `gmOnlyLore` or on hidden entities and
  relationships.

## Import behavior in Codex Cryptica

When CIF support is implemented, Codex Cryptica should validate the complete
package before writing to a vault, show a review step for entity matches and
kind mappings, then create entities before connections and assets. A failed or
unmapped record should produce a clear report without silently discarding the
rest of the package.

The current internal importer already has analogous concepts—entity drafts,
relationship drafts, source references, review decisions, and an import
report. CIF is deliberately separate from that internal representation so
external authors do not need to depend on vault implementation details.
