---
name: promo-video
description: Record and edit 15–30s promotional videos (9:16 portrait and optional 16:9 landscape) of live Codex Cryptica features and generators using genuine browser screen recordings, genre-matched captions, cursor highlights, and FFmpeg post-processing.
---

# Promo Video Capture & Editing

Produce 15–30-second social media videos (YouTube Shorts, Instagram Reels, TikTok, Bluesky, and optional 16:9 YouTube) from **genuine browser screen recordings** of Codex Cryptica.

## Hard Rules

1. **Authentic footage only**: Record the actual app with `chrome-devtools` (`screencast_start` / `screencast_stop`), on production, staging or the local dev server (see [Local capture](#local-capture)). Wherever you record, the demonstrated feature MUST already be live in production, and every link, caption and closing card MUST use the production URL (`https://codexcryptica.com/...`), never staging or localhost. Never recreate UI with mock HTML, static screenshots with fake interactions, or AI-generated imagery. If screen recording is unavailable, stop and report the limitation.
2. **Match the target aspect ratio at capture time**:
   - **9:16 Portrait**: Use `emulate` with `viewport: "540x960x1.5,mobile,touch"` before recording so the responsive layout renders natively in portrait with zero horizontal text clipping. The recording comes out at `540×960`.
   - **16:9 Landscape**: Use `resize_page` (`1920×1080`) before recording.
   - **The real Chrome window limits the recording.** Chrome records what its real window shows, and the emulated device is shrunk to fit it. In a window that is too small, the page lands in a corner of the frame at about a third of its size. See [Prepare the Browser](#2-prepare-the-browser) step 1.
3. **Match the Codex vault theme before recording**: If demonstrating **Add to my Codex** (or any vault handoff), open Application Settings → **Theme** beforehand and set the **World Genre Theme** to match the generator's genre (e.g., **Neon Night** for Cyberpunk, **Ancient Parchment** for Fantasy, **Wasteland** for Post-Apocalyptic, **Sci-Fi Terminal** for Sci-Fi), set **Dark**/**Light** appearance accordingly, and dismiss any first-run onboarding modal so the handoff lands cleanly.
4. **Never cover UI elements with captions**: Place captions in a dedicated top or bottom HUD band outside the scaled app viewport (e.g. scale `540×960` to `960×1706` at offset `(60, 172)` inside `1080×1920`, leaving `y=0..165` for captions).
5. **Visually verify every render**: Always generate a contact sheet (`ffmpeg` `tile`) of the final MP4 and inspect it before delivering.

---

## Workflow

### 1. Lock the 15–30s Beat Script

Before recording, outline a 5–8 beat script (~17–30s total; see `docs/devops/PROMO_VIDEO_SERIES_PLAN.md` for shipped examples at 17–24s). Put the payoff on screen within the first 2–3 seconds; it is fine to move a result shot from later in the take to the front in the edit. Beats 5 and 6 are optional; drop them first when trimming:

1. **Hook** (`~2–3s`): The generated result (or a clean hero view) + opening line.
2. **Inputs** (`~3–4s`): Select key options (role, territory, conflict, etc.). Speeding this up 2× in the edit is fine.
3. **Context & Generate** (`~3–5s`): Enter campaign context and click Generate (uncheck `AI LORE CO-AUTHOR MODE` beforehand if deterministic offline generation makes the capture faster and more reliable).
4. **Result Highlights** (`~4–5s`): Scroll smoothly through identity, crisis, secret, and immediate hook.
5. _(Optional)_ **GM Reference / Rival** (`~3s`): Show notable members, profile, or rival faction.
6. _(Optional)_ **Below-the-Fold Value** (`~3s`): Scroll to the _How to use_ GM tips, _Further Reading_, and _FAQ_ below the generator.
7. **Codex Handoff** (`~3–5s`): Click **Add to my Codex** and show the imported entry in the genre-matched Codex vault.
8. **Closing Card** (`~2.5–3.5s`): Dimmed final vault frame with tagline and `codexcryptica.com`.

Write the captions **after** the take: AI output differs on every run, so match the captions to what was actually generated.

### 2. Prepare the Browser

1. **Check the real window before anything else.** Clear emulation (`emulate(pageId)` with no viewport) and read `innerWidth`, `innerHeight` and `devicePixelRatio`. The page area in device pixels (`innerHeight × devicePixelRatio`) must be at least the emulated frame height (`960 × 1.5 = 1440`). If it isn't, ask the operator to move Chrome to the largest screen and maximise it. You cannot move windows between screens yourself.
2. Open the vault once, dismiss any first-run modal, and set the matching **World Genre Theme** in Settings → Theme.
3. **Prepare the mobile vault view** at the portrait emulation size, because the handoff lands there. Skip the mobile tour ("Views & Tools" → **Skip**) and close the Lore Oracle panel (**Close panel**). On a phone-sized screen, an open Oracle panel covers the whole vault, and the panel stays open across reloads.
4. Navigate to the target page (e.g. `https://codexcryptica.com/generators/<slug>`).
5. Set portrait emulation **before** filling in anything: `emulate(pageId, viewport="540x960x1.5,mobile,touch")`. Changing the emulation reloads the page and resets the form.
6. **Clean the Session Hub.** Generator drafts persist across all generator pages in the tab's `sessionStorage` key `SESSION_DRAFTS` (`{ version, entities[], provenance{}, nextOrder }`), with `reuseEnabled: true`. The AI reuses them as context, so stray drafts from rehearsals leak names into the new result. Before each take, filter `entities` (and the matching `provenance` keys) down to the drafts you want as context, such as the previous episode's NPC, then reload. The hub can look empty in a snapshot taken before the page finishes loading, so check the storage itself.
7. Wait for the local generator to finish initialising (poll until the Generate button is enabled; on the dev server, Vite's first load can take a minute).
8. On localhost, hide the dev-only **Debug Log** badge before recording (`button` whose text starts with `Debug Log` → `style.display='none'`), and again after every navigation.
9. Uncheck `AI LORE CO-AUTHOR MODE` if using deterministic offline generation.
10. Measure exact element centres via `evaluate_script` (`getBoundingClientRect()`) so cursor-ring overlays land dead-centre on controls.

### 3. Record & Map Timestamps

1. Call `screencast_start(pageId)` **without** `filePath`. The tool only writes inside its own workspace roots and refuses paths like `~/Videos`. It saves to `/tmp/chrome-devtools-mcp-*/screencast.mp4`; copy that file out afterwards.
2. Before the real take, record a 2-second test clip and `ffprobe` it. Frames must be `540×960` with the page filling the whole frame. Load the page fully before the test, because a page still loading records as a blank frame.
3. Execute the script beats with smooth scrolls (`scrollIntoView({ behavior: 'smooth', block: 'start' | 'center' })`) and ~2s holds on readable sections.
   - **Dropdowns**: `fill` does not change the generator `<select>` controls. Set them by script instead: `s.focus()`, a short pause, `s.value = <option value>`, then `s.dispatchEvent(new Event('change', { bubbles: true }))`. Focusing first gives a visible beat for the cursor ring.
   - **Textareas**: type visibly in chunks using the native setter (`Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set`) followed by an `input` event.
   - **Naming in campaign context**: the AI treats a name in the context as a different person or place unless told otherwise. Write it as "This NPC is Brandar himself… Name him Brandar" or "This tavern is the Rusty Lantern Inn… Name it the Rusty Lantern Inn".
   - Split the take into several `evaluate_script` calls (inputs and generate, then the result pass, then the handoff). Return `Date.now()`-based marks from each call to help find cut points, but expect several seconds of tool latency between `screencast_start` and the first action. Take the final cut points from the contact sheet, not the marks.
   - **Smooth scrolls**: never follow `scrollIntoView({ behavior: 'smooth' })` with an instant `scrollBy`/`scrollTo`; the instant call cancels the smooth scroll and the frame barely moves. Use `block: 'start'` and leave headroom with CSS `scroll-margin-top` if needed.
   - **Knowledge Graph (mobile)**: the graph toolbar buttons are named by `title`, not `aria-label` (`Graph Controls`, `Fit to Screen`, `Redraw Layout`, `Enter Connect Mode (C)`). **Fit to Screen** and connecting close the toolbar, so reopen **Graph Controls** before each action. Connect mode is link button → tap source node → tap target node; drive the taps with `cy.$id(id).emit('tap')` (Cytoscape `tap` handlers) and record each node's `renderedPosition()` plus the container offset for cursor rings. New edges are labelled "neutral"; tap the edge (`edge.emit('tap')`) to open the edge editor, type a label, pick the nature (Hostile draws a red edge) and press **SYNC DATA**. A new node can land on top of another, so press **Redraw Layout**, then **Fit to Screen**, before the reveal. On mobile, tapping a node opens Zen mode (a good full-screen read of the entry and its connections); **Find in graph** opens the entry panel over the graph instead of showing the graph.
4. **Rehearsals write real data.** **Add to my Codex** creates a real vault entry even in a rehearsal take. Before re-recording, remove the rehearsal entry (for example via the entry's **More** menu) so the real take does not create a duplicate. Confirm with the operator before removing anything you did not create in this session.
5. Call `screencast_stop(pageId)` and copy the recording into a local campaign directory **outside the repository** (e.g. `~/Videos/codex-promotions/<slug>/`), per the runbook. Never put raw or rendered video in the Git checkout, even under gitignored folders.
6. The recording is variable-frame-rate AV1 (frames are only emitted when the page changes). Convert it to constant 30fps before trimming: `ffmpeg -i raw.mp4 -vf fps=30 -c:v libx264 -crf 14 cfr30.mp4`.
7. Generate a 1fps timestamped contact sheet to get exact cut points (editing out all loading/waiting frames, e.g. the generation spinner and the vault's "Summoning chronicles" load):
   ```bash
   ffmpeg -y -i cfr30.mp4 \
     -vf "fps=1,scale=180:320,drawtext=text='%{pts\:hms}':x=4:y=4:fontsize=14:fontcolor=yellow:box=1:boxcolor=black@0.75,tile=12x7" \
     -frames:v 1 contact_sheet.jpg
   ```

### 4. Edit & Style in FFmpeg

- **Viewport framing (9:16)**: Scale `540×960` → `960×1706` (`flags=lanczos`), pad to `1080×1920` at `(60, 172)` with a dark theme background and a subtle `2px` accent border.
- **Genre-matched captions**:
  - _Cyberpunk_: `Noto Sans Mono Bold`, `38px`, `#22D3EE` (cyan), `#F472B6` (neon pink), `#F8FAFC` (white), with a `2px` neon divider at `y=164`, on `#060913`.
  - _Fantasy (Ancient Parchment)_: `Noto Serif Bold` (`/usr/share/fonts/noto/NotoSerif-Bold.ttf`), `46–52px`, two lines (cream `#F3E6C8` above gold `#E3B964`), a `2px` gold divider at `y=162`, on `#1a1410`.
  - _Historical / Sci-Fi_: Match the active theme's typography and accent palette.
  - Keep each caption line to about 35 characters and centre each line with its own `drawtext` (`x=(w-tw)/2`). Put caption text in `textfile=` files so apostrophes need no escaping.
- **Cursor highlights**: Overlay an anti-aliased RGBA ring PNG (`cursor_ring.png`) at the measured `(x, y)` coordinates (output = `60 + x·1.778`, `172 + y·1.778` for a 540×960 capture). Load the PNG with `-loop 1 -framerate 30` and `split` it once per use; a single-frame input runs out after its first overlays and later rings silently disappear.
- **Audio**:
  1. **Preferred**: Use a curated royalty-free track per genre from a local folder (e.g. `~/Music/codex-promo-audio/<genre>.mp3`), trimmed/faded with `ffmpeg` to match the final duration. Only use a track whose licence covers the target platforms; save the licence evidence in the campaign directory and add any required credit to the description (a credit is not a substitute for permission).
  2. **Fallback**: If no local track is provided, synthesize a genre-appropriate rhythmic/melodic bed (e.g., pure-Python `wave` bassline + arpeggio + pulse processed with `ffmpeg` `lowpass` / `aecho`, or `fluidsynth` if a `.sf2` soundfont is installed)—avoid bare flat sine pads. NumPy may not be installed, so keep the generator to the standard library (a Karplus–Strong pluck works well for fantasy). Keep audio unobtrusive so the video works muted, and note in the campaign directory that the bed is original.
- **Closing card**: Freeze the last clean vault frame with `tpad=stop_mode=clone:stop_duration=3`, dim via `eq=brightness=-0.45:saturation=0.75`, put an opaque dark band (`drawbox`, ~`0.8` alpha) behind the closing copy so dimmed UI text doesn't show through, and overlay the tagline + `codexcryptica.com`.
- **Shell and FFmpeg gotchas**:
  - In zsh, write variables as `${F}` inside filter strings. A bare `$F:t` or `$4:e` is read as a zsh modifier and silently mangles the filter.
  - FFmpeg 8 removed `-filter_complex_script`; pass a filtergraph file with `-/filter_complex edit.filtergraph`.

### 5. Verify & Deliver

1. Run `ffprobe` on each final MP4 to confirm resolution (`1080×1920` or `1920×1080`), duration (`15–30s`), and codecs (`h264` + `aac`).
2. Render a 20-tile contact sheet (`fps=20/<duration_seconds>,tile=5x4`, e.g. `fps=1.1` for an 18s Short) of the final MP4 and inspect it with your file-reading tool (`Read` in Claude Code, `read_file` in Antigravity) to verify:
   - Zero horizontal text clipping
   - Zero caption overlap with UI
   - Aligned cursor highlights (check a frame inside every ring's time window)
   - Clean theme match in the Codex vault
   - Crisp closing card
   - No dev-only UI (Debug Log badge) and no loading screens
3. Deliver the finished MP4(s), the raw browser capture path (in case external post-processing or music mixing is desired), a ready-to-post social media caption with the generator URL, and a preflight-validated `youtube.json` metadata file. Name the final file `short.mp4` to match the runbook's commands.

### 6. YouTube Publishing Prep (per `docs/devops/YOUTUBE_PROMO_PUBLISHING_RUNBOOK.md`)

When preparing a Short or video for YouTube:

1. Write `youtube.json` with `privacyStatus: "private"`, `madeForKids: false`, `containsSyntheticMedia: false` (since all UI footage is genuine), `categoryId: "20"` (Gaming), `language: "en"`, and **no `publishAt`** on the first upload.
2. For Shorts, keep the URL in `description` for reference and direct viewers to the **channel profile link** (Shorts descriptions don't render clickable links).
3. Run the runbook's local preflight (`jq` schema validation + `ffprobe` width/height/duration) before handing off to `youtubeuploader`. Never upload without explicit operator approval.

---

## Local capture

Recording against the local dev server lets a series vault and the local Oracle proxy stay under your control. It needs:

- **Servers**: `cd apps/web && bunx vite dev --port 5173 --strictPort` and `bun run dev:proxy` (Oracle proxy on `localhost:8787`; `apps/web/.env.local` sets `VITE_ORACLE_PROXY_URL=http://localhost:8787`). The proxy reads its keys from `apps/workers/oracle-proxy/.dev.vars`; a provider without a key there fails locally.
- **Browser allowlist**: the chrome-devtools MCP server must allow `http://localhost:5173/*`, `ws://localhost:5173/*` (Vite HMR) and `http://localhost:8787/*` via `--allowedUrlPattern`. Without them, the app either renders blank or can't reach the Oracle; blocked requests show up as `net::ERR_INTERNET_DISCONNECTED`. After changing the allowlist, reconnect the MCP server, then confirm only one `chrome-devtools-mcp` process for this session is running with the new flags. A stale instance with the old allowlist can keep blocking requests.
- **Storage is per origin**: vaults on `localhost:5173`, `staging.codexcryptica.com` and `codexcryptica.com` are separate. A series vault built on localhost exists only there.
