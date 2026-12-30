# Privacy Policy

Codex Cryptica is designed with a **privacy-first, local-first** philosophy. We believe your campaign data and creative work belong to you, not us.

## 1. Data Storage

By default, all data you create in Codex Cryptica (lore, chronicles, images, maps, and world configuration) is stored exclusively in your browser's **Origin Private File System (OPFS)** — a private storage area built into your browser, similar to a folder on your hard drive, but one only Codex Cryptica can open. It never leaves your device unless you explicitly export it, sync it to a folder, back it up, publish or share it, connect a chat app, or use an AI feature.

- **No Server Storage by Default:** We do not host your campaign data on our servers unless you turn on Cloud Backup, join a shared vault, or publish or share something yourself.
- **User Control:** You have full control over your data. Clearing your browser cache or deleting the application storage will remove your data.

## 2. Local Folder Synchronization (Optional)

You may choose to synchronize your campaign with a folder on your computer.

- **Direct Access:** This mirrors your internal data to a directory you select using the Web File System Access API.
- **Third-Party Providers:** If you choose a folder managed by a third-party service (like Google Drive, Dropbox, or iCloud), those providers will handle the transmission of your data according to their own privacy policies. With this option, Codex Cryptica does not communicate with these providers itself.

### Google Drive (Optional)

You can also connect your own Google Drive. Your browser then sends a copy of the vault straight to your Drive when you choose to save. We do not receive or store that copy. Google handles it under your agreement with them.

### Codex Cryptica Cloud Backup (Optional)

Cloud Backup is off until you turn it on for a vault and agree to the consent screen. After that, changes are saved to the backup automatically.

- **What we store:** the vault's entries and notes, including hidden entries and GM-only lore, its labels, maps, canvases and session journals, and the images they use. Adventures and their kept illustrations are included only if you agree to that separately.
- **Where:** on Cloudflare, our hosting provider.
- **Who can read it:** the backup is **not end-to-end encrypted**, so we and our hosting provider are technically able to read it. We do not sell it, pass it on to anyone else, or use it to train AI.
- **Keep your key and links private:** anyone with your recovery key or group link can reach the stored copy.
- **What we look at:** we see a list of backups with each vault's title, size, number of entries and last backup time. We use it to run the service and to help you find a lost backup. Support opens the contents only if you give us your recovery key.
- **How long:** until you delete it. **Turning Cloud Backup off stops new saves but keeps the stored copy.** To remove it, choose **Delete backup** in Settings → Vault.
- **Shared vaults:** if you share a vault with a group, everyone with the link can read and change all of it. We also store the names that members type, and an ID for each member's device. Deleted entries stay in the group's trash, and restore points are kept, for 30 days. They are removed the next time the vault is saved after that.

## 3. AI Features (Optional)

If you use any AI feature (Lore Oracle chat, entity generation/revision, connection suggestions, Image Generation), your data is processed as follows:

- **OpenAI:** Most AI features route through OpenAI's API by default. This includes conversational features (Lore Oracle chat, entity revisions, generator sessions) as well as one-shot analysis and generation features (such as detecting potential connections between entities, or generating a new entity related to an existing one).
  - For conversational features, requests can include a conversation/interaction identifier so follow-up turns can reference earlier context without resending it.
  - For one-shot features, each request is sent and processed independently, with no ongoing conversation identifier.
- **Google Gemini:** Used for Image Generation, and as an automatic fallback for other features if OpenAI is unavailable. Snippets of your current campaign context (entities and chronicles) are sent to Google's Gemini API in these cases.
- **Data Usage:** According to Google's and OpenAI's standard API terms, data sent via their paid/tier-based APIs is typically not used to train their global models.
- **Opt-out:** You can disable all AI features by enabling "AI Disabled" in the settings.

### Connecting a Chat App (Optional)

You can connect ChatGPT or, where Settings offers it, Claude. A connected chat app can ask for any entry in that vault, including drafts, hidden entries and GM-only lore, and it can change entries.

- **What passes through:** The chat app's requests and your browser's answers go through our Cloudflare relay to the company behind it: OpenAI for ChatGPT, Anthropic for Claude. The relay holds them in memory while it passes them on, and does not store them. **Allow** also lets it see and download the vault's images and add new ones, but only while Codex Cryptica is open in front. Those images stay in the relay's memory for up to two minutes. Connections you made before this was included keep the choices you made then.
- **What we store:** hashed keys, the name and ID of the connected client, expiry times and, if you allow notifications in your browser, the address it gives us for waking it, so that the chat app can get answers in the background. We delete this when you disconnect, or after 30 days without use. The sign-in record of the client can remain for up to 30 days after its last use, but gives no access once you disconnect.
- **Limits:** We use Cloudflare Turnstile and your network address to prevent abuse when you connect. We count new connections per day, without saying whose they are.
- **What OpenAI or Anthropic does with it:** They handle what their app reads under your own agreement with them, not under ours.
- **Stopping:** You can disconnect at any time in Settings → AI. Turning AI off or deleting the vault also ends the connection.

## 4. Analytics and Telemetry

**Nothing inside your vault is ever tracked.** Creating, editing, connecting, or deleting anything in your campaign — lore, chronicles, entities, maps — generates no analytics of any kind.

Tracking is limited to our public marketing and generator pages (the pages you land on from search engines or ads, before you have a vault open):

- **Cloudflare Web Analytics:** Anonymous, cookie-free pageview counts across the site.
- **Cloudflare Zaraz:** Anonymous funnel events on marketing/generator pages only — a page visit, starting or completing a generator, and the moment you choose to save generated content to your vault (including whether that content had links to other entities). We also record campaign parameters and, when a referral is clearly from an identified AI assistant such as ChatGPT, Perplexity, Copilot, Claude, or Gemini, the assistant category and landing page. We keep only the recognised source category, not the referrer's path or query string. None of these events include your generated content, campaign data, or anything that happens after you land in the app.

- **Artwork catalogue counts.** When enabled, completed public generations can send up to three anonymous observations to our Cloudflare Worker to help prioritise new illustrations. Public aggregate counts include broad subject and appearance categories, genre, catalogue match or gap, public artwork ID if matched, catalogue and matcher versions, environment and last observation time. Names, prompts, generated passages and tracking IDs are excluded. The Worker uses connection information for rate limiting and keeps it out of these counts. Global Privacy Control disables this reporting, and so does the feature flag that controls it. Do Not Track is not used, because browsers often turn it on by default.

- **Artwork gap cues.** When a completed public generator result does not have an exact illustration match (a miss, partial match, or fallback), the same reporting can send normalised visual tags derived from curated generator options and AI-reported 1–2 word visual cues (for example `"paladin"`, `"bounty-hunter"`, `"rusted-chains"`, `"wicker-pack"`, or `"warforged"`) to our aggregate `artwork_gaps` table alongside subject type, genre, environment, and hit counts. Public generators never send raw free-form notes or sentences, titles, explicit character or place names, generated passages, emails, URLs or bare domains, `@handles`, or digits and phone numbers. On-device targeted scrubbing strips title words, explicit names, capitalised proper-name tokens and multi-word name phrases from user inputs, unmapped capitalised names in generated text, and PII patterns (emails, URLs/domains, `@handles`, and digit-bearing tokens), as well as malformed custom taxonomy inputs. Clean lowercase 1–2 word visual descriptors emitted by the AI model can survive even if a matching lowercase word also appeared in a context field or custom taxonomy box (note that an entirely lowercase proper noun typed in free-form or custom input and echoed lowercase by the AI cannot be distinguished locally from a common descriptor). Aggregate gap rows are stored from `hits = 1` until resolved or manually purged by an operator (there is currently no automated 180-day purge or multi-day k-threshold). The same opt-outs apply: Global Privacy Control (`navigator.globalPrivacyControl`), automated browser detection (`navigator.webdriver`), and the feature flag; Vault and Solo Adventure sessions never report here.

When you explicitly choose **Share** on a generated result, the selected text is copied to a public, immutable snapshot hosted in Cloudflare R2. This is separate from your local vault and is not added to search results. If the link was created in the same browser, you can revoke that snapshot from its public page.

## 5. Third-Party Services

- **Web Fonts:** We may load fonts from Google Fonts.
- **Icons:** We use icon sets which are bundled with the application.
- **Publishing Verification:** When you create a public guest snapshot, we use Cloudflare Turnstile to prevent automated abuse of the publishing service. Turnstile processes limited browser and network signals as described in the [Cloudflare Turnstile Privacy Addendum](https://www.cloudflare.com/turnstile-privacy-policy/).

## 6. Changes to this Policy

We may update this policy to reflect changes in our storage architecture or feature set. The principle of "Local-First" will remain our core commitment.

---

**Last Updated:** December 2026
