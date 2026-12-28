---
id: chatgpt-image-handoff
title: ChatGPT Image Handoff
description: Upload a local PNG, JPEG, or WebP image for your paired ChatGPT session in your browser, or opt in to temporary Cloudflare relay transfer for images shared in ChatGPT.
icon: icon-[lucide--image-up]
tags: [chatgpt, image, handoff, upload, mcp, privacy, webp]
---

# ChatGPT Image Handoff

When you pair Codex Cryptica with ChatGPT, ChatGPT can transfer or request an image for a specific vault entry (such as a portrait, map, or illustration):

- **Local Image Handoff (browser-only)**: When you choose a file in Codex Cryptica, raw image bytes stay strictly inside your browser and are never sent through ChatGPT or the relay.
- **Direct ChatGPT Image Transfer (opt-in)**: Turned off by default. If you explicitly turn on **Allow direct image transfers from ChatGPT** in **Settings → AI** while paired and keep Codex Cryptica open in front, Codex Cryptica's **Cloudflare** relay worker fetches images you attached or generated in ChatGPT from OpenAI's signed file URL and holds the bytes temporarily in memory for up to **120 seconds** until your open browser tab pulls them once (or the connection closes), then immediately wipes the relay buffer.

## Prerequisites

- Open the vault you want to work on (Guest mode cannot start a ChatGPT pairing).
- Start a ChatGPT connection in **Settings → AI** (when the ChatGPT bridge feature is enabled).
- Keep the active vault open while choosing your image; switching vaults or ending the session cancels pending handoffs and clears staged bytes.

## How image requests arrive

1. ChatGPT requests an image handoff for a specific vault entry.
2. While Codex Cryptica is open, a notification toast appears with **Choose image** and the **Local Image Handoff** dialog opens automatically.
3. If the app was asleep or in the background, a push notification prompts you to open Codex Cryptica. Opening the app or following the handoff link brings up the dialog once your pairing session resumes.

## Selecting and validating an image

1. In the **Local Image Handoff** dialog, drop an image onto the upload area or choose **Choose image file**.
2. Codex Cryptica validates the file's magic bytes, pixel dimensions, and size locally in your browser, converting the image to WebP (or PNG when WebP encoding is unavailable in your browser) within the vault backup limit.
3. Once the dialog shows the validated dimensions, format, and SHA-256 prefix, choose **Done** so ChatGPT can confirm the transfer status.

## Limits and formats

- **Supported formats**: PNG, JPEG, and WebP (checked by file signature, not file extension).
- **Maximum input size**: 10 MiB raw file size.
- **Maximum stored size**: 5 MiB after browser-local conversion (WebP, or PNG fallback) for vault backup compatibility.
- **Maximum dimensions**: 25 megapixels total and 8,192 px per edge.
- **Session limits**: Each request expires after 10 minutes, and at most 8 active handoffs can be open at once.
