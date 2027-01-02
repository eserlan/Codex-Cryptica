---
id: connect-claude
title: Connect Claude
description: Let Claude read and edit one of your vaults, step by step, and what to do when connecting does not work.
icon: icon-[lucide--plug]
tags: [claude, mcp, connector, connect, ai, privacy, setup]
---

# Connect Claude

Claude can look things up in your vault and add to it while you chat. This is still being tested. You can use it if **Settings → AI** lets you choose between ChatGPT and Claude.

It works like [connecting ChatGPT](/help/connect-chatgpt), and shares the same things: every entry in the vault you connect, including drafts, entries hidden from players and GM-only lore, and its images. Claude can also create, rename, move and edit entries, and [create, change and remove relationships](/help/connect-chatgpt), and its changes are saved at once.

What it reads goes through our Cloudflare relay to Anthropic, the company behind Claude. The vault itself stays in your browser. The [privacy policy](/privacy) says what we keep.

## Before you start

- Use Claude on the web, in the same browser as Codex Cryptica.
- Every Claude plan can add a connector of its own, and the free plan allows one. In a Team or Enterprise plan, an owner has to add it. [Read Claude's guide](https://claude.com/docs/connectors/custom/add-unlisted).

## Connect

1. Open the vault you want to share, then open **Settings → AI** and choose **Claude**.
2. Choose **Open Claude connectors**. In Claude, select **Add**, then **Add custom connector**.
3. Copy in the name and server URL from Codex Cryptica, and select **Continue**.
4. If Claude asks how to sign in, choose **OAuth** with **Automatic registration (DCR)**. Select **Add**, then **Connect**.
5. On the page that opens, choose **Open Codex Cryptica to allow this**.
6. Check the vault name, then choose **Allow**. If your browser asks about notifications, allow them, so that Claude can use the vault while Codex Cryptica is in the background or closed.

To try it, start a new chat in Claude, turn on the connector under the plus button and ask about your vault.

## Connect Claude Code

Claude Code runs on your computer instead of the web. Use it on the computer where you have Codex Cryptica open.

1. Copy the server URL from **Settings → AI**, as above.
2. In a terminal, run `claude mcp add --transport http codex-cryptica <server URL>`.
3. Start Claude Code, type `/mcp`, choose **codex-cryptica** and sign in.
4. On the page that opens, choose **Open Codex Cryptica to allow this**. Check that it says **Claude Code** and names the right vault, then choose **Allow**.

Choose **Allow** only if you just started this yourself. The answer goes to a program on your computer, and we cannot check which one it is.

## One chat app at a time

A browser keeps one connection. Connecting Claude or Claude Code ends a connection with ChatGPT in that browser, and the other way around.

## Images

Claude can see the images in your vault. It cannot send one from the chat into your vault by itself. When you ask it to add an image, Codex Cryptica asks you to choose the file. Images only work while Codex Cryptica is open in front.

## If something goes wrong

- **Claude does not show Add custom connector:** in a Team or Enterprise plan, ask an owner to add it.
- **The request has expired:** it lasts ten minutes and works once. Connect again from Claude.
- **Codex Cryptica opens without your vault:** Claude is open in another browser. Vaults stay in the browser you made them in, so use Claude there to connect.
- **Claude says the connection is paused:** open the vault you connected.
- **Something else:** most of the advice in [Connect ChatGPT](/help/connect-chatgpt) applies to Claude too.
