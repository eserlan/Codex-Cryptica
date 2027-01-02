---
name: pr-claim
description: Claim, fix, repeat. Claim the Dev-Agents review of a PR, fix its findings and CI failures, push, and repeat on each new head until CI is green and the review is clean. Use for “claim this PR”, “use pr-claim”, “monitor and claim” or “claim, fix, repeat” after opening a PR. Leave read-only status checks and merge requests to their own workflows.
---

# PR claim

**Default loop: claim, fix, repeat.** Invoking this skill authorises the full loop unless the user narrows it: wait for the review on the current head, claim it, fix every finding and failing check, validate, push, then claim the new head's review and repeat until CI is green and the review is clean. Narrow the scope only when asked, for example “claim only” (claim and report) or “don't push” (report findings without editing). Never merge, enable auto-merge or queue a merge in this workflow. A claim pauses the automated fixer for up to 30 minutes. External merge automation can still act.

## When to act

| Current PR state                  | Action                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------- |
| CI green, review missing          | Keep watching for the review marker.                                                              |
| Review started or findings posted | Claim once for the current commit. For claim-only requests, verify the comment and stop.          |
| Already claimed                   | Check the owner and expiry. Avoid duplicate claims and competing edits.                           |
| CI failed or review has findings  | Investigate both. If fixes are authorised, fix, validate and push. Otherwise report the findings. |
| New commit pushed by anyone       | Restart both checks and claim the new review when it starts.                                      |
| Review clean, CI pending          | Skip the claim and wait for CI if monitoring.                                                     |
| CI green, review clean            | Check remaining threads and requests for changes, then hand back to the owner.                    |
| PR closed or merged               | Stop writes and report the final state, including unfinished checks.                              |

## Claim the current review

1. Resolve the repository and PR from the user's link, number or current branch. Read its state, base, head repository, branch and **full head SHA** from GitHub. Use the GitHub connector for comments and reviews and `gh` for CI. Check the [Dev-Agents reference](../dev-agents/SKILL.md) for pause labels and claim rules.
2. Monitor CI and review activity concurrently. Re-read PR conversation comments, submitted reviews and inline threads, including pagination. Poll about every 15 seconds around review start. Dev-Agents edits its original comment in place. Refresh existing bodies even when the comment count stays constant.
3. Match the Dev-Agents review marker for this exact PR and SHA. For example, substitute the actual values in `<!-- dev-agents:pr-review run=pr-review-<number>-<full-sha> -->`. Ignore quoted markers, old heads and separate `pr-fix-started` events. A CI fixer may already be working. Check for competing pushes before editing.
4. As soon as review starts or findings appear, recheck the open head and existing claims. If unclaimed, post exactly one top-level PR comment containing only the following line with the actual review run ID.

   ```text
   /dev-agents claim pr-review-<number>-<full-sha>
   ```

   A claim posted while the review is still running may not stop the fixer: it can start on the findings anyway. When fixes are authorised, add `pause:fix` together with the claim, so the review still runs but the fixer leaves the findings to you. Keep `pause:fix` on across push rounds (removing it right after pushing lets the automated fixer race onto the new commit before the next review finishes) and remove it only once the review is clean or you hand the PR back.

5. Verify the posted command on GitHub. On an ambiguous response, re-read before retrying. Report a posted claim separately from any bot confirmation. Respect another contributor's active claim. Recheck ownership on expiry. Skip completed clean reviews. For a new SHA, discard previous results and repeat from step 1.

## Monitor and fix

- Read the current review heading and findings. Treat missing, started, blocked, failed, ambiguous or partial reviews as pending or blocked. GitHub's `mergeStateStatus=CLEAN` measures mergeability. A green check suite, a claim comment or silence cannot establish review completion.
- Investigate failed checks from their logs. Reproduce each problem and add regression coverage. Fix each round with [pr-fix](../pr-fix/SKILL.md), skipping its claim step because the run is already claimed. Then run the [review-and-fix](../../../.agents/skills/review-and-fix/SKILL.md) gate: validate impacted files and workspaces (`bun run lint:changed`, `bun run test:changed`, scoped type-check, and `bun run fallow:audit`), commit the fixes, spawn an **independent read-only reviewer subagent** to run `codex-review` (Sweeps `0`–`8`) on `git diff origin/staging...HEAD` (never self-stamping as the implementer), and record the structured v1 receipt via `bun scripts/codex-review-stamp.mjs --reviewer subagent:<id> --report-stdin --sweeps 0,1,2,3,4,5,6,7,8 --base origin/staging` before pushing. Keep `pause:fix` applied across push rounds until the review is clean or you hand the PR back. Recheck the remote head before pushing. Reconcile concurrent changes without overwriting them. Restart monitoring on the new SHA.
- **2-Round Escalation**: If a lightweight/fast fixer does not converge within 2 review rounds — or findings increase or keep recurring in `data-integrity` or `security-privacy` — stop narrow patch retries and escalate to a senior/high-effort (`pro`) architectural pass.
- If automation stalls, check labels and run status. Preserve human pauses. Report a concrete blocker if intervention is needed. Never infer success from a timeout.

## Finish the monitoring loop

Refresh the PR and confirm all of the following for the **same unchanged head** before reporting green and clean.

- All required checks passed. Explain any skipped jobs separately.
- Dev-Agents explicitly completed the latest review cleanly, for example `review completed — clean`. Every started review round has finished and no newer findings remain.
- No outstanding actionable comments, change requests or unresolved review threads remain.

Report the PR link, short SHA, CI and review outcomes, and any remaining limitations. Leave the open PR for the owner. If it closes or merges externally, stop writes immediately. Verify the final head and review status, using comment edit timestamps when checking event order. Report any unfinished checks or reviews explicitly.
