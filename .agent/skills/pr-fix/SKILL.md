---
name: pr-fix
description: Specialized PR review comment, check failure, and merge conflict resolver. Fetches review comments and PR checks, identifies and fixes actionable failures, checks out PR branches, merges staging, resolves conflicts, implements code/docs/test fixes, runs targeted tests and type-checks, and pushes gitmoji commits.
metadata:
  type: workflow
---

# PR Fix Skill (`pr-fix`)

Use this skill when given a PR link (or PR number) that has review comments, requested changes, or merge conflicts with `staging` needing resolution.

## Workflow Steps

### 0. Claim Any Active `dev-agents` Review Run First

Before inspecting or fixing, check if `dev-agents` has an active or open review run on the PR (look for `<!-- dev-agents:pr-review run=pr-review-<number>-<sha> -->` or `pr-review-findings` in `gh pr view <number> --json comments`). If a `pr-review-...` run ID is present, not already superseded and not already claimed (for example by [pr-claim](../pr-claim/SKILL.md), which calls this skill for each fix round), claim it immediately so the automated fixer pauses instead of racing you:

```bash
gh pr comment <number> --body "/dev-agents claim pr-review-<number>-<commit-sha>"
```

Claims pause fixing for up to 30 minutes. Add the `pause:fix` label together with the claim (or before it expires) — `pause:fix` puts dev-agents in review-only mode, so it still audits new commits without racing to push automated fixes. Keep `pause:fix` applied across push rounds and remove it only once the review is clean or the PR is handed back:

```bash
gh pr edit <number> --add-label "pause:fix"
# Only once the review is clean or you hand the PR back:
gh pr edit <number> --remove-label "pause:fix"
```

### 1. Fetch PR & Review Comments

Fetch PR status, branch metadata, and review feedback across all 3 GitHub endpoints:

```bash
# Get PR branch info & mergeability status
gh pr view <number> --json headRefName,baseRefName,title,url,mergeable,mergeStateStatus

# Fetch inline diff comments (not exposed in gh pr view comments)
gh api repos/{owner}/{repo}/pulls/<number>/comments

# Fetch top-level PR comments and review submissions
gh pr view <number> --json comments,reviews
```

> **Target Branch Rule**:
> All feature PRs in this repository MUST target `staging` (never `main`). If `baseRefName` is set to `main` or anything other than `staging`:
>
> ```bash
> gh pr edit <number> --base staging
> ```

### 2. Inspect PR Checks Before Editing

Always inspect the complete check state before changing code. Do not treat a cancelled, queued, or missing check as a code failure without evidence.

```bash
gh pr checks <number> --json name,state,bucket,link,startedAt,completedAt,workflow
```

For every failed or cancelled GitHub Actions check, inspect the associated run and job:

```bash
gh run view <run-id> --json status,conclusion,event,headSha,jobs,url
gh run view <run-id> --log
gh api repos/{owner}/{repo}/actions/jobs/<job-id> \
  --jq '{name,status,conclusion,started_at,completed_at,steps}'
```

- Identify the concrete failure from the job setup, step output, annotations, or test log.
- If logs are unavailable, report that explicitly and inspect job metadata before guessing.
- If the failure is infrastructure-only (for example a runner/setup failure) and the code is unaffected, rerun the failed workflow or failed jobs when authorized, then recheck the result.
- If the failure is caused by the PR, fix it as part of this workflow, add or update tests where appropriate, and re-run the affected checks.
- External-provider checks are not actionable through GitHub Actions; report their details URL and do not attempt provider-specific repair.

### 3. Checkout Branch & Merge Staging

Fetch the remote PR branch and check out a local tracking branch:

```bash
git fetch origin <headRefName>:pr-<number>-fix
git checkout pr-<number>-fix
```

Merge the latest `origin/staging` to catch up and detect any merge conflicts:

```bash
git fetch origin staging
GIT_EDITOR=true git merge origin/staging --no-edit
```

### 4. Resolve Merge Conflicts

If `git merge origin/staging` reports conflicts (`git status` shows unmerged paths):

1. **Persona Journal Files (`.agents/journal/*.md`)**:
   - Keep entries from both `HEAD` and `staging` sequentially in chronological order under their respective date headings. Never delete or overwrite previous entries.
2. **Code Files (`.ts`, `.svelte`)**:
   - Inspect both conflict sections (`<<<<<<< HEAD` vs `>>>>>>> staging`).
   - Combine new features/fixes from `staging` with the PR's specific changes, ensuring DI seams and imports are preserved.
3. **LLM Context Files (`llms-full.txt`, `apps/web/static/llms-full.txt`)**:
   - Resolve by running `bun scripts/generate-llms-full.mjs` after resolving documentation files.
4. **Mark Resolved & Stage**:
   - `git add <resolved-files>`
   - Finish merge commit: `git commit -m ":twisted_right_wards_arrows: merge: resolve merge conflicts with staging"`

### 5. Analyze & Implement Review Comment Fixes

For each review comment:

1. **Locate affected file and line**: Read around the specified hunk.
2. **Apply code / documentation / type fixes**:
   - Replace hardcoded global calls with DI interfaces (`Clock`, `IdGenerator`, structural types).
   - Fix logical bugs (e.g. mismatched entity types, unhandled async promises, re-entrancy).
   - Update stale docs/guides/LLM context (`.md`, `llms-full.txt`) when features are modified or removed.
   - Run `bun scripts/generate-llms-full.mjs` if help/blog docs change.

### 6. Verification

Run impacted tests, changed-file lint, Fallow audit, and workspace type-checks to verify fixes and conflict resolutions:

```bash
# Run impacted tests and changed-file lint (never repository-wide)
bun run test:changed
bun run lint:changed

# Type-check affected workspaces only (never repository-wide)
bun scripts/typecheck-changed.mjs --base origin/staging

# Fallow audit (0 introduced findings)
bun run fallow:audit
```

Do not declare the PR fixed while actionable failures remain. Summarize any unresolved or unavailable checks and their details URLs.

### 7. Commit, Independent Review & Push

Commit changes using gitmoji syntax to satisfy repo `commitlint` rules, then spawn an **independent read-only reviewer subagent** to run `codex-review` (Sweeps `0`–`8`) on `git diff origin/staging...HEAD` (never self-stamp as the implementer) and record the structured v1 receipt before pushing:

```bash
git commit -am ":recycle: refactor: resolve PR review comments and merge conflicts"

# Pipe the clean DEV_AGENTS_REVIEW_REPORT block from the independent reviewer subagent:
bun scripts/codex-review-stamp.mjs \
  --reviewer subagent:codex-reviewer \
  --report-stdin \
  --sweeps 0,1,2,3,4,5,6,7,8 \
  --base origin/staging

bun scripts/codex-review-stamp.mjs --check
git push origin pr-<number>-fix:<headRefName>

# Recheck PR status after pushing
gh pr checks <number> --watch
```

Recommended gitmojis:

- `:twisted_right_wards_arrows:` (`merge:`) - Resolving merge conflicts with staging
- `:recycle:` (`refactor:`) - Code refactoring or review comment fixes
- `:test_tube:` (`test:`) - Adding or updating unit tests
- `:memo:` (`docs:`) - Updating documentation or LLM context files
- `:bug:` (`fix:`) - Bug fixes

### 8. Notify Completion

Report back to the user with a concise summary of:

- Check failures found, their root causes, and any reruns performed
- Resolved merge conflicts (if any)
- Addressed review comments
- Passed unit test counts
- Pushed commit SHAs
