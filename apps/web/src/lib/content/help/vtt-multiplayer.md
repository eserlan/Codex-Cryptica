---
id: vtt-multiplayer
title: Multiplayer, Chat & Voice
description: Host a live VTT session from your browser, share the link with players, and use shared chat, rolls and voice. What the host and players can each do.
tags:
  [
    vtt,
    multiplayer,
    p2p,
    host,
    guest,
    players,
    chat,
    voice,
    session,
    share,
    link,
    stop,
    revoke,
  ]
rank: 5
---

## Hosting a session

Hosting is peer to peer, straight from your browser. There are no player accounts.

1. Turn **VTT ON** for your map.
2. Choose **Share Campaign** (the share button at the bottom of the VTT Sidebar).
3. Choose **START LIVE SESSION**, then **COPY** the link.
4. Send the link to your players. They open it in their browser to join.

Keep the host tab open for as long as the session runs. When it closes, the session ends for everyone. Connecting players can still rely on network services to set up or relay the connection.

## Getting the link again, or ending the session

While you are hosting, a connection icon shows in the header. Select it, or open Share again, to see the live link.

- Use the same link again for a player who lost it.
- **New link** ends this session and starts a new one with a new link. Everyone connected is disconnected and the old link stops working, so only people you send the new link to can join.
- **Stop session** ends the session. Everyone connected is disconnected, the shared world is closed on their devices, and the link stops working.

Both ask you to confirm first. You cannot yet remove a single player while keeping the others connected: make a new link and send it only to the players who should stay.

## What players see and can do

- Players see the map, the tokens shown to them, pings, the fog as it is revealed, the initiative list in Combat mode, and chat.
- A player can move only the tokens **assigned to them**, and press **Next Turn** only when it is their token's turn. The host assigns tokens with **Owner** in the token details.
- Players do not get the host's tools: Tile Decks, Vault Entities, token creation and Share are hidden for them.
- The host sees everyone connected in the owner list and on the initiative rows.

See [Tokens, Players & Permissions](/help#help/vtt-tokens) and [Fog, Player View & Solo Play](/help#help/vtt-fog-player-view).

## Chat and rolls

The VTT chat sits in its own sidebar. Type a message, or use `/roll` for a roll, for example `/roll 2d20kh1 + 5`. The button beside the message box opens the full roller. Chat and rolls are shared with everyone connected, and the clear button empties the chat. Chat is saved with an encounter snapshot.

## Voice chat

While a live session is running, the host presses **Start voice chat** in the header to open a voice channel. Players choose **Join voice chat** from their own header, and everyone can mute their microphone. The host's button changes to **End voice chat** to close it for everyone.

## Privacy

The session runs between your browser and your players' browsers. Your vault stays on your computer. Players receive what the session shows them, such as visible tokens and revealed fog, not your private notes.

## Phones and tablets

On a phone, the VTT Sidebar fills the screen and the map controls sit behind a button, so the map stays visible. Open the controls with that button.
