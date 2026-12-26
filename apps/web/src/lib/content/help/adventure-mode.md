---
id: adventure-mode
title: Adventure Mode (AI GM)
description: Play a persistent, vault-grounded adventure with Oracle as GM.
tags: [adventure, oracle, solo, campaign]
---

# Adventure Mode (AI GM)

## Ask the GM

Switch from **Play** to **Ask GM** in the composer to ask an out-of-character question about the adventure, such as a clarification about a contract or a scene. Answers do not advance time or change the story. Switch back to **Play** to take an action; questions that attempt an in-world action are redirected there. You can retry a failed or cancelled question from the transcript. If you explicitly confirm that the adventure is finished, an answered Ask GM exchange may offer **Finish adventure** or **Choose another story**; these controls require your click and do not change the story by themselves.

Adventure Mode gives you a persistent, system-light solo session grounded in the
records in your current vault. You control one character; Oracle presents the
situation, portrays the world, and responds to your choices.

Adventure state is stored with your vault and remains readable offline. A typed
action or recorded roll result is kept for retry when you reconnect. A recorded
roll is never silently replaced or rolled again.

GM notes are hidden from the play surface, but they are not encrypted from the
vault owner. Material invented during play stays provisional and is not added to
your canonical vault automatically.

## See the current scene

When the adventure has room, a **Current scene** panel sits beside the story
with the location, situation, objectives and who is here. When it is narrow, a
collapsible **Scene details** bar sits above the story instead.

## Dedicated Solo Adventures library and backups

Open `/play/solo` to use the dedicated Solo Adventures view without workspace panels. Your solo saves stay on this device in isolated browser storage, separate from workspace vaults, and are unavailable in guest mode.

Returning to `/play/solo` lets you pick up where you left off with **Continue** or pick any saved entry under **Saved on this device** (**Resume**, or **Open record** for archived runs). Larger libraries show one page at a time; choose **Show more adventures** to load additional entries.

Choose **Save backup** beside any saved adventure to download a `.solo-adventure.json` copy to your device. If device storage is full or a save is missing, Codex keeps your draft or reports the missing save without overwriting or replacing it.

To begin a new run from `/play/solo`, choose **Start a new adventure** (pick a ready-made character or enter your own, add a premise, and optionally choose rules, theme, or title) or **Surprise me**. On `/play/solo`, **Surprise me** builds a ready-made spoiler-safe scenario seed and generates the opening scene directly after you confirm what leaves your device in the AI disclosure, with no separate Adventure Idea generator review step. You can also choose **Choose an adventure** to pick a prepared playable package, launch an open-ended story premise, or arrive directly from the Adventure Generator using **Play this adventure**; confirm the AI disclosure before starting so Codex can send the title, premise, and adventure context to your configured AI provider.

During play on `/play/solo`, selecting a suggested action immediately submits it as a **Play** action. You can still type any custom action in the composer at any time, or switch to **Ask GM** for out-of-character questions. On phones, tap the **suggested actions** button above the composer to open the suggested actions sheet; pick an action to send it, or close the sheet (or press Escape) to return without losing your typed draft.

Open the **Journal** button in the status bar on `/play/solo` to browse player-safe campaign state across four tabs: **Discoveries** (known facts, places, and people you can expand in place), **Situation** (current scene and active/resolved leads), **Recap** (elapsed time and recent story turns with **Show earlier turns** for long runs), and **Character** (your character details, inventory, conditions, resources, and dice presets). Closing the drawer restores your reading scroll position and returns focus to the **Journal** button.

To inspect or manage the underlying adventure directly, open **Adventure options** (the three-dot menu in the `/play/solo` status bar) and choose **Open in full AI GM**. Codex displays a confirmation warning that full AI GM exposes world history and hidden secrets (with no import, promotion, or copying — both modes open the same saved session). If a turn or roll is still running, you can wait for it to finish before switching or cancel it; choosing **Stay in solo play** keeps your draft, scroll position, and focus in place. From full AI GM, choose **Return to solo** in the header to come back to `/play/solo` at the same turn.

When a solo adventure reaches an ending on `/play/solo`, a completion panel shows a spoiler-safe recap of your progress, key discoveries, and continuation options. From there you can launch a related sequel story directly in solo mode, choose **Start a fresh adventure**, choose **Return to solo library** (which closes the active session without archiving it so you can resume later), or choose **Explore my world** to open the same session in full AI GM (after confirming the spoiler warning, where the pending completion stays shown until acknowledged). If saving the acknowledgement fails, the panel stays open with an error message so you can retry.

## Choose how to start

Open **Play → Let the Oracle run the game**. On mobile, **Play** is in the
navigation menu. If you have no active adventure, choose a starting approach:

- **Discover an Adventure** immediately generates six rumours using the in-app
  Rumour Generator's defaults. Choose **Play with Oracle** beside one lead,
  or select **Customize** to change the generator options. Only that rumour
  and its matching hidden GM preparation pass to Adventure Mode. Review the
  prefilled premise, choose your character, and start.
- **Surprise Me with an Adventure** opens the Adventure Idea generator. Review
  the player-safe opening situation and objective, then choose **Play with
  Oracle** to review the title, premise and character before starting. The
  generated plot and GM notes stay behind the spoiler shield in the generator.
  You need an Oracle connection to generate the adventure and begin play.
  (In the dedicated `/play/solo` view, **Surprise me** starts generating the
  opening scene directly after you confirm the AI disclosure, without the
  separate Adventure Idea generator review step.)
- **Create Your Own Premise** opens the usual adventure form. Enter a title,
  starting situation and character yourself. You can return to the starting
  choices without discarding an unsaved draft.
- **Import Adventure JSON** brings an adventure you own into the Vault as an
  immutable, locally validated package you can start a session from. See
  [Import an adventure](#import-an-adventure) below.
- **Enter Your World** opens **Set the Stage**, with no prepared quest needed.
  Choose a Vault character or name a new provisional one, then a Vault place
  or a new **Starting place**. Optionally pick a world date from your Vault
  calendar. Decide how it begins: open exploration, a particular scene you
  describe, or a plausible local situation. Choose **Review starting context**
  to see the Vault records that ground the opening, then **Start playing**.

A rumour is a lead, **not an assigned quest**. You may ignore it, investigate
it, or pursue something else. GM notes are hidden by default in the generator
review unless you choose to reveal them. When you already have an Adventure open, you
can add the selected lead to it as a known situation, continue the current
Adventure, cancel and return to the six rumours, or archive it before
starting a separate Adventure.

You can keep several Adventures going in one Vault. Opening Adventure Mode
takes you straight back into the one you played most recently. To change to
another, open the **⋮ menu → Switch to…**, or choose **Leave adventure** to see
all of them and start a new one.

On a phone, tap the **book icon (Journal)** in the top bar. It has three tabs:
**Discoveries**, **Situation** and **Recap**. A dot on the book means something
new has not been read yet; each tab shows its own dot, and opening a tab only
clears that tab. Journal remembers the last tab you used for each Adventure.

Use the **Known situations** control during play to focus or clear attention.
Focusing is optional; ordinary free action continues without a selected lead.
To finish a lead or leave it behind, open **Adventure tools → Situations & Rumours** and
choose **Mark as concluded** or **Leave it behind**. Either choice can be undone
with **Reopen**. You can also choose **Look for local rumours** to ask around
and discover contextual leads in your current settlement without waiting for them to surface.
New world-entry rumours are introduced as
play makes them relevant rather than presented as a scenario-selection list.
You need an online Oracle connection for AI turns. The selected GM notes remain
stored within the Adventure session but are not encrypted from the vault owner.

## Import an adventure

Import Adventure JSON is available in a ready owner Vault. It is fully
local and deterministic: no AI calls are made to import, validate, or store
a package, and the same file always gives the same result.

1. Open **Play → Let the Oracle run the game** and choose **Import Adventure
   JSON**.
2. Drop or choose an Adventure JSON v1 (`.json`) file up to 10 MiB. If you
   have a module in another form, follow the
   [Adventure JSON conversion guide](/adventure-import) to convert it
   off-platform first. A file whose whole content is a single ` ```json `
   code block is also accepted; anything else around the JSON is rejected.
3. Codex validates the file locally against the Adventure JSON schema. If
   validation fails, you get the exact errors and nothing is written.
   For a repairable JSON error, choose **Copy repair prompt** to copy a prompt
   with the validation errors. Paste it into a model you choose and provide the
   original JSON file yourself. Copying makes no provider request and does not
   send your file or prompt anywhere.
4. Review its locations, actors, factions, scenes, encounters, clues,
   rumours, items, endings, and unresolved items. Secrets stay locked to
   `gm-only`; you can adjust visibility only for non-secret content.
5. Approve to save the package as an immutable SHA-256 baseline, or cancel —
   cancelling leaves no package in the Vault.

Once approved, each package version shows a card with its hook and source
details, without spoilers. When a package offers more than one starting point,
you can pick one before starting; the first scene is the default, and a hidden
alternative is shown only as "Alternative start (details hidden)". You can
start a new session pinned to that package version and hash, or resume an existing pinned session directly. Later changes to
the package never retarget a session that has already started.

Each approved package version also has **Create creature entries**. It proposes
one Creature for each actor named in an encounter, merging actors with the same
name and keeping variants such as "Gnoll Chieftain" apart. Nothing is guessed
from the text and no AI is used. Creatures tied to hidden actors or encounters
are hidden from players by default, and hidden encounters are listed only in the
creature's GM-only lore. For each one you can add a prepared image file or leave
it with no image; the PDF itself is not cropped. Choose **Review changes** to
see a preview, and nothing is saved until you confirm. If you run it again on
the same or a newer version, creatures already in your Vault are shown as
"Already in your Vault" and reused, never overwritten. You can create up to
100 new entries per confirmation; skip some entries and confirm another batch
to import more.

Re-importing an identical package is a no-op. Changed content with the same
package ID opens a new version review against the previous approved version;
check the listed changes, including any change to the entry scene, before
approving. Each approved version stays available to start a session. Use
**Remove** in the approved package list to delete a version. A version pinned
by an adventure session cannot be removed; resume that session or keep the
version in the Vault.

If a session's package version is missing or has changed, the session pauses
with **Retry** and **Leave session**. Your story stays readable. Re-import
the same version, then choose Retry to continue.

## Package progress and GM details

Open **Adventure tools** during a session pinned to a package. The
player progress view lists confirmed, player-visible scenes you have visited,
the current scene, and player-visible clues you have found. It leaves out
GM-only records, unvisited scenes, and unconfirmed claims, and does not show a
remaining-scene count.

The optional **GM details** audit is hidden until you choose **Show GM details**
and confirm the spoiler warning. It lists package records the ledger has
touched, including claims and superseded events, so you can check the Oracle's
bookkeeping. Choose **Hide GM details** to close it again. Revealing it may show
GM-only package content.

Markdown (`.md`, up to 2 MiB) and text-based PDF (`.pdf`, up to 20 MiB and
500 pages) remain available as experimental convenience inputs. They are
normalized locally into Adventure JSON before the same review; scanned or
encrypted PDFs are rejected. The original file stays on your device and is
not copied into the Vault; only the approved package is saved.

Where an imported adventure goes, in three phases:

1. **Conversion:** your source goes to the AI assistant you choose, not to
   Codex Cryptica.
2. **Import:** the Adventure JSON is checked and stored in the Vault on this
   device. This step is fully local and deterministic: no AI calls.
3. **AI play:** during Oracle turns, bounded parts of the package, such as its
   title and premise, go to your selected Oracle AI provider with relevant
   Vault records. The whole package is not sent.

Imported packages are not included in Cloud Backup, even if you opt in to
include adventures. They are included in a vault export (`.codex.zip`) and in
a folder save. After a Cloud Backup restore, keep your `.json` file and import
it again; the same file gives the same version. See
[Where your adventure goes](/adventure-import#privacy-notice-heading),
[Cloud Backup](/help#help/cloud-backup) and
[Export and Back Up](/help#help/export-and-backup).

## Start an adventure

1. Open **Play → Let the Oracle run the game**.
2. Choose **Create Your Own Premise**.
3. Enter an **Adventure title**, a **Premise** and your **Player character** name.
4. Optionally add a **Character description**.
5. Choose **Start adventure**, then respond to the situations the Oracle presents.

Starting and continuing AI turns needs an available Oracle connection. Your stored
session remains readable offline; a pending action can be retried after reconnecting.
Opening Play checks for an active adventure in the current vault so you can continue
that world’s session.

Adventure Mode is now chosen from the Play page. Starting a solo session does not need it. See [Solo Sessions](/help#help/solo-session) and [Adventure Artwork](/help#help/adventure-artwork).

## Playing in your existing world

Before an opening, action, dice resolution or background rumour generation, Oracle looks up relevant local Vault records and combines them with your adventure's committed discoveries. Existing Vault facts take priority over provisional details. Dated exploration keeps future and uncertain information distinct, and GM notes remain hidden preparation rather than character knowledge. Oracle can still make mistakes; review discoveries before saving them to campaign canon.

In **Enter Your World**, a few hidden situations are already unfolding around your character. They show up as small details, such as tracks, a closed shop, nervous locals, a posted notice or overheard talk, and you can ignore or follow any of them. If several turns pass quietly, Oracle adds one such detail to the scene. A detail never becomes a quest by itself; situations only develop through your actions or time passing in the story.

If world information cannot be loaded, generation stops so you can retry. Your committed progress, action draft and any recorded dice result remain available. Restore a missing selected character, location or source record, or edit your selection, before retrying. If no opening has been committed, use **Retry opening**; this is also available after reopening the adventure. A successful lookup with no matches can continue with provisional details. Optional rumour generation can use a local fallback after its world lookup succeeds. AI generation needs an available, configured Oracle; inspecting existing play remains local.

## Completing a story arc

When you achieve or conclude a pursued adventure goal with committed world facts, Adventure Mode shows a one-time completion panel summarising what changed and any remaining open threads. Dismissing it never deletes your progress or closes the world:

- **Continue exploring**: closes the panel and keeps your current adventure session active so you can follow remaining leads or explore freely.
- **Find another adventure**: closes the current view and returns to the Adventure start and archive screen without archiving the session, so it stays active to resume later.
- **Finish for now**: acknowledges the completion and archives the current session. You can still read or resume archived adventures from the Archive list.

## ESSER checks and Strikes

When the vault plays the ESSER system, the Oracle can ask for an ESSER check instead of a plain outcome. Choose **Roll check** and the app rolls the d20 for you, adds your character's bonus from their sheet and works out the result. The Oracle never chooses the dice or bonuses, and the free-text outcome box is hidden while a check is waiting.

A **Strikes** panel lists any Strikes the Oracle proposes:

- A Strike is applied to your sheet automatically only after you lose an opposed check.
- Any other Strike, and any recovery, asks first. Choose **Apply to sheet** or **Dismiss**.
- **Rest** recovers one Strike. Milestones are never awarded automatically.

If a sheet update fails, the Strike stays pending so you can try again. Other game systems are unchanged.
