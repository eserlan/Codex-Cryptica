---
id: offline-sync
title: Offline Support & Local Folders
description: Understand local-first storage, folder mirroring, portable backups, and how those differ from Codex-managed cloud copies.
tags: [technical, sync, privacy, local-first, folder, backup]
rank: 16
---

# Offline Support & Local Folders

Codex Cryptica is designed as a **local-first** application. Your working vault lives on your device first, so you can continue building your world without an internet connection.

## Local Storage (OPFS)

By default, campaign data is stored in the browser's **Origin Private File System (OPFS)**.

- **Privacy:** local vault data is not uploaded merely because you use Codex.
- **Speed:** reading and writing the vault happens locally.
- **Persistence:** your work is saved automatically on the device as you edit.

Uploading only happens when you explicitly use a feature that needs it, such as an AI request, publishing, or an opted-in cloud destination.

## What Works Offline — and What Does Not

Two different things make Codex feel offline-capable, and they have different limits:

- **Your vault data** lives in OPFS on your device (see below). Once a vault has been opened and saved on this device, you can keep viewing and editing it without a connection; changes stay on the device until a sync or backup feature runs.
- **The app itself** is kept ready by a service worker that caches only the vault app's shell (its code and assets) after you have used a vault while online. Reloading a previously used vault offline therefore works. Public pages — the landing pages, `/tools`, `/generators`, `/blog` and similar discovery pages — are deliberately never stored in that cache, so they need a connection and always show the current published version rather than a stale copy.

After an update is published, the next visit picks it up automatically; you do not need to clear your browser cache. This offline behaviour is tested in Chromium-based browsers. Other browsers may differ in how they retain the app shell, but your vault data in OPFS is unaffected by that.

## Saving & Loading with Local Folders

You can mirror your internal vault to a folder on your computer. This is separate from Codex's app-managed **Cloud copy** setting.

> **Browser support:** local folder saving relies on the File System Access API.
>
> - **Chrome, Edge:** supported out of the box.
> - **Brave:** ships this feature disabled by default. If "Save to Folder" does not work, open a new tab, go to `brave://flags/#file-system-access-api`, set it to **Enabled**, and relaunch Brave.
> - **Firefox, Safari:** do not support this feature yet. Your vault still saves automatically to browser-local OPFS; you just cannot mirror it to a folder on disk until you switch to a Chromium-based browser.
>
> On any browser, you can still make a **Portable Backup** with **Settings → Vault → Portable Backup → Export Backup**, which downloads the vault as a `.codex.zip` file you can import elsewhere.

A linked folder supports several workflows:

1. **External backups:** keep a filesystem copy you control.
2. **External editing:** edit Markdown files with tools such as Obsidian or VS Code while Codex is closed, or when automatic mirroring is paused.
3. **OS-managed cloud mirroring:** choose a folder already managed by Google Drive for Desktop, Dropbox, iCloud, or another desktop sync client. Your operating system/provider then handles that cloud transfer.

### Optional Automatic Folder Mirroring

By default, your changes stay saved in your browser until you click **Save to Folder**. If you want edits saved in Codex Cryptica to write through to your linked folder automatically:

1. Open **Settings → Vault → Local Folder Mirror**.
2. Link a local folder and run **Save to folder** or **Load from folder** once so Codex Cryptica has a verified copy to compare against.
3. Turn on **Mirror edits to linked folder automatically**.

When automatic mirroring is enabled:

- **One-way protection:** Only changes saved inside Codex Cryptica are written to your folder. If a file was modified, deleted, or created outside Codex, mirroring pauses for that file instead of overwriting it. **Settings → Vault → Local Folder Mirror** (and **MIRROR PAUSED** in the top bar when using Full Toolbox mode) lets you jump straight to **Load from folder** or **Save to folder**.
- **Permission prompts stay explicit:** If the browser drops folder access after a restart, **Settings → Vault → Local Folder Mirror** (and **GRANT ACCESS** in the top bar when using Full Toolbox mode) lets you re-authorize with one click.
- **Pause before concurrent external editing:** Browser folder access cannot lock a file against another editor saving at the exact same instant, so turn automatic mirroring off (or close the tab) before editing the same notes in Obsidian or VS Code.

## Cloud copy vs a synced local folder

These are easy to confuse:

- **Local folder mirroring** writes to a folder on your computer. If another application syncs that folder, Codex does not control or monitor that remote copy.
- **Google Drive Cloud Sync** is an in-app integration with your Google Drive account and uses explicit Save/Load controls.
- **Codex Cryptica Cloud Backup** is an in-app backup destination with automatic Cloud Save after you opt in and recovery-key based restore.

Inside Codex's **Cloud copy** picker, a vault can use only **one app-managed destination at a time**: Google Drive or Codex Cryptica Cloud. A local folder mirror is a separate filesystem feature and is not that picker.

## How to set up OS-managed cloud mirroring

To keep a linked folder inside a desktop cloud provider:

1. Install the official desktop client for your provider.
2. In Codex Cryptica, click **Save to Folder** in the sidebar or the save action in **Switch Vault**.
3. If no folder is linked yet, choose a directory inside the provider's local synced folder.
4. Codex writes the local folder copy; the provider's desktop software decides when and how that folder is uploaded.

Because that remote synchronisation happens outside Codex, provider conflicts, versioning, offline queues, and account behaviour belong to the provider rather than Codex Cryptica.

## Managing Multiple Devices with a Folder

When you open Codex on another compatible device:

1. Create a new vault or open **Switch Vault**.
2. Click **Open Folder**.
3. Select the folder that your desktop cloud provider has synchronised onto that device.
4. Codex loads that folder as the local vault source.

If you instead want Codex itself to manage the remote copy, use **Settings → Vault → Cloud copy** and choose either Google Drive or Codex Cryptica Cloud.

## Related Blog Posts

- [Google Drive Cloud Sync Walkthrough](/blog/gdrive-cloud-sync) — Step-by-step guide to the in-app Google Drive integration.
- [Data Sovereignty for Game Masters](/blog/gm-guide-data-sovereignty) — Why local-first storage and user-controlled backups matter.
