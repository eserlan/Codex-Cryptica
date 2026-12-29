---
id: chatgpt-image-handoff
title: ChatGPT Image Handoff
description: Upload a local PNG, JPEG, or WebP image for your paired ChatGPT session in your browser, or opt in to temporary Cloudflare relay transfer for images shared in ChatGPT.
icon: icon-[lucide--image-up]
tags: [chatgpt, image, handoff, upload, mcp, privacy, webp]
---

# ChatGPT Image Handoff

When you pair Codex Cryptica with ChatGPT, ChatGPT can inspect, attach, update, replace, or unlink images for a specific vault entry (such as a portrait, tavern exterior, floorplan, or handout):

- **Direct ChatGPT Image Transfer (opt-in)**: Turned off by default. When you explicitly turn on **Allow direct image transfers from ChatGPT** in **Settings → AI** and keep Codex Cryptica open in front, Codex Cryptica's **Cloudflare** relay worker fetches PNG, JPEG, or WebP images you attached or generated in ChatGPT from OpenAI's signed file URL and holds the bytes briefly in memory for up to **120 seconds** until your open browser tab pulls them once (or the connection closes), then immediately wipes the relay buffer.
- **Local Image Handoff (browser-only fallback)**: Whenever ChatGPT calls `request_image_transfer` without `file`—for example when you omit an attachment in ChatGPT, ChatGPT cannot hydrate the file parameter, or ChatGPT retries without `file` after a direct-transfer consent refusal—Codex Cryptica opens a **Local Image Handoff** session. A direct-transfer request with a hydrated `file` does not open a handoff automatically when direct transfers are turned off (it returns `consent_required` until direct transfer is enabled or ChatGPT starts a new request without `file`). Raw image bytes stay strictly inside your browser and are never sent through ChatGPT or the relay.

## Prerequisites

- Open the vault you want to work on (Guest mode cannot start a ChatGPT pairing).
- Start a ChatGPT connection with read-and-write access (when the ChatGPT bridge feature is enabled). Add Codex Cryptica in ChatGPT, choose **Open Codex Cryptica to allow this** on the page that opens, check the vault name and choose **Allow**. Do this in the browser where you use Codex Cryptica.
- Keep the active vault open while working with images; switching vaults or disconnecting cancels pending handoffs and clears any staged bytes.

## Discovering and transferring images

1. ChatGPT can check what images an entry already has (`get_entity` and `list_entity_images`), including roles, labels, captions, dimensions, and whether an image is hidden from players—without ever receiving raw image bytes, base64, internal storage paths, or GM-only notes.
2. When adding or replacing an image, ChatGPT either sends a hydrated attachment directly (if direct transfer is turned on and Codex Cryptica is in front) or opens a **Local Image Handoff** request by calling `request_image_transfer` without `file` (including after a direct-transfer consent refusal).
3. For a browser-local handoff while Codex Cryptica is open, a notification toast appears with **Choose image** and the **Local Image Handoff** dialog opens automatically. If the app was in the background, a push notification prompts you to open Codex Cryptica so the dialog can open once the pairing resumes.
4. In the **Local Image Handoff** dialog, drop a file or choose **Choose image file**. Codex Cryptica checks the file signature, pixel dimensions, and byte size locally, converts it to WebP (or PNG if WebP encoding is unavailable in your browser), displays the validated dimensions and SHA-256 prefix, and marks it ready when you choose **Done**.

## Attaching, editing, replacing, and detaching

- **Attach**: ChatGPT attaches a ready transfer to the chosen entry with a role (such as `portrait`, `exterior`, `floorplan`, `handout`, `interior`, or `other`), optional label, caption, alt text, visibility, and attribution. Existing primary images and prose stay untouched unless you choose to make the new image the primary cover.
- **Edit metadata**: ChatGPT can update an image's label, caption, alt text, role, visibility, or attribution without re-uploading or altering the stored image file.
- **Replace bytes**: Replacing a floorplan or portrait swaps the image file atomically while keeping the attachment ID, other attachments, and entry prose intact.
- **Detach and Undo**: Detaching an image unlinks it from the entry while keeping the file in your vault so recovery is safe. Every attach, edit, byte replacement, and detach action shows a **12-second Undo toast** in Codex Cryptica so you can revert an unwanted change in one click.

## Limits and formats

- **Supported formats**: `PNG`, `JPEG`, and `WebP` (verified by binary file signature, not file extension). **SVG, GIF, BMP, TIFF, and PDF files are rejected in v1.**
- **Maximum input size**: `10 MiB` raw file size.
- **Maximum stored size**: `5 MiB` after browser-local conversion (WebP, or PNG fallback) for vault backup compatibility.
- **Maximum dimensions**: `25 megapixels` total and `8,192 px` per edge.
- **Per-entry capacity**: Up to `32` image attachments per vault entry.
- **Relay and session limits**: Direct relay transfers allow up to `2` transfers in flight (`15 MiB` combined) with a `120-second` RAM ceiling (`15-second` browser pull hold). Browser-local handoff requests expire after `10 minutes`, with at most `8` active handoffs at once.

## Privacy and consent

- **Direct transfer consent**: Direct transfers are opt-in via **Allow direct image transfers from ChatGPT** in **Settings → AI**, and require your Codex Cryptica tab to be open in front. Turning this setting off immediately aborts any in-flight relay fetch and clears staged relay memory.
- **Player vs GM separation**: Attachments marked `hidden`—and any attachment on a hidden vault entry—are excluded from player-safe, Guest, and P2P exports.
- **Zero persistent relay storage**: Neither the relay nor its logs ever retain image bytes, filenames, entity titles, or signed download URLs.

## Provenance and attribution

- You can store attribution details (`kind`, `creator`, `license`, `attribution`, `sourceUrl`, `sourceLabel`, `generator`, `generatorVersion`, `seed`, `modifications`) alongside each image, while `internalNotes` remains strictly local-only and is omitted from ChatGPT and player exports.
- **Why replacing an image clears old attribution**: When ChatGPT replaces an attachment's image bytes without supplying new provenance, Codex Cryptica automatically resets old attribution to `unknown` so the previous artwork's creator, licence, or generator prompt is never misattributed to the new file.

## Troubleshooting and recovery

- **ChatGPT cannot see a picture from your vault**: ChatGPT can only get a picture while Codex Cryptica is open in front and **Allow outbound image previews and exports** is on in **Settings → AI**. On a phone, ask ChatGPT for the picture, switch to Codex Cryptica within 25 seconds, wait a few seconds, then go back to ChatGPT.
- **Tab offline (`tab_offline`)**: Bring Codex Cryptica to the front and ask ChatGPT to retry (staged handoffs remain ready until their `10-minute` expiry), or ask ChatGPT to open a browser-local handoff instead of a direct transfer.
- **Direct transfer turned off (`consent_required`)**: Enable **Allow direct image transfers from ChatGPT** in **Settings → AI**, or ask ChatGPT to retry `request_image_transfer` without `file` to start a browser-local handoff.
- **Unconfirmed save (`unknown`)**: If the connection dropped mid-save, open Codex Cryptica and ask ChatGPT to inspect the entry's current images before retrying so you do not create duplicates.
- **Switched vaults**: Opening a different vault pauses ChatGPT and cancels pending handoffs. Open the connected vault again to continue; you do not need to pair again. To use ChatGPT with another vault, disconnect it in **Settings → AI** and connect it from that vault.
- **Expired handoff**: After `10 minutes` (or `120 seconds` on a direct relay transfer), ask ChatGPT to start a fresh image transfer.
