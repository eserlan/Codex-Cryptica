# Pause ChatGPT while another vault is open (#6645)

## Problem

Opening another vault ended the ChatGPT connection, so the user had to pair again.

## Behaviour

- A connection belongs to one vault. While another vault is open, every request is
  refused with a message that asks the user to open the connected vault. The
  message never names a vault.
- It continues, without a new code, once the connected vault has loaded. This also
  works after a reload.
- Settings → AI shows the pause and the connected vault, and always offers
  **Disconnect**.
- Disconnecting, turning AI off, deleting the vault and 30 days without a request
  end the connection.

Out of scope: sharing several vaults at once.

## Rules that keep vaults apart

1. `VAULT_OPENING` pauses at once. Only `VAULT_SWITCHED`, sent when the entries have
   loaded, lifts the pause. A request also checks the open vault by itself.
2. Every pause is counted. Work that started before one is never saved or sent
   after it, not even when the user switched away and back meanwhile.
3. The app says `paused` only when nothing was changed. A write that was already
   running gets no answer, and the relay reports its outcome as unknown.
4. The service worker reads the pause from the stored share and refuses too. It
   checks after waiting for work, before each change, and in the transaction that
   stores one. It only ever reads the connected vault.
5. Pausing drops staged images, on the device and at the relay.
6. Stored changes keep waiting under their own vault's key.

## Contract

The browser adds `paused: true` to a refusal (`paused=true` for `/answer`). The relay
turns that into status 409 and its own text. An older relay ignores the field and
still refuses, so either side can be deployed first.

## Known limit

Deleting a vault ends a background connection from any tab. A connection without
background access that another tab holds is only ended by that tab.
