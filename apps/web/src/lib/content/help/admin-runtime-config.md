---
id: admin-runtime-config
title: Admin Flags and Variables
description: Turn features on or off and change limits for staging and production from the admin console.
icon: icon-[lucide--toggle-right]
tags: [admin, flags, variables, rollout]
---

# Admin Flags and Variables

The Flags tab in **Admin → Vaults** lets an authorised operator change features and limits without a deploy.

1. Open **Admin → Vaults**, enter the admin token and choose the **Flags** tab.
2. Change a value under **Staging** or **Production**. It saves straight away in both; there is no confirmation step. For a number, press the tick or Enter to save.
3. New page loads get the change within about two minutes.

The round arrow appears when a value has been set by hand. Press it to return to the default.

If someone else saved after you opened the page, the console may refuse your change. Press **Reload settings** and try again. This check is best effort: saves made close together, or by hand with `wrangler`, may not be detected.

Changes are listed in the **Log** tab with their old and new values when the audit store is available. If a save could not be logged, the page says so.
