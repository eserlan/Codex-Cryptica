---
id: chatgpt-image-handoff
title: ChatGPT Image Handoff
description: Upload a local PNG, JPEG, or WebP image for your paired ChatGPT session in your browser, or let ChatGPT send and see images through our temporary Cloudflare relay.
icon: icon-[lucide--image-up]
tags: [chatgpt, image, handoff, upload, mcp, privacy, webp]
---

# ChatGPT Image Handoff

When you pair Codex Cryptica with ChatGPT, ChatGPT can inspect, attach, update, replace, or unlink images for a specific vault entry (such as a portrait, tavern exterior, floorplan, or handout):

- **Direct ChatGPT Image Transfer**: Included when you choose **Allow**. While Codex Cryptica is open in a browser tab with the paired vault (including behind another tab), the **Cloudflare** relay fetches PNG, JPEG, or WebP images from OpenAI's signed file URL and holds the bytes in memory for up to **120 seconds** until your tab pulls them once (or closes), then wipes the buffer.
- **Local Image Handoff (browser-only fallback)**: Whenever ChatGPT calls `request_image_transfer` without `file`—for example when you omit an attachment or ChatGPT cannot pass it—Codex Cryptica opens a **Local Image Handoff** session. Raw image bytes stay strictly inside your browser and are never sent through ChatGPT or the relay.

## Prerequisites

- Open the vault you want to work on (Guest mode cannot start a ChatGPT pairing).
- Start a ChatGPT connection with read-and-write access (when the ChatGPT bridge feature is enabled). Add Codex Cryptica in ChatGPT, choose **Open Codex Cryptica to allow this** on the page that opens, check the vault name and choose **Allow**. Do this in the browser where you use Codex Cryptica.
- Keep the active vault open while working with images; switching vaults or disconnecting cancels pending handoffs and clears any staged bytes.

## Discovering and transferring images

1. ChatGPT can check what images an entry already has (`get_entity` and `list_entity_images`), including roles, labels, captions, dimensions, and whether an image is hidden from players—without receiving internal storage paths or GM-only notes. To look at an image, it asks for a small preview; in supported ChatGPT clients, entry image and linked map previews also render inline in the conversation with zoom, expanded view, and an option to export the full-resolution original.
2. When adding or replacing an image, ChatGPT either sends a hydrated attachment directly (while the paired vault is open in a browser tab) or opens a **Local Image Handoff** request by calling `request_image_transfer` without `file`.
3. For a browser-local handoff while Codex Cryptica is open, a notification toast appears with **Choose image** and the **Local Image Handoff** dialog opens automatically. If the app was in the background, a push notification prompts you to open Codex Cryptica so the dialog can open once the pairing resumes.
4. In the **Local Image Handoff** dialog, drop a file or choose **Choose image file**. Codex Cryptica checks the file signature, pixel dimensions, and byte size locally, converts it to WebP (or PNG if WebP encoding is unavailable in your browser), displays the validated dimensions and SHA-256 prefix, and marks it ready when you choose **Done**.

## Exporting a map background

ChatGPT can also export a linked map's original background image. Ask it to find the entry's maps with `list_entity_maps`, then export the chosen map with `export_map_image` using its `mapId` (and, optionally, the listed `revision`). It can call `get_map_preview` first to check which map it found. The exported image is full resolution and contains the background only; pins, tokens, grid, and fog are not flattened into it. The result includes pixel dimensions, a SHA-256 hash, and coordinate-space information when available.

- **URL mode** (default): returns a single-use download link, valid for 120 seconds, for images up to 10 MiB.
- **Resource mode**: embeds the image in the response for images up to 48 KiB.

Keep the paired vault open in a Codex Cryptica browser tab while exporting; it can be behind another tab. Maps marked hidden from players are secrets, so do not share their details with players.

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

- **Images are part of the connection**: When you choose **Allow**, ChatGPT can see and download vault images (including hidden ones) and add new ones. Images only move while the paired vault is open in a browser tab. Choose **Disconnect** in **Settings → AI** to stop transfers and clear relay memory.
- **Player vs GM separation**: Attachments marked `hidden`—and any attachment on a hidden vault entry—are excluded from player-safe, Guest, and P2P exports.
- **Zero persistent relay storage**: Neither the relay nor its logs ever retain image bytes, filenames, entity titles, or signed download URLs.

## Provenance and attribution

- You can store attribution details (`kind`, `creator`, `license`, `attribution`, `sourceUrl`, `sourceLabel`, `generator`, `generatorVersion`, `seed`, `modifications`) alongside each image, while `internalNotes` remains strictly local-only and is omitted from ChatGPT and player exports.
- **Why replacing an image clears old attribution**: When ChatGPT replaces an attachment's image bytes without supplying new provenance, Codex Cryptica automatically resets old attribution to `unknown` so the previous artwork's creator, licence, or generator prompt is never misattributed to the new file.

## Troubleshooting and recovery

- **ChatGPT cannot see a picture from your vault**: Keep the paired vault open in a browser tab (it may sit behind another tab). On mobile or if suspended, switch to Codex Cryptica briefly within 25 seconds, then back.
- **Tab offline (`tab_offline`) or timeout**: Reopen the paired vault in a browser tab (reopening resumes pairing automatically without re-pairing) and retry: `probe_timeout` (suspended tab; reload/switch), `legacy_background_tab` (cached tab; reload), `operation_timeout` (> 15s; retry), `wrong_vault_active` (switch to paired vault), or `newer_client_active` (reload older tab; no re-pair needed).
- **Images not included (`consent_required`)**: You connected ChatGPT before images were part of the connection. Choose **Disconnect** in **Settings → AI**, then connect ChatGPT again.
- **Unconfirmed save (`unknown`)**: If the connection dropped mid-save, open Codex Cryptica and ask ChatGPT to inspect the entry's current images before retrying so you do not create duplicates.
- **Switched vaults**: Opening a different vault pauses ChatGPT and cancels pending handoffs. Open the connected vault again to continue without pairing again. To use another vault, disconnect in **Settings → AI** and connect from there.
- **Expired handoff**: After `10 minutes` (or `120 seconds` on a direct relay transfer), ask ChatGPT to start a fresh image transfer.
