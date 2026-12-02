# Adventure Exchange & Payload Reduction Live Results (2026-12-02)

**Decision: Keep `baseline` (current production JSON exchange format and full JSON Schema).**  
**Commit:** `b07ed3f62` · **Proxy:** `http://127.0.0.1:8787` · **Model:** `luna-fast` (`low` effort, `director=on`) · **Related:** [#5443](https://github.com/eserlan/Codex-Cryptica/issues/5443), [#5433](https://github.com/eserlan/Codex-Cryptica/issues/5433)

---

## 1. Independent Wire-Format Arms (`#5443`)

All 4 planned arms plus a size-gated native Markdown prototype (`markdown-native`, no `$ref` UUID aliases or `$table` wrappers) were run live against the local Oracle proxy.

### Effort Eval (`The Last Grind`, 3 repeats per arm)

| Arm                         | Pass | Committed | Calls | Repairs | Hard Fails | Input / Commit | Output / Commit | Total / Commit | Total vs Baseline | Median Latency |
| --------------------------- | ---- | --------: | ----: | ------: | ---------: | -------------: | --------------: | -------------: | ----------------: | -------------: |
| `baseline`                  | 2/3  |        18 |    22 |       1 |          2 |         15,156 |             996 |         16,152 |                 — |       6,016 ms |
| `compact-json`              | 1/3  |        16 |    24 |       5 |          5 |         17,361 |           1,309 |         18,670 |            -15.6% |       6,528 ms |
| `markdown`                  | 0/3  |        14 |    23 |       6 |          5 |         20,462 |           1,523 |         21,985 |            -36.1% |       7,694 ms |
| `markdown-native` _(proto)_ | 1/3  |        14 |    21 |       4 |          2 |         18,239 |           1,397 |         19,636 |            -21.6% |       7,689 ms |
| `sparse-output`             | 2/3  |        22 |    31 |       4 |          1 |         17,507 |           1,212 |         18,718 |            -15.9% |       7,763 ms |

- `compact-json` and `markdown` increased repairs (5–6 vs 1) and triggered unearned secret leaks (`secret-shrine-bread`, `secret-wick-wages`, `clue-sluice-sabotage`) and `invalid-adventure-response` failures.
- `markdown-native` improved on `markdown` (fewer repairs and hard failures, `1/3` pass vs `0/3`) but still triggered 4 repairs vs 1 on `baseline`.
- `sparse-output` triggered 4 repairs (31 calls for 22 commits), increasing both output/commit (-21.7%) and total/commit (-15.9%).

### Director Eval (`retained` & `reconstructed`, 3 samples each)

| Context         | Arm                         | Pass | Committed | Calls | Exec Fails | Input / Commit | Output / Commit | Total / Commit | Net Savings (In / Out / Total)          | Median Latency |
| --------------- | --------------------------- | ---: | --------: | ----: | ---------: | -------------: | --------------: | -------------: | --------------------------------------- | -------------: |
| `retained`      | `baseline`                  |  2/3 |        24 |    30 |          0 |         16,067 |             801 |         16,868 | —                                       |       5,695 ms |
| `retained`      | `compact-json`              |  2/3 |        17 |    24 |          1 |         17,595 |             931 |         18,526 | -9.5% / -16.2% / -9.8%                  |       5,798 ms |
| `retained`      | `markdown`                  |  3/3 |        24 |    25 |          0 |         13,514 |             720 |         14,234 | +15.9% / +10.1% / +15.6%                |       6,186 ms |
| `retained`      | `markdown-native` _(proto)_ |  3/3 |        24 |    25 |          0 |         13,180 |             676 |         13,856 | +18.0% / +15.6% / +17.9%                |       5,629 ms |
| `retained`      | `sparse-output`             |  3/3 |        24 |    25 |          0 |         13,110 |             577 |         13,687 | +18.4% / +28.0% / +18.9%                |       5,747 ms |
| `reconstructed` | `baseline`                  |  2/3 |        24 |    24 |          0 |          8,842 |             698 |          9,540 | — _(1 fallback to `gemini-flash-lite`)_ |       6,440 ms |
| `reconstructed` | `compact-json`              |  1/3 |        17 |    19 |          2 |        unknown |         unknown |        unknown | unknown                                 |       6,382 ms |
| `reconstructed` | `markdown`                  |  2/3 |        24 |    24 |          0 |          8,934 |             783 |          9,717 | -1.0% / -12.2% / -1.9%                  |       6,467 ms |
| `reconstructed` | `markdown-native` _(proto)_ |  2/3 |        24 |    24 |          0 |          8,909 |             796 |          9,704 | -0.8% / -14.0% / -1.7%                  |       6,812 ms |
| `reconstructed` | `sparse-output`             |  1/3 |        24 |    24 |          0 |          8,797 |             538 |          9,335 | +0.5% / +22.9% / +2.1%                  |       4,863 ms |

_(Missing usage on failed `compact-json:reconstructed` runs is kept as `unknown`. Apparent `retained` savings on `markdown`/`sparse-output` were driven by `baseline` taking 30 calls vs 25 calls in that 3-sample slice; in `reconstructed` where all passing arms took 24/24 calls, input tokens were within ~1% of baseline.)_

---

## 2. Schema Deduplication Probe (`compact-ts-schema`)

Because `adventureTurnResponseSchema` (`12,538` chars) is embedded verbatim in `systemInstruction` (`30,773` chars) in addition to `generationConfig.responseSchema` (`12,538` chars), we tested:

1. Forwarding `oneOf` → merged `json_schema` (`strict: false`) on OpenAI Interactions and removing the schema from `systemInstruction`: failed `opening` validation (`hiddenPatch`, `revealSecretIds`, `provisionalFacts`, `sourceRecordIds` omitted because `strict: false` does not enforce `required`) and broke `reconstructed` (`structured-generation` uses `json_object` for `oneOf`).
2. Replacing `JSON.stringify(adventureTurnResponseSchema)` (`12,538` chars) with a programmatically derived TypeScript-style summary (`4,144` chars, `-8,394` chars / `-67%`):
   - Director `retained`: `12,182` input tokens/commit vs `16,067` (**-24.2%**), `2/3` pass.
   - Effort (`The Last Grind`): **5 repairs** (vs 1), `1/3` pass, `17,491` total tokens/commit (**-8.3%** worse).
   - Director `reconstructed`: `0/3` pass (including a `502` `structured-output-schema-mismatch`).

**Conclusion:** `luna-fast` at `low` effort relies on the exact JSON Schema constraints (`maxLength`, `minItems`, etc.) in `systemInstruction` because OpenAI's `json_object` path (and `strict: false` `json_schema`) does not enforce them. Both prototypes were discarded.

---

## 3. Where Content & Cost Actually Live

- **Mature 65-turn `clarification:fresh` input (`35,013` chars):**
  - `state.playerVisibleState`: **21,375 chars** (61%)
  - `state["GM-ONLY scenarios"]`: **8,017 chars** (23%)
  - `transcript`: **4,881 chars** (14%)
  - `anchors` + `relevant` + `input`: **313 chars** (<1%)
- **`systemInstruction` (`~27.5k–30.8k` chars):**
  - `prompt.behavior`: **~14.9k–18.2k chars**
  - `JSON.stringify(adventureTurnResponseSchema)`: **12,538 chars**
- **Actual cost on `luna-fast` (8-turn Director samples):**
  - `retained`: **$0.015–$0.018** (~0.2¢/turn)
  - `reconstructed`: **$0.010–$0.013** (~0.13¢/turn) — already **~45% fewer input tokens** than `retained` (`8,842` vs `16,067` tokens/commit).

### Key Takeaways

1. **Inputs are already small for modern `128k–1M` models** (~7k–16k tokens/turn) and very cheap (~0.13¢–0.2¢/turn).
2. **A single repair retry costs ~10k–15k input tokens**, immediately erasing dozens of turns of any wire-format byte savings.
3. **Static `systemInstruction` prefixes benefit from provider prompt caching**, whereas growing `retained` history and unbounded 65-turn `state` (`29.4k` chars) add noise and tokens.
4. **Higher-value next steps:**
   - **Relationship-grounded retrieval & working-memory selection ([#5433](https://github.com/eserlan/Codex-Cryptica/issues/5433))** to keep the GM focused on relevant canon rather than diluting context with unheard/resolved scenarios.
   - **Periodic thread reconstruction** (`reconstructed` already cuts input tokens ~45% vs `retained`).
   - **Tightening `prompt.behavior` prose** (without altering the JSON Schema).
