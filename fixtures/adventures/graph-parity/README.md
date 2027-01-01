# Graph parity fixtures

Two original adventures that fill in every field of their format, used to check that saving an adventure to a vault loses nothing and leaks nothing.

- `one-shot.v1.json`: a One-Shot Adventure Builder result with three scenes, a branch, two endings, a clue found in two scenes, and every optional section.
- `adventure.v1.json`: an Adventure JSON v1 package with nested locations, a creature, a faction, an item, GM-only fields, uncertain facts and an unresolved note.

Each text value is unique, so a test can tell exactly which field is missing. Keep it that way, and fill in any field you add to either format.

Used by `packages/adventure-engine/tests/adventure-json/materialise-fidelity.test.ts` and `apps/web/src/lib/services/adventure/adventure-graph-parity.contract.test.ts`. See [docs/adventure-graph-import.md](../../../docs/adventure-graph-import.md).

## Licence

Original content, licensed under the repository `LICENSE`, the same way as the reference one-shot.
