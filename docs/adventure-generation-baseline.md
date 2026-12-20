# Adventure generation baseline (#6099)

Measured 2026-12-19 with `scripts/adventure-eval.ts`, 10 adventures per scale
through the staged route and a local proxy (`luna-fast`, also used as judge).

```bash
bun run dev:proxy
bun scripts/adventure-eval.ts --runs 10 --judge --concurrency 4 --markdown report.md --json raw.json
```

## Current staging (includes #6098)

| Measure                         | one-shot | short | campaign |
| ------------------------------- | -------- | ----- | -------- |
| adventures measured             | 6        | 9     | 6        |
| errors (excluded)               | 0        | 0     | 0        |
| fell back                       | 40%      | 10%   | 40%      |
| median AI calls                 | 7        | 7     | 7        |
| median seconds                  | 82       | 104   | 106      |
| page length in words (median)   | 1804     | 2252  | 2729     |
| overused words (mean)           | 27.0     | 35.3  | 42.8     |
| worst word count (median)       | 16       | 13    | 18       |
| restated phrases (mean)         | 3.2      | 3.7   | 5.8      |
| midpoint: two clues, two places | 100%     | 100%  | 100%     |
| climax: two or more routes      | 100%     | 100%  | 100%     |
| link density (mean)             | 1.0      | 0.9   | 0.7      |
| complete graphs (4+ places)     | 0        | 4     | 0        |
| clocks counted                  | 67%      | 57%   | 100%     |
| distinct shapes                 | 2        | 5     | 6        |
| most common shape share         | 83%      | 22%   | 17%      |
| judged                          | 6        | 9     | 6        |
| rubric earnedMidpoint           | 2.8      | 2.9   | 2.7      |
| rubric climaxStaging            | 3.2      | 3.4   | 3.2      |
| rubric geography                | 2.5      | 2.3   | 2.5      |
| rubric consistency              | 2.2      | 2.2   | 2.0      |
| rubric gmUsability              | 2.0      | 2.7   | 2.3      |
| rubric novelty                  | 3.0      | 3.1   | 2.8      |
| rubric overall                  | 2.6      | 2.8   | 2.6      |
| midpoint fires on arrival       | 17%      | 0%    | 33%      |
| climax holds the objective      | 50%      | 78%   | 33%      |

## Before #6098 (commit 0eab4c1a5)

| Measure                         | one-shot | short | campaign |
| ------------------------------- | -------- | ----- | -------- |
| adventures measured             | 7        | 8     | 7        |
| errors (excluded)               | 0        | 0     | 0        |
| fell back                       | 30%      | 20%   | 30%      |
| median AI calls                 | 5        | 4     | 5        |
| median seconds                  | 66       | 69    | 92       |
| page length in words (median)   | 1890     | 2332  | 2988     |
| overused words (mean)           | 28.9     | 35.4  | 51.7     |
| worst word count (median)       | 21       | 21    | 23       |
| restated phrases (mean)         | 4.6      | 3.1   | 6.7      |
| midpoint: two clues, two places | 43%      | 50%   | 57%      |
| climax: two or more routes      | 100%     | 100%  | 100%     |
| link density (mean)             | 1.0      | 0.8   | 0.6      |
| complete graphs (4+ places)     | 0        | 2     | 0        |
| clocks counted                  | 60%      | 33%   | 20%      |
| distinct shapes                 | 1        | 7     | 6        |
| most common shape share         | 100%     | 25%   | 29%      |
| judged                          | 7        | 8     | 7        |
| rubric earnedMidpoint           | 2.7      | 2.5   | 2.4      |
| rubric climaxStaging            | 3.0      | 3.3   | 3.4      |
| rubric geography                | 2.4      | 2.6   | 2.3      |
| rubric consistency              | 2.3      | 2.4   | 2.0      |
| rubric gmUsability              | 2.3      | 2.5   | 2.4      |
| rubric novelty                  | 3.1      | 3.1   | 3.0      |
| rubric overall                  | 2.6      | 2.7   | 2.6      |
| midpoint fires on arrival       | 29%      | 38%   | 43%      |
| climax holds the objective      | 43%      | 50%   | 71%      |

## What this shows

1. **The staged route falls back far too often** (10–40% across these two runs, 50% / 10% / 50%
   in a third batch of 30). The most common hard failure by a wide margin is
   "the climax location has only one independent way in", which the model often
   fails to fix on its one retry. Code could repair this without a model call.
2. **Every run reports "missing required fields: keyLocations"**, falsely. The
   required-field check reads list entries by `title` / `text`; locations have
   `name` / `description`. The one-pass route retries on such problems.
3. **#6098's per-stage overuse check makes almost every stage retry**: median AI
   calls rose from 4–5 to 7 and median time by 14–35 seconds. Overused words
   barely moved. The four-use limit is not realistic for a 2,000–3,000 word page.
4. **#6098's midpoint and clock rules work**: two clues in two places went from
   43–57% to 100%, fewer midpoints fire on arrival, more clocks are counted.
5. **Quality overall did not move** (rubric 2.6–2.8 both times). The weakest
   scores are consistency and GM usability; the climax often lacks what the
   objective needs (holds it in only 33–78%).

## Graph-first, after #6122 and #6119 PR B1 (2026-12-20)

5 runs per scale, gpt-6-luna at low effort, with the judge. Compared with the
run straight after #6120, before the shape-check fix in #6122:

| Measure                                       | after #6120     | after #6122 + B1   |
| --------------------------------------------- | --------------- | ------------------ |
| code-built plan (one-shot / short / campaign) | 40% / 40% / 40% | 20% / 0% / 40%     |
| plans worded from the premise                 | not measured    | 93% (14 of 15)     |
| score: shape fit                              | not measured    | 100%               |
| score: choice points (mean)                   | not measured    | 1.6 / 2.3 / 2.2    |
| score: clock slack (mean)                     | not measured    | 52% / 50% / 47%    |
| score: routes into the climax (mean)          | not measured    | 2.0 at every scale |
| fell back to one pass                         | 0% / 0% / 20%   | 20% / 40% / 20%    |
| rubric overall                                | 2.8 / 2.9 / 2.7 | 2.8 / 3.2 / 2.9    |
| climax holds the objective (judge)            | 60% / 60% / 75% | 50% / 67% / 100%   |

- Fewer plans are built in code, and nearly every plan keeps the premise's own
  conclusions, including code-built ones.
- Every final plan has exactly two ways into the climax and no side trips.
  The structures are valid but similar; more routes at larger scales is the
  next lever.
- "Fell back" swings between 0% and 40% per scale across all runs so far. From
  this run on, the report says which stage a fallen-back run stopped at.

## Reading these numbers

- 10 runs per scale is a small sample; expect swings of 20 points or so.
- Quality measures cover only adventures that did not fall back.
- The judge is the generating model, so compare runs with each other rather
  than reading the scores as absolute quality.
- "Shapes" is a coarse signature (places, links, degrees, gates, climax
  routes). Once the shape menu exists, the declared shape replaces it.
