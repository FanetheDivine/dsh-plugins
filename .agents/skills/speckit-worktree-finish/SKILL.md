---
name: speckit-worktree-finish
description: Finish a Spec Kit feature.
---

# Finish Feature Worktree

Deliver an accepted feature via PR and clean up its worktree, or discard it in **abandon** mode when user input contains `abandon`, `放弃`, or `中断`.

## Preconditions

- Resolve `WORKTREE_PATH` via `git rev-parse --show-toplevel`, `BRANCH_NAME` via `git rev-parse --abbrev-ref HEAD`, and `MAIN_WORKTREE` as the first `worktree` line of `git worktree list --porcelain`.
- Stop when `WORKTREE_PATH` equals `MAIN_WORKTREE`.
- Stop and report `BRANCH_NAME` when its segment after the last `/` fails `^[0-9]{3,}-`.

## Deliver Mode

Require explicit user acceptance before starting, and run inside `WORKTREE_PATH`:

1. Satisfy `.specify/constitution.md` Principles II and IV and fix failures (verify affected scope via `pnpm affected -- --base origin/main` and run `pnpm --filter ...<pkg> full-check` or `pnpm full-check`). When a public plugin package needs a release, add a changeset via `node scripts/add-changeset.ts --pkg <pkg>:<patch|minor|major> --summary "<summary>"` and verify with `pnpm changeset status`, then commit.
2. Run `node .specify/scripts/sync-baseline.ts --json`:
   - `LOCKFILE_CHANGED=true` or root files changed with `MERGED=true`: re-run `pnpm full-check`; package-only `MERGED=true`: re-run affected packages' `full-check`.
   - Exit 3: resolve merge conflicts, commit, and rerun until exit 0.
   - Exit 1: report the error and stop.
3. Run `pnpm format` and commit remaining changes, including any `pnpm-lock.yaml` update, using a Conventional Commit message.
4. Run `node .specify/scripts/check-spec-number.ts --json`. On exit 4 report `CONFLICTS` and stop; on exit 1 report the error and stop.
5. Push with `git push -u origin "<BRANCH_NAME>"`. Open a PR with `gh pr create --fill --base main` only when no open PR exists for `<BRANCH_NAME>`, and reuse `<PR>` on restarts.
6. Run `node .specify/scripts/wait-pr-checks.ts --base-branch main "<PR>"` as a background job with no deadline, keeping at most one wait job active. On `PASS`, continue to step 7; otherwise handle the token below.
7. Run `node .specify/scripts/wait-pr-merge.ts --base-branch main "<PR>"` as a background job. Leave merging the PR to the reviewer, and handle the terminal token below.

### PR Wait Tokens

Match `CLOSED`, `BASE_MISMATCH`, and `ERROR:` by prefix. Before restarting from step 2, fetch and incorporate any external commits on `origin/<BRANCH_NAME>`.

| Token | Action |
| --- | --- |
| `MERGED` | Run Cleanup with `--merged`. |
| `FAILED`, `CHECKS_FAILED` | Inspect `gh pr checks "<PR>"` or failed run logs, fix, and restart from step 2. |
| `CONFLICTING`, `BEHIND` | Restart from step 2. |
| `FEEDBACK` | Inspect `gh pr view "<PR>" --json reviews,comments` and inline comments, apply changes, and restart from step 2. |
| `DRAFT` | Run `gh pr ready "<PR>"` or confirm with the user, then restart from step 6. |
| `BASE_MISMATCH` | Run `gh pr edit "<PR>" --base main` or confirm with the user, then restart from step 2. |
| `BLOCKED` | Inspect branch protection blockers such as unresolved conversations, commit signing, linear history, or missing required checks. Resolve actionable items or report external blockers, then restart from step 2 for code changes or step 6/7 otherwise. |
| `CLOSED`, `ERROR:` | Report and stop. For `ERROR:`, stop after recovery fails. |

## Abandon Mode

Confirm with the user that uncommitted and unpushed work in `WORKTREE_PATH` will be discarded, then run Cleanup with `--abandon`. On exit 5, report `WARNINGS`.

## Cleanup

1. Switch the session working directory to `MAIN_WORKTREE`.
2. Run `node .specify/scripts/sync-main.ts --json --prepare`. Report stderr on non-zero exit and continue.
3. Remove the worktree and branches:
   ```sh
   node .specify/scripts/finish-worktree.ts --json --merged --path "<WORKTREE_PATH>"   # deliver
   node .specify/scripts/finish-worktree.ts --json --abandon --path "<WORKTREE_PATH>"  # abandon
   ```
   In deliver mode, when removal is refused due to uncommitted changes, unpushed commits, or merge state, report the reason, keep the worktree intact, and stop. Forbid forced removal.
4. Report the PR URL or discarded branch, cleanup status, and any `STASHED`, `TEMP_BRANCH`, `WARNINGS`, or sync failure.
