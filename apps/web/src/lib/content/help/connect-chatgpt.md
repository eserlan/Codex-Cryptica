---
id: connect-chatgpt
title: Connect ChatGPT
description: Let ChatGPT read and edit one of your vaults, step by step, and what to do when connecting does not work.
icon: icon-[lucide--plug]
tags: [chatgpt, mcp, connect, ai, privacy, setup]
---

# Connect ChatGPT

ChatGPT can look things up in your vault and add to it while you chat. This is a trial, so you only see it in **Settings → AI** if it is turned on for you.

## What you share

ChatGPT can read every entry in the vault you connect, including drafts, entries hidden from players and GM-only lore. It can also create, rename, move and edit entries, and create, change and remove relationships. Its changes are saved at once, without asking you in Codex Cryptica first.

It can also see and download the images in that vault, including ones hidden from players, and add new ones. This only works while Codex Cryptica is open in front.

What it reads goes through our Cloudflare relay to OpenAI. The vault itself stays in your browser. We do not store what passes through; images stay in the relay's memory for up to 120 seconds. The [privacy policy](/privacy) says what we do keep.

## Before you start

- Use ChatGPT on the web, in the same browser as Codex Cryptica.
- Not every ChatGPT plan can add a custom MCP server. If you see **Add custom MCP server** in step 2 below, yours can. In an organisation, an admin may have to allow it. [Check OpenAI's current rules](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt).

## Connect

1. Open the vault you want to share, then open **Settings → AI**.
2. Choose **Open ChatGPT plugins**. In ChatGPT, select the plus button, then **Add custom MCP server**.
3. Copy in the name, description and server URL from Codex Cryptica, and choose **OAuth** to sign in.
4. Select **I understand and want to continue**, then **Create as a plugin**. Install or connect it when ChatGPT offers to.
5. On the page that opens, choose **Open Codex Cryptica to allow this**.
6. Check the vault name, then choose **Allow**. If the vault is empty, you can choose **Use a sample world** first, which makes a new vault with a few entries to try. This covers everything ChatGPT can do with the vault, so there is nothing else to turn on.
7. If your browser asks about notifications, allow them. It needs them to wake Codex Cryptica when ChatGPT wants something. ChatGPT then continues by itself.

To try it, start a new chat in ChatGPT, type **@**, pick the plugin and ask about your vault.

## While you are connected

- ChatGPT can use the vault while Codex Cryptica is in the background or closed, and you get a notification each time. If you did not allow notifications, keep the tab open, or choose **Allow notifications** in **Settings → AI**.
- A browser keeps one connection, so connecting again, or connecting Claude, ends any other one in that browser.
- Opening another vault pauses ChatGPT. It continues when you open the connected vault again.
- Changes that ChatGPT makes in the background wait on this device until you open the vault. A change to an entry that you are editing waits until you close it. **Settings → AI** shows waiting and held changes for the open vault, counts of changes waiting in other vaults on this device, recent outcomes, and local-device status separately from Cloud backup (pending changes stay on this device until applied). If the connection ends or AI is turned off first, they are not added by themselves; go to **Settings → AI** to add, copy, **Save a copy** (as a local text file — keep it away from players, as it may include GM-only lore, hidden entries, or hidden relationships), or discard them. Once a write is in progress, **Discard** cannot cancel until it finishes.
- The connection ends when you choose **Disconnect**, turn AI off, delete the vault, or do not use it for 30 days.

## Change or remove a relationship

Ask ChatGPT to change the type or label of a relationship, hide it from players or show it, or remove it. Only the one you mean changes, even when the same two entries have several.

- It cannot turn a relationship around. Ask it to remove that one and create a new one instead.
- Hiding a relationship also takes it off your own graph. To keep it there but away from players, edit the connection yourself and choose **GM only**.
- It cannot show players a relationship that is marked GM-only. Only you can do that.
- If you changed the relationship after ChatGPT read it, your version stays and ChatGPT has to read it again. If its change was waiting on this device, **Settings → AI** lists it, so that you can copy or discard it.

## If something goes wrong

- **ChatGPT does not show Add custom MCP server:** your plan probably does not allow it. In an organisation, ask your admin.
- **The request has expired:** it lasts ten minutes and works once. Connect again from ChatGPT.
- **The page says 429 or too many attempts:** wait a minute, then try again.
- **Allow says that a check could not run:** an ad or script blocker may stop it. Allow challenges.cloudflare.com, then choose **Allow** again.
- **No more new connections can be made today:** we limit how many are made each day. Try again tomorrow. Existing connections keep working.
- **Codex Cryptica opens without your vault:** ChatGPT is open in another browser. Vaults stay in the browser you made them in, so use ChatGPT there to connect.
- **ChatGPT says the connection is paused:** open the vault you connected.
- **ChatGPT does not know a new tool:** open the plugin on ChatGPT's plugins page, select **Refresh**, then start a new chat.
- **Relay mismatch warning or unsure which vault is connected:** open **Connection diagnostics** in **Settings → AI** to check the active vault, environment (`production` or `staging`), relay origin and session status.
