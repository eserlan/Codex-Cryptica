# Adventure exchange benchmark (#5443)

**Decision: not proven; retain the current production format.** See [live-results-2026-12-02.md](./live-results-2026-12-02.md) for the full provider-backed live benchmark results (`baseline`, `compact-json`, `markdown`, `markdown-native`, `sparse-output`, and `compact-ts-schema` probes on `luna-fast`). The experiment is confined to the existing QA scripts.

## Independent arms

| Arm               | Input                                                                      | Output                                                                  |
| ----------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| baseline          | Current production JSON                                                    | Current production response schema                                      |
| compact-json      | Lossless columnar JSON for homogeneous record arrays, explicit UUID legend | Unchanged                                                               |
| markdown          | Markdown sections with JSON-escaped values, same table and alias encoding  | Unchanged                                                               |
| sparse-output     | Unchanged                                                                  | Schema permits omission of only known empty patch groups and operations |
| hybrid (deferred) | Best proven input                                                          | Proven sparse output                                                    |

The input encodings operate **after** the production prompt builder and its normal fresh/continued state selection. They do not retrieve different lore, shorten narration, omit unknown fields, flatten hidden state, or change the authoritative state. The legend is included in each encoded request and instructions require original IDs in model output. Only repeated UUID values are aliased; the actual current delta is preserved rather than introducing a second cross-request state protocol. The Markdown candidate is deliberately hybrid (headings + structured JSON subblocks), not free-form prose or a unified diff.

The sparse schema retains required patch containers; only the six known collection groups and their empty operation arrays become optional. The harness expands the omissions before the existing parser/reducer. Nulls, nonempty operations and roll-required replies are unchanged. No production flags or formats change.

## Run offline

```sh
bun scripts/adventure-effort-eval.ts --exchange-benchmark --output /tmp/adventure-exchange
```

Uses the baseline harness to intercept actual transport payloads from the production generator on synthetic 65-turn, authored opening, continued, changed-delta, source-change reset, reconstructed, roll-resolution, and Ask GM requests. The JSON report records exact input, system instruction, response-schema and synthetic output character lengths independently and verifies the selected JSON projection via deep equality. No user snapshot, prompt text, vault data, or credentials are written.

Initial measurements (Luna Fast, low, Director on, fixture at staging `e5dabd6`):

| Example                          | baseline input chars | compact JSON | Markdown |
| -------------------------------- | -------------------: | -----------: | -------: |
| Mature clarification / fresh     |               35,013 |       32,507 |   32,555 |
| Mature clarification / continued |                  291 |          309 |      357 |
| Ask GM capital                   |               26,718 |       25,233 |   25,281 |
| Authored opening / fresh         |                5,907 |        5,925 |    5,981 |

The baseline play instruction is 30,773 characters for mature clarification; input encoding adds 444 characters of instructions. The empty-patch mock response goes from 463 to 154 characters (66.7% smaller); the sparse output schema goes from 12,538 to 12,301 characters, while the accompanying instruction grows by 150 characters. These are **character counts, not tokens**. Do not add the separate lengths as a billed-token total: provider accounting, schema duplication, retained history and retries can differ. The examples suggest limited upside for this input encoding, particularly continued requests. They do not establish the 15% net-token gate or model comprehension. The fixed mock output is not a representative output distribution.

## Provider-backed gate (explicit opt-in)

Only use the synthetic fixtures with an authenticated **local** Oracle proxy. Set the existing proxy/origin/session configuration if required. Re-run the baseline and each candidate on the same checked-out commit, model, effort, Director setting, fixture and sample count. Use separate output paths and alternate ordering between repetitions where practical. Each explicit effort experiment requires `--live`; the Director evaluator is also offline by default.

```sh
for arm in baseline compact-json markdown sparse-output; do
  bun scripts/adventure-effort-eval.ts --live --exchange-arm "$arm" \
    --model luna-fast --efforts low --director on --repeats 3 \
    --output "/tmp/adventure-exchange/effort-$arm"
  bun scripts/adventure-director-eval.ts --live --exchange-arm "$arm" \
    --efforts low --directors on --contexts retained,reconstructed --samples 3 \
    --output "/tmp/adventure-exchange/director-$arm"
done
```

These are independent replay arms, not a hybrid treatment. Keep raw results and record actual model, token usage, reasoning tokens (separately), latency, repairs, failures, committed turns and quality rubrics. Match conditions/sample paths; do not compare only successful calls. Sum provider-reported input and output tokens over all attempts per matched run, including repairs; missing usage makes the total **unknown**, not zero. Compare total tokens against baseline, and report per-direction and total results. The distinct response-schema and instruction overhead is already presented to the provider; don't double-count it in reported usage. If paths diverge, also compare per committed turn and investigate regressions. Human review of the pending expected beats remains necessary.

Before considering adoption:

- At least 15% net measured token savings for an independent candidate across matched runs; distinguish fresh, continued, reset, and reconstructed results.
- Zero projection loss, unauthorized secret disclosures or alias leakage; no new schema, reducer, commit, roll, continuity, agency, canon, or consequence failures. Compare repairs, latency and progression against baseline.
- Review custody, identity, contested vs established facts, capital and country, commitments, resolution, travel and roll behavior. Ask GM input projection is covered offline; a provider-backed Ask GM comprehension/secrecy replay and UUID-rich changed-delta/reset samples still need to be collected. Existing play evaluators supply the two replay fixtures, not every targeted comprehension case.
- Only after both independent arms pass, implement and measure the combined arm in another experiment; no production migration based on character measurements.

This environment had no running local proxy. Provider usage, model behavior and the adoption gate are **unverified**; #5443 stays open.
