---
id: admin-artwork-curation
title: Admin Artwork Curation
description: Review artwork gaps, generate open-cue catalogue images, and publish WebP variants directly to D1 from the admin console.
icon: icon-[lucide--image]
tags: [admin, artwork, catalogue, OpenAI, publish]
---

# Admin Artwork Curation

The Artwork tab in **Admin → Vaults** helps an authorised operator turn public generator artwork gaps into live catalogue entries in D1 (`artwork_catalogue_assets`).

## Before you start

- Sign in to the admin console with an admin token.
- Configure the worker's `OPENAI_API_KEY` secret for image generation. Gap triage and direct catalogue edits work without this key.
- Make sure the public artwork R2 bucket and D1 database are available before publishing.

## Review gaps and publish an image

1. Open **Admin → Vaults → Artwork → Gaps** (`GET /api/admin/artwork/gaps`). Rows aggregate anonymous misses, fallbacks, and partial matches submitted by public generators (`POST /api/artwork-gaps`, filtered by `status`, `type`, `genre`, `outcome`, and `environment`). Solo Adventure Mode and private Vaults never emit telemetry.
2. Click **Open in Studio** on any gap to pre-fill the asset type, genre, and open kebab-case cue tags (`farmer`, `void-stalker`, `hacker-cafe`), or mark noise rows **Ignored**.
3. In **Studio**, edit the prompt, cue tags, and optional NPC demographic/identity metadata, then generate preview and display WebP variants. Closing the studio cancels any in-flight generation and discards unpublished images.
4. Review the encoded preview/display variants and click **Publish**. The Worker verifies R2 uploads, cue tag syntax (`isArtworkCue`), dimensions, and optimistic concurrency revision, then writes directly to D1 (`PUT /api/admin/artwork/catalogue/assets/:id`).
5. **Resolve** the source gap (`PATCH /api/admin/artwork/gaps/:gapKey`). Public pages pick up the new asset immediately via `GET /api/artwork-catalogue` without a code deploy or vocabulary release.

## Catalogue management

Use **Catalogue** (`GET /api/admin/artwork/catalogue/assets`) to inspect live seed and Studio assets, edit open kebab-case cues (`primaryCues`, `settingCues`, `moodCues`, `timeCues`, `demographicCues`, `featureCues`, `excludes`), withdraw/reinstate entries, or remove Studio-added items (`DELETE /api/admin/artwork/catalogue/assets/:id`). All mutations record an entry in the admin audit log.
