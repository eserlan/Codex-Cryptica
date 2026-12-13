# Public generator artwork coverage

The common session observes the final current explicit result. Each generator has a local loader and an AI handler. The AI column describes the handler path when AI is available. Streaming previews and stage updates never count. The random page and auxiliary tools sharing the layout have no observation hook. Opening a saved result, following a link, generating a seed, retrying AI or editing a section does not count. An intentional new generation can count again.

| Route                        | Local | AI        | Decision | Evidence or exclusion                                                                            |
| ---------------------------- | ----- | --------- | -------- | ------------------------------------------------------------------------------------------------ |
| npc                          | Final | Streaming | Assess   | NPC from theme, role, ancestry, role labels and model visual cues                                |
| settlement                   | Final | Streaming | Assess   | Place from settlement genre, size, environment and model visual cues                             |
| magic-item                   | Final | Streaming | Skip     | Object art has no catalogue subject type                                                         |
| minor-magic-item             | Final | Streaming | Skip     | Object art has no catalogue subject type                                                         |
| artifact-generator           | Final | Streaming | Skip     | Object art has no catalogue subject type                                                         |
| faction                      | Final | Streaming | Skip     | Group identity. Named leaders and bases in prose are incidental                                  |
| faction-roster               | Final | Streaming | Skip     | Member roles are flattened into Markdown before completion                                       |
| quest                        | Final | Streaming | Skip     | Hook or puzzle. No primary visual record                                                         |
| rumour                       | Final | Streaming | Skip     | Hook or puzzle. No primary visual record                                                         |
| puzzle                       | Final | Streaming | Skip     | Hook or puzzle. No primary visual record                                                         |
| item                         | Final | Streaming | Skip     | Object art has no catalogue subject type                                                         |
| tavern                       | Final | Streaming | Assess   | Fantasy tavern from the fixed venue route and model visual cues                                  |
| social-hub                   | Final | Streaming | Assess   | Place from venue type, genre and model visual cues                                               |
| kingdom                      | Final | Streaming | Skip     | Polity or world. No individual settlement record                                                 |
| nation                       | Final | Streaming | Skip     | Polity or world. No individual settlement record                                                 |
| vampire-clan                 | Final | Streaming | Skip     | Group identity. Named leaders and bases in prose are incidental                                  |
| nomad-clan                   | Final | Streaming | Skip     | Group identity. Named leaders and bases in prose are incidental                                  |
| dark-fantasy-faction         | Final | Streaming | Skip     | Group identity. Named leaders and bases in prose are incidental                                  |
| urban-fantasy-faction        | Final | Streaming | Skip     | Group identity. Named leaders and bases in prose are incidental                                  |
| names                        | Final | Streaming | Skip     | Names alone give no roles or appearance, including quick names                                   |
| fantasy-names                | Final | Streaming | Skip     | Names alone give no roles or appearance, including quick names                                   |
| dnd-npc                      | Final | Streaming | Assess   | NPC from fixed fantasy, race, role and model visual cues                                         |
| pantheon-generator           | Final | Streaming | Skip     | Deity records have no supported portrait type or structured mortal role                          |
| god-generator                | Final | Streaming | Skip     | Deity records have no supported portrait type or structured mortal role                          |
| ship-generator               | Final | Streaming | Assess   | Traversable starship for explicit science-fiction ship genres and model visual cues              |
| language-generator           | Final | Final     | Skip     | Language, publication or rules. No visual subject                                                |
| news-sheet-generator         | Final | Streaming | Skip     | Language, publication or rules. No visual subject                                                |
| dungeon-generator            | Final | Staged    | Assess   | Place from dungeon genre, purpose (including temples and natural caves) and model visual cues    |
| adventure-generator          | Final | Staged    | Skip     | Scenario cast and sites are rendered into text. No final structured cast                         |
| adventure-idea-generator     | Final | Staged    | Skip     | Scenario cast and sites are rendered into text. No final structured cast                         |
| one-shot-adventure-generator | Final | Staged    | Assess   | Principal cast roles from the final oneShot NPC list and selected genre                          |
| plot-twist-generator         | Final | Streaming | Skip     | Hook or puzzle. No primary visual record                                                         |
| bbeg-generator               | Final | Staged    | Assess   | NPC from the generation genre and villain archetype                                              |
| comic-book-event-generator   | Final | Streaming | Skip     | Event or backstory. No final structured protagonist role                                         |
| origin-generator             | Final | Streaming | Skip     | Event or backstory. No final structured protagonist role                                         |
| villain-scheme-generator     | Final | Streaming | Skip     | Hook or puzzle. No primary visual record                                                         |
| world                        | Final | Streaming | Skip     | Polity or world. No individual settlement record                                                 |
| council-vote                 | Final | Staged    | Skip     | Event. Participants and targets appear in prose                                                  |
| secret-society               | Final | Streaming | Skip     | Group identity. Named leaders and bases in prose are incidental                                  |
| star-system                  | Final | Streaming | Skip     | Bodies and star patterns have no supported subject type                                          |
| constellation                | Final | Streaming | Skip     | Bodies and star patterns have no supported subject type                                          |
| alien-race                   | Final | Streaming | Skip     | Species design provides no individual creature anchor                                            |
| creature                     | Final | Streaming | Assess   | Monster from creature genre, category, size and model visual cues, requiring a species or family |
| encounter                    | Final | Streaming | Skip     | Encounter text lacks a primary structured creature                                               |
| heist                        | Final | Staged    | Skip     | Event. Participants and targets appear in prose                                                  |
| holiday                      | Final | Final     | Skip     | Calendar observances lack visual identities                                                      |
| personality                  | Final | Streaming | Skip     | Personality traits and role hints cannot establish a portrait                                    |
| tome                         | Final | Staged    | Skip     | Object art has no catalogue subject type                                                         |
| point-crawl                  | Final | Staged    | Skip     | Node roles describe topology. Site names and summaries are prose                                 |
| business                     | Final | Staged    | Assess   | Premises type and leader role from the completed business document, using the business genre     |
| mystery-investigation        | Final | Staged    | Skip     | Graph roles describe investigation structure, without reviewed portrait or setting cues          |
| magic-system                 | Final | Final     | Skip     | Language, publication or rules. No visual subject                                                |
| random                       | —     | —         | Skip     | Dispatch only. Count only a subsequent explicit run at the destination                           |

## Evidence and genre

Single subjects can also use exact reviewed result labels. Names, prose and partial word matches cannot supply evidence. For routes with a public illustration, verify the selected ID locally against the safe projection. Skip disagreements. For structured subjects without a dedicated image, evaluate against the same catalogue independently of image delivery. A silhouette supplies no catalogue ID.

- Fantasy includes classic, dark, high and urban fantasy. Modern and modern conspiracy use contemporary. Horror includes cosmic horror and gothic noir. Sci-fi includes science fiction and the reviewed space opera options.
- Cyberpunk and Cyberpunk / Corporate preserve cyberpunk as the request. The approved NPC and place substitution uses science fiction with at most partial credit. Do not substitute for monsters.
- Western, space western, steampunk, post-apocalyptic, pirate and any unrecognised genre are skipped. Record taxonomy limitations here until reviewed mappings exist.
- A valid missing selection has null matched genre. Unknown inputs, unsupported subjects, catalogue failure and weak evidence cannot become catalogue gaps. Count each canonical signature once, inspect at most 24 subjects and send up to three observations, giving each represented type a turn.

## Operations

Use the existing artworkDemandTelemetry flag independently for staging and production. Disable the flag to stop new reporting. The public client checks the remote configuration on the first eligible result and refreshes it after a minute. The NPC, creature, settlement, tavern, social-hub, dungeon (one-pass and staged) and ship generators also ask the model for `visualCues` (up to 8 lowercase 1–2 word cues, <= 24 chars): short visual tags such as setting, terrain, mood, time of day, apparent age, ancestry, attire or striking physical traits. Local fallbacks omit `visualCues`, and vault saves never persist them. They choose the illustration or demand cues together with the allowlisted role/category and reviewed labels; demand telemetry keeps only reviewed vocabulary from them (`moodCues` and `timeCues` are preserved in `knownCues` for `location` and `npc` subjects, while cleared on `monster`), so names and free text never leave the page. Unknown 1–2 word concepts from the model's own `visualCues` (normalised with hyphens, e.g. `"plague doctor"` -> `"plague-doctor"`) can be reported as candidate words, after removing the title, mid-sentence capitalised names in the text and anything the visitor typed or picked. See `docs/adventure-artwork-demand.md`.

### In-app campaign generators (#5931)

In-app campaign generators (`npc`, `settlement`, `creature`, `dungeon`, `ship`, `villain`, `business`) emit the same `origin: "public-generator"`, `signalKind: "generated"` demand payloads and candidate words upon generation completion (never on `restoreDraft`, and never on aborted/cancelled runs). Only finite `select`/`radio` options from allowlists and model `visualCues` contribute to demand subjects; user instructions, custom free-text option values, `vault.labels`, and all `vaultContext` entity titles/excerpts are excluded from subjects and added to the `userText` echo-stripping blocklist. Respect Global Privacy Control (`navigator.globalPrivacyControl`) and `navigator.webdriver`. Do Not Track is ignored: it is deprecated and often on by default, which would silence nearly every report. The Worker combines genuine runs by default and supports the environment filter. Count generated signals separately from encounters. Defer retention, export and search until their actions can be reliably distinguished from repeats.

For synthetic verification use a disposable Worker and isolated D1 only. Apply migrations through 0005, enable the test flag, and inspect the v4 query filtered by environment=staging and signalKind=generated. Generate a one-shot with two identical reviewed roles. Expect one increment. Reload or retry for zero more, then explicitly run again for a second increment. Verify unchanged production and Adventure totals. Simulate a rejected write, opt-out and flag-off. Confirm results remain available on desktop and mobile.
