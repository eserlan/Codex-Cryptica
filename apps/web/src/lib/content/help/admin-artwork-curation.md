---
id: admin-artwork-curation
title: Admin Artwork Curation
description: Review artwork demand, generate catalogue images, and publish WebP variants from the admin console.
icon: icon-[lucide--image]
tags: [admin, artwork, catalogue, OpenAI, publish]
---

# Admin Artwork Curation

The Artwork tab in **Admin → Vaults** helps an authorised operator turn anonymous artwork demand into reviewed catalogue entries and stage them into vocabulary releases without editing source files.

## Before you start

- Sign in to the admin console with an admin token.
- Configure the worker's `OPENAI_API_KEY` secret for `gpt-image-2` generation. Demand review and saved decisions work without this key, but generation will not.
- Make sure the public artwork R2 bucket is available before publishing.

## Review and publish an image

1. Open **Admin → Vaults → Artwork**. Proposals are ranked from the available demand rows and the bundled catalogue. Use the type and genre filters, minimum observation count, and page controls to find a proposal.
2. Review its evidence and choose **Approved**, **Deferred**, or **Rejected**. Decisions are saved to the worker and shared across authorised operator sessions. Approving a proposal does not generate or publish an image.
3. Open **Studio** on an approved `generate` or `vary` proposal, or choose **Open in Studio** directly on an actionable row in **Unmet demand**. Edit the prompt and choose image quality, then generate. Closing the studio cancels an in-flight generation and discards unpublished images.
4. Review the source and encoded preview/display variants. Publishing uploads the two WebP files to the public asset bucket (after checking variant dimensions, size and file framing) and automatically stages the entry in the vocabulary draft.
5. Open **Vocabulary → Release** and publish a release to **staging** (and then promote to **production**) to ship the new artwork to players. You can also adjust its tags under **Asset tags** or remove staged entries under **Added artwork** before publishing.

The demand endpoint includes at most the 5,000 most observed rows; the tab reports when that sample is truncated. Proposal pages are limited to 100 at a time. Published images are public and immutable, so verify the image, prompt provenance and alt text before publishing. Removing a staged addition under **Added artwork** omits it from the next release while leaving previously published snapshots and R2 image files intact.

## Candidate words

The **Candidate words** view lists unknown single words that AI-written characters used as visual cues. A word shows up only after it has been counted 5 times on at least 2 different days. Choose an environment to filter, or leave it on All.

- **Add to vocabulary** opens a small form. Pick what kind of word it is, or choose "Synonym of an existing word" and pick the word. Optionally add synonyms, then choose **Add to vocabulary** again. One step adds the word to the vocabulary draft and moves the row to **Added**. It is not live until you publish a release.
- A word with an apostrophe or digit cannot be a vocabulary word, so it only offers **Ignore**.
- **Ignore** hides a word. Use the Ignored view and **Restore** to bring it back.

Type your name in the **Your name** box first. It is saved on this device and shows up in the change history. It is not a sign-in. Counts are deleted after 180 days.

## Vocabulary

The **Vocabulary** view edits the words the artwork matcher understands, and the tags on catalogue images. Edits go into a draft, so nothing changes for players until you publish.

**Words**

- **Add word**: give the word, one kind (for example "Visual feature (NPC)") and optional synonyms. Problems show as you type.
- **Edit synonyms**, **Rename** (the old word stays a synonym unless you untick it), **Retire** and **Reinstate**.
- Retiring a word that is on images shows how many and asks you to confirm. Words the matching rules need, and ancestry words still on images, cannot be retired.
- **Tag assets** jumps to the tag editor with that word ready.

**Asset tags**

Pick an image to see its built-in tags beside its draft tags. Each field only offers words that fit it. **Reset to built-in tags** removes your change. You can also tag several images with one word at once. Only tags change here: images, alt text and review stay in code.

**Release**

- The page shows what is live on staging and production, and what the draft adds, renames, retires and retags.
- **Preview impact** replays past demand under both versions and lists subjects that would match a different image. A **test subject** (type, genre and cues) shows the image it gets before and after, which helps for a brand-new word with no demand yet.
- **Publish to staging** is blocked while the draft has errors. Browsers pick up a release within 5 minutes of their next load, and returning browsers on the second load.
- **Promote to production** only offers releases that have been live on staging.
- **Roll back** moves an environment to an earlier release or to the built-in vocabulary. The release it left keeps being accepted for 7 days.

The admin log records who made each change.

The **Proposals** and **Unmet demand** views default to the healthy **production** vocabulary release. When no production release is published and a healthy **staging** release exists, they fall back to staging automatically (with a status note); otherwise they use the built-in vocabulary. Whenever a staging release exists, a **Prod** / **Staging** selector in the Artwork header lets you switch releases and rebuild proposals on the fly.
