# Adventure Conversation Reset Continuity Verification (#5114)

## Decision

**No change** to prompt reconstruction, `CONTEXT_REFRESH_TURNS` (80), or provider interaction ID persistence.

Deterministic 30/80/100-turn verification (`packages/ai-engine/src/adventure-reset-continuity.test.ts`) confirms that retained continuation and full local reconstruction preserve canonical continuity across all reset triggers without resurrecting stale Vault sources, leaking GM-only state, or chaining rejected turns.

## Measured Outgoing Wire Sizes (Synthetic 100-Turn Run)

Measured from `AdventureTurnGenerationService` outgoing `sendInteraction` `input` payloads on the deterministic synthetic adventure (`The Oakhaven Crossing`, 1 anchor + 1 relevant Vault source, rolling `storySoFar` attached every `SUMMARY_TRIGGER_TURNS = 8` turns leaving `PROMPT_TRANSCRIPT_TURNS = 8`):

| Turn | `threadMode` | `resetReason`  | Wire chars | Wire bytes | Payload contents                                                             |
| ---: | :----------- | :------------- | ---------: | ---------: | :--------------------------------------------------------------------------- |
|    1 | `new`        | —              |      1,782 |      1,782 | Full initial `state`, anchors, relevant                                      |
|   30 | `continued`  | —              |        408 |        408 | `stateDelta`, `retainedSourceIds`, no `transcript`                           |
|   80 | `continued`  | —              |        408 |        408 | `stateDelta`, `retainedSourceIds`, no `transcript`                           |
|   81 | `reset`      | `turn-refresh` |      3,605 |      3,605 | Full `state` + `storySoFar` (Turns 1–72) + 8-turn `transcript` (Turns 73–80) |
|   82 | `continued`  | —              |        408 |        408 | `stateDelta`, `retainedSourceIds`, no `transcript`                           |
|  100 | `continued`  | —              |        409 |        409 | `stateDelta`, `retainedSourceIds`, no `transcript`                           |

- Continued delta turns (~408 chars) are **88.7% smaller** on the wire than a full 80-turn reconstruction (3,605 chars).
- At turn 81 (`CONTEXT_REFRESH_TURNS = 80`), because 80 is a multiple of `SUMMARY_TRIGGER_TURNS = 8` and `PROMPT_TRANSCRIPT_TURNS = 8`, **0 turns are unsummarized** (`storySoFar` covers Turns 1–72, `transcript` covers Turns 73–80).

## Verified Reset & Continuity Conditions

All conditions are verified deterministically in `packages/ai-engine/src/adventure-reset-continuity.test.ts`:

1. **Opening & continued interaction**: Turn 1 starts `"new"`; subsequent committed turns chain `previousInteractionId`, omit `transcript`, and send top-level `stateDelta` + `retainedSourceIds`.
2. **New vs. changed Vault sources**:
   - Adding a new relevant source stays `"continued"` and sends only the new source.
   - Modifying an existing canonical source triggers `"reset"` (`resetReason: "source-change"`) with `previousInteractionId: null`, rebuilding from current Vault text without resurrecting stale text.
3. **Provider-expiry recovery**: `InteractionExpiredError` triggers a single fresh retry (`threadMode: "reset"`, `resetReason: "provider-expiry"`, `previousInteractionId: null`) with full `state` and bounded 8-turn `transcript`.
4. **Stateless fallback & reload**: `contextMode: "reconstructed"` (`transport: "stateless"`, `threadMode: "new"`) and a fresh `AdventureTurnGenerationService` instance after reload produce identical canonical `state` and `transcript` to provider-expiry recovery.
5. **80-successful-turn refresh**: Triggers at `successfulTurns === 80` (turn 81) with `resetReason: "turn-refresh"`, then cleanly resumes `"continued"` mode through turn 100.
6. **Secrecy & retry safety**:
   - `buildStorySummaryRequest` includes only `playerAction` and `narration`; `hiddenState` (`secrets`, `gmThreads`) never enters `storySoFar`.
   - Unconfirmed/rejected turns (`interaction.pending !== null`) force `resetReason: "rejected-turn"` with `previousInteractionId: null`, preventing rejected output from ever being chained.

## Residual Risk: 1–7 Turn Unsummarized Window

Between summary triggers (`unsummarisedTurns(session).length` in `1..7`, e.g., turn 21 where Turns 9–13 have left the 8-turn `transcript` window but have not yet reached `SUMMARY_TRIGGER_TURNS = 8`):

- **Persisted continuity is preserved**: Any commitments, facts, places, or promises committed to `visibleState` (`objectives`, `knownFacts`, `relationships`, `activeCharacters`) during those turns are present in the rebuilt `state`.
- **Uncommitted verbatim dialogue is absent**: Conversational phrasing from those 1–7 turns that was never committed to `visibleState` is not in `transcript` or `storySoFar` if a reset/reload occurs during that window.

This is acceptable by design: persistent continuity lives in structured `visibleState` and rolling `storySoFar`, not in verbatim dialogue replay. No summary-scheduling or reconstruction change is warranted unless live play surfaces a concrete user-visible failure.
