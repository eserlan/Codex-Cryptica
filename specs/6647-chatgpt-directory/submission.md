# Submitting to ChatGPT's plugin directory (#6647)

Everything the maintainer pastes or uploads in OpenAI's portal. The plan is in [mini-spec.md](./mini-spec.md). OpenAI's rules were read on 30 December 2026: [submission](https://developers.openai.com/plugins/deploy/submission), [review](https://developers.openai.com/plugins/deploy/app-review), [guidelines](https://developers.openai.com/plugins/plugin-guidelines).

## Package

[`plugin/`](./plugin) holds the manifest, with the listing texts and test cases, and the server settings. Build the ZIP from the repository root. The logo is a JPEG in spite of its name, so the package calls it `.jpg`.

```bash
out=$(mktemp -d) && mkdir "$out/assets"
cp specs/6647-chatgpt-directory/plugin/*.json "$out"
cp apps/web/static/logo.png "$out/assets/logo.jpg"
(cd "$out" && python3 -m zipfile -c codex-cryptica-plugin.zip plugin.json mcp.json assets)
echo "$out/codex-cryptica-plugin.zip"
```

Still to add before submitting:

- `publication.countries`, if the listing should not be available everywhere.
- `developerName` is replaced by the name OpenAI verified.

## Question to OpenAI support

Send this as soon as the portal shows a plugin ID.

> **Subject:** Reviewing a plugin that has no user accounts (plugin ID: …)
>
> Hello,
>
> We are preparing to submit Codex Cryptica, a campaign manager for tabletop roleplaying games. Before we do, we would like to check how you review a plugin that has no user accounts.
>
> Codex Cryptica stores each user's data in their own browser. There is no username or password. Our MCP server uses OAuth with dynamic client registration. When a user connects, our sign-in page opens Codex Cryptica in the same browser, and the user chooses Allow there. The server then passes tool calls to that user's own copy of the app, and to nothing else.
>
> A reviewer can test all of this without credentials. If their browser has no data yet, the Allow window has a "Use a sample world" button, which creates sample data in a few seconds. The test cases use that sample.
>
> 1. Is this acceptable instead of a demo account with a login and password? If so, what should we enter in the reviewer credentials fields?
> 2. Which OAuth callback addresses will the published plugin use, in ChatGPT and in Codex? Our server accepts only exact addresses, so we want to add the right ones before review.
> 3. Do reviewers test in one browser, where the plugin and our web app can be open side by side?
>
> Thank you.

## Reviewer sign-in instructions

> No account or password is needed. Codex Cryptica stores data in the browser, so use ChatGPT on the web and Codex Cryptica in the same browser profile.
>
> 1. Choose Connect in ChatGPT. Our sign-in page opens.
> 2. Choose "Open Codex Cryptica to allow this".
> 3. Choose "Use a sample world". This creates a vault called Sample World with seven entries. The button appears when the open vault is empty. If you do not see it, close the window, create a new vault in Codex Cryptica, and connect again.
> 4. Choose Allow. If the browser asks about notifications, allow them, so that ChatGPT can reach the app when its tab is in the background. Otherwise keep the tab open.
> 5. Return to ChatGPT and start a new chat.
>
> The video shows the eight test cases on a connected Sample World. ChatGPT is on the left and Codex Cryptica on the right. It does not show these connection steps.
>
> Run the test cases in order, each in a new chat, because ChatGPT otherwise answers from what it read before. Cases 3 to 5 change the sample. To start again, delete the vault in Codex Cryptica and connect again. The image tools need the Codex Cryptica tab in front.

## Tool hints

OpenAI's pages disagree on whether a justification is still needed. Use these if the portal asks. `openWorldHint` is `false` for every tool: each one reaches only the vault that the user allowed, and none searches the web, publishes anything or contacts other people.

| Tool                        | Read-only | Destructive | Why                                                                                                       |
| --------------------------- | --------- | ----------- | --------------------------------------------------------------------------------------------------------- |
| `search_entities`           | yes       | no          | Returns matching entries.                                                                                 |
| `get_entity`                | yes       | no          | Returns one entry.                                                                                        |
| `list_labels`               | yes       | no          | Returns the labels in use.                                                                                |
| `list_entity_images`        | yes       | no          | Returns details of an entry's images.                                                                     |
| `get_image_transfer_status` | yes       | no          | Returns the state of a transfer.                                                                          |
| `get_entity_image_preview`  | yes       | no          | Returns a small copy of an image.                                                                         |
| `export_entity_image`       | yes       | no          | Returns an image. A temporary copy may be held in memory for up to 120 seconds. The vault stays the same. |
| `create_entity`             | no        | no          | Adds an entry. Changes no existing text.                                                                  |
| `create_relationship`       | no        | no          | Adds a connection. Removes none.                                                                          |
| `request_image_transfer`    | no        | no          | Opens a temporary transfer. Another tool attaches the image.                                              |
| `update_entity`             | no        | yes         | Replaces one field of an entry.                                                                           |
| `update_entity_labels`      | no        | yes         | Can remove labels.                                                                                        |
| `move_entity`               | no        | yes         | Replaces the entry's parent.                                                                              |
| `add_entity_image`          | no        | yes         | Can replace the entry's main image.                                                                       |
| `update_entity_image`       | no        | yes         | Can replace an image or its details.                                                                      |
| `detach_entity_image`       | no        | yes         | Removes an image from an entry.                                                                           |

## Test cases

The five positive and three negative cases are in [`plugin/plugin.json`](./plugin/plugin.json).

On 30 December 2026 the tool calls behind the positive cases gave the expected results on the sample world, against a local relay and app. That does not show which tools ChatGPT chooses, or how it words the answer.

On the same day the maintainer ran all eight in ChatGPT against production, and the results were as expected. The expected texts now also cover what ChatGPT adds by itself. Later that day all eight passed again in ChatGPT for the video, each in a new chat, starting from an unchanged sample. Every change showed in the open app without a reload.

After the tool change in #6740, case 5 and a move passed again in ChatGPT. The maintainer has also used the connection from a phone throughout development.

In Codex CLI, cases 1 and 2 and the three negative cases passed, over the connection already made in ChatGPT. Case 5 sent the right call, but it needs approval, which the non-interactive mode cannot ask for. **Not tested in Codex: cases 3 and 4, and a change that is carried out.**

**Submitted for review on 30 December 2026, as version 1.0.0.**

## Before submitting

- [x] Production relay and `chatBridge` are live (`apps/workers/mcp-relay/RUNBOOK.md`).
- [x] `/support` and the new privacy policy and terms are on codexcryptica.com.
- [x] The relay accepts the callback address that the portal shows for the plugin (`LISTING_CALLBACK`), and still the one for servers added by hand. Codex CLI used the connection made in ChatGPT, and asked for no other.
- [x] `MAX_NEW_PER_DAY` is high enough. Production allows 2,000 new connections a day.
- [x] The portal has confirmed the domain.
- [x] The scan of the tools has no findings. It flagged `update_entity_labels` and `move_entity` for asking for more than they need, until they stopped asking for `revision` and `requestId` (#6740).
- [x] All eight cases pass in ChatGPT. Codex is tested in part, see above.
- [x] The video shows the eight cases. OpenAI asks for the test cases and how the plugin works. We found no mention of sign-in, so the connection is explained in the reviewer instructions instead.

## During the review

- [ ] Multi-vault access stays switched off in production: `MULTI_VAULT_ENABLED` on the relay and `chatBridgeMultiVault` in the app. The listing and the second negative case rule it out. The code is in `staging`, switched off.
- [ ] The production relay is not deployed from `staging`. #6707 changes the `cursor` field of three tools and adds `expectedVaultId` to the tools that change entries, also with the switch off. The relay that was scanned is on `fix/relay-simple-changes-live` (`3d7acc080`), so build urgent fixes from there.
- [ ] Someone reads the email of the OpenAI account. A slow answer can count against the plugin.

## After approval

- [ ] Point **Connect ChatGPT** in CC at the listing.
- [ ] Release multi-vault access as a new version. It needs its own scan and review, a new listing text and a new second negative case.
