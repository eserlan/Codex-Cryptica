# Saving Adventures as Linked Entries

How an adventure becomes entries in a vault, and how to check it by hand. Design and decisions: [#6807 mini-spec](../specs/6807-adventure-graph-materialiser/mini-spec.md).

Both save routes use one planner (`@codex/adventure-engine/materialiser`) and one writer (`AdventureGraphMaterialiser`), so the same adventure gives the same entries:

- **In the vault:** One-Shot Adventure Builder, via `materialiseOneShotToVault`.
- **From a public page:** the staged adventure, via `materialisePendingAdventure`.

## What goes where

| Source                       | Entry                   | Players can see, once shared                      | GM notes (`lore`, never exported to guests)                                                                                                                |
| ---------------------------- | ----------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adventure                    | Note, `adventure`       | Premise, hook, theme, tone, system, shared scenes | Scene order, party size (Adventure JSON), publisher details, the original JSON                                                                             |
| Briefing and GM-only records | Note, `gm-briefing`     | Nothing                                           | Truth, stakes, party (one-shots), decisions, resources, theories, evidence, solution, clock; secrets, rumours and unresolved notes with who they are about |
| Endings                      | One Note, `ending`      | Nothing                                           | Every ending with its conditions and consequence                                                                                                           |
| Scene                        | Note, `scene`           | Summary, read-aloud text, setting                 | Running time, situation, approaches, outcomes, clues and how to find them, challenge, branches and their conditions                                        |
| Person or creature           | Character or Creature   | Summary, role, cues                               | Motivation, knowledge, tactics, limits, whether they are the antagonist                                                                                    |
| Location, faction, item      | Location, Faction, Item | Summary, description, goals and attitude          | Connections, travel conditions, any GM-only field                                                                                                          |

- Fields and records marked `gm-only` always go to GM notes. Facts that are not `explicit` are marked **Certainty**.
- Everything sits under the adventure entry, except nested locations, which sit under their parent location.
- Scene order is kept in `adventureSource.order`.
- Every entry, reused ones included, gets one shared label such as `adventure:the-lantern-debt`.
- One-shot route text says what each way risks and finds, so those links are always GM-only.
- GM-only links are saved with `gmOnly: true`. The GM sees them on the graph; guests, the graph's player view and player-safe AI context never do, even once both entries are shared. To share one, edit the connection and clear **GM only**. `hidden: true` is different: it takes a link off the graph for everyone.
- GM notes use names, not source IDs or raw JSON.

## Rules that must hold

- **Nothing lost:** every text field is readable on an entry. The original JSON on the adventure entry is a backup, not a substitute.
- **Reused entries:** they gain the shared label and nothing else. A link between two reused entries is written in the briefing instead.
- **Saving again:** the same adventure adds no entries, links or labels, even through the other route.
- **Failure:** if any write fails, the vault goes back to how it was.

## Automated checks

```bash
cd packages/adventure-engine && bun test tests/adventure-json/materialise
cd apps/web && bunx vitest run src/lib/services/adventure/adventure-graph
```

If you add a field to either format, fill it in under `fixtures/adventures/graph-parity/`. The fidelity test then fails until the field reaches an entry.

## Manual QA

Use a disposable vault on staging with one Character already in it.

1. In the vault, generate an adventure with **One-Shot Adventure Builder** and rename one NPC to match your Character.
2. Save it, choose a parent entry, and choose to reuse your Character.
   - **Pass if:** the summary shows one reused entry, and your Character kept its text, parent and links.
3. Open the adventure on the graph, then open a scene.
   - **Pass if:** lines are drawn between the entries, scenes link in order to their people and places, and the scene's GM notes show outcomes and how to find each clue.
4. Filter entries by the adventure's label.
   - **Pass if:** every new entry and your Character are listed.
5. Save the same draft again, if the screen still offers it.
   - **Pass if:** no new entries appear and no entry gains a second adventure label.
6. Generate a one-shot on the public page, save it to the vault, and repeat steps 2 to 4.
   - **Pass if:** the same kinds of entries and links appear, and the public page still reads as it did before saving.
7. Save a one-shot with **Keep adventure details GM-only** turned off, then view the vault as a guest.
   - **Pass if:** the briefing, endings, clues and route text are all absent.
