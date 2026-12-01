---
id: adventure-artwork
title: Adventure Artwork
description: Illustrate locations in Adventure Mode with your Vault images or curated AI artwork, keep exact pictures, and manage offline caches and backups.
icon: icon-[lucide--image]
tags: [adventure, artwork, images, illustrations, cache, offline, backup]
---

# Adventure Artwork

Adventure Mode can display a compact landscape illustration of the current event, atmosphere or location without delaying narration or changing your turn flow.

## Where illustrations come from

Illustrations follow a fixed precedence order:

1. **Disabled or dismissed**: If you turn off illustrations in Adventure Artwork settings or dismiss artwork for the current place, no image is shown until you turn it back on or restore automatic selection.
2. **Your explicit choice**: If you chose **Keep this picture** or **Choose another**, that exact kept choice is shown. Kept pictures are pinned by exact snapshot or digest so later updates to a Vault image or catalogue metadata never silently swap what you kept.
3. **Available Vault image**: If the current place is linked to a Vault entity with its own local image, Adventure Mode uses that Vault image automatically.
4. **Curated catalogue match**: Otherwise, Adventure Mode checks the local curated catalogue using only player-visible cues (place type, visible tags, and world genre). Matching runs locally in your browser—it never sends private notes or narrative text to an AI service, and it works even when **AI Disabled** is turned on.
5. **Text-only fallback**: If no image matches or the browser is offline without a cached copy, play continues normally in text-only mode.

## Understand artwork matching

Open **Artwork matching details** in the adventure tools to see the visible description used for each place, character, creature, scene and atmosphere. An **Exact match** covers all reviewed details; a **Partial match** covers the required subject but misses some optional details. A **Fallback image** is not a full match (for example, a location picture used instead of a scene illustration). A missing catalogue image, unrecognised description and insufficient visual detail are distinguished. Your own choices and disabled or dismissed artwork are not missing images.

Matching is based on reviewed image descriptions, not an AI inspection of the picture. The panel distinguishes a suitable match from the image actually selected and loaded. A committed scene event (such as a ritual or ambush) has priority, then compatible atmosphere (weather, light, time or mood), then the location image. Merely visiting a temple does not imply a ritual. The current artwork panel shows one landscape on wider screens, with compact transcript callouts; on narrow screens the transcript shows the illustration when it changes. Ordinary repeated turns do not repeat the same picture. If the image fails to load, play continues normally.

For troubleshooting, **Copy full JSON for AI** in the GM-only tools includes artwork matching context from the current state, including the theme and catalogue version. The copy may contain private adventure details and GM secrets; keep it local if replaying artwork matches. Repeated delta copies do not contain a standalone artwork snapshot.

Creature illustrations use the visible creature’s linked Vault image first, if available. Otherwise the reviewed catalogue must match its species or family, genre and any explicitly stated size or form. An unsuitable humanoid portrait is never a substitute. Creature artwork appears in the current character artwork area and in transcript illustrations or compact callouts; repeated references to the same creature do not create duplicate callouts. The released catalogue currently has no reviewed stock creature images, so without a linked image play remains text-only. The same artwork preference, dismissal state and local preview/lightbox cache apply.

## AI provenance and credits

Curated stock illustrations in the public catalogue are team-generated AI artwork that has been human-reviewed for public safety and quality. Open an illustration in the lightbox to see its **AI illustration** label and **Credits** summary when available.

## Controls

Location illustration controls apply to the underlying place, not temporary events or weather. A temporary scene never replaces your saved location choice.

- **Keep this picture**: Saves a private immutable snapshot of the current location image in your Vault (`images/artwork_*`) or pins the exact catalogue asset digest so your choice survives edits or deletions to the original entity image.
- **Choose another**: Opens the artwork chooser to pick a different eligible illustration from the curated catalogue.
- **Dismiss**: Hides artwork for the current place while remembering your automatic history.
- **Restore automatic**: Clears your explicit override or dismissal so Adventure Mode returns to your Vault image or automatic matching.
- **Show adventure illustrations**: Turns illustration display and automatic public image loading on or off for this device without erasing your saved choices.

## Storage, offline availability, and Cloud Backup

- **Private Vault snapshots** (from **Keep this picture**) live in your Vault's private `images/` folder and are included in **owner `.codex.zip` backups**. They are never uploaded to public hosting and are stripped from guest/public exports.
- **Disposable public cache**: Curated catalogue images are cached locally in your browser (`codex-adventure-artwork-v1`) within a finite automatic budget (up to 32 MiB, evicted least-recently-used). Pinning a catalogue image with **Keep** preserves its exact identity, not a guarantee that the browser cache will keep its bytes offline indefinitely. You can clear the disposable public cache from Artwork Settings without affecting your saved choices or private Vault snapshots.
- **Cloud Backup**: Adventure sessions and kept private artwork are **not** included in Codex Cryptica Cloud Backup by default. To back them up to the cloud, open **Settings → Vault → Codex Cryptica Cloud** and explicitly accept the **Include adventures and kept artwork** disclosure. You can disable this inclusion and remove remote adventure data at any time without deleting your local adventures or snapshots.
