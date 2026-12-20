# Solo Adventure Mode Staging Checklist (`#6101` / `#6113`)

Manual smoke checklist to run against a real Oracle provider on staging before releasing Solo Adventure Mode broadly.

## 1. Fresh-Device Start & Immersion

- [ ] Open `/play/solo` in a clean incognito window (no prior vault). Confirm no workspace sidebar/graph chrome appears and there is no horizontal overflow at `1440×900` and `390×844`.
- [ ] Start a new adventure with a preset character and custom premise; verify the opening scene streams cleanly and `1 turn` is recorded.
- [ ] Try **Surprise me** and verify cancellation restores the form without leaving a dangling partial save.

## 2. Continuity, Ask GM & Spoiler Safety

- [ ] Play 3–5 turns that introduce an NPC, gain an item, and open an objective. Confirm the NPC, item, and objective persist in the live narrative and after a hard reload.
- [ ] Switch to **Ask GM** and ask a factual question and a secret/hypothetical question. Confirm turn count and elapsed time do not advance and hidden GM plots are not revealed.
- [ ] Open **Journal** (`Discoveries`, `Situation`, `Recap`, `Character`) on desktop and mobile. Confirm zero editor links, `0` renders distinctly from `Unknown`, and `Escape` closes the sheet and restores focus/scroll.

## 3. Completion, Published Launch & Full GM Switch

- [ ] Complete a major objective and verify the completion recap shows spoiler-safe counts/highlights and launches a continuation or fresh run cleanly.
- [ ] Launch _The Last Grind_ via **Choose an adventure**; confirm `Playable package` vs `Premise` labels are clear and no import wizard or GM secrets appear.
- [ ] Generate a module on `/generators/adventure-generator`, click **Play this adventure**, verify URL is `/play/solo?launch=pending`, and reload after turn 1 to confirm no duplicate generation.
- [ ] Draft text in the solo composer, open **Open in full AI GM**, choose **Stay in solo play** (draft preserved), then confirm switch, play 1 turn in `/adventure`, click **Return to solo**, and verify turn count and state stay synced after reload.

## 4. Recovery & Classic Compatibility

- [ ] Simulate a transient provider error (offline or throttled proxy) and confirm retry commits once with the composer draft intact.
- [ ] Verify `/play`, `/dice`, `/adventure`, and existing classic vaults continue loading normally with solo saves isolated under `codex_solo_adventure_library_v1`.

## Remaining Limitations

- Automated E2E verification (`apps/web/tests/solo-adventure-journey.spec.ts`) mocks Oracle responses locally; real-model phrasing variance, artwork generation latency, and shared-proxy rate limits require this staging pass.
- Solo saves live in device-local browser storage with manual JSON backup export rather than cross-device cloud sync.
