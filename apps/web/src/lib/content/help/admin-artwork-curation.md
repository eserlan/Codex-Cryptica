---
id: admin-artwork-curation
title: Admin Artwork Curation
description: Review artwork demand, generate catalogue images, and publish WebP variants from the admin console.
icon: icon-[lucide--image]
tags: [admin, artwork, catalogue, OpenAI, publish]
---

# Admin Artwork Curation

The Artwork tab in **Admin → Vaults** helps an authorised operator turn anonymous artwork demand into reviewed catalogue entries. It does not add entries to the shipped catalogue automatically.

## Before you start

- Sign in to the admin console with an admin token.
- Configure the worker's `OPENAI_API_KEY` secret for `gpt-image-2` generation. Demand review and saved decisions work without this key, but generation will not.
- Make sure the public artwork R2 bucket is available before publishing.

## Review and publish an image

1. Open **Admin → Vaults → Artwork**. Proposals are ranked from the available demand rows and the bundled catalogue. Use the type and genre filters, minimum observation count, and page controls to find a proposal.
2. Review its evidence and choose **Approved**, **Deferred**, or **Rejected**. Decisions are saved to the worker and shared across authorised operator sessions. Approving a proposal does not generate or publish an image.
3. Open **Studio** on an approved `generate` or `vary` proposal. Edit the prompt and choose image quality, then generate. Closing the studio cancels an in-flight generation and discards unpublished images.
4. Review the source and encoded preview/display variants. Publishing uploads the two WebP files to the public asset bucket. The worker checks the variant dimensions, size and file framing before writing.
5. Copy the generated seed entry and public links. Review the entry as a code change, add it to the artwork catalogue seed, and run the catalogue validation before releasing it. The console does not edit, commit, or release catalogue source files.

The demand endpoint includes at most the 5,000 most observed rows; the tab reports when that sample is truncated. Proposal pages are limited to 100 at a time. Published images are public and immutable, so verify the image, prompt provenance, alt text, and generated entry before publishing. The console cannot delete or replace a published asset.

## Candidate words

The **Candidate words** view lists unknown single words that AI-written characters used as visual cues. A word shows up only after it has been counted 5 times on at least 2 different days. Choose an environment to filter, or leave it on All.

- **Add to vocabulary** shows a ready-made snippet for a code change. Pick the facet it belongs to; "No facet yet" gives you text for an issue. When the change has merged, choose **Mark as added**.
- **Ignore** hides a word. Use the Ignored view and **Restore** to bring it back.

Nothing is added to the vocabulary automatically. Counts are deleted after 180 days.
