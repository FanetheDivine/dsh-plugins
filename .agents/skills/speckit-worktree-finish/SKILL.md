---
name: speckit-worktree-finish
description: Finish a Spec Kit feature.
---

# Finish Feature Worktree

Deliver an accepted feature via PR and clean up its worktree, or run **Abandon** mode when input contains `abandon`, `放弃`, or `中断`.

## Preconditions

- Resolve `WORKTREE_PATH` (`git rev-parse --show-toplevel`), `BRANCH_NAME` (`git rev-parse --abbrev-ref HEAD`), and `MAIN_WORKTREE` (first `worktree` line of `git worktree list --porcelain`).
- Stop if `WORKTREE_PATH == MAIN_WORKTREE` or `BRANCH_NAME`'s last `/` segment fails `^[0-9]{3,}-`.

## Deliver (requires explicit user acceptance, run in `WORKTREE_PATH`)

1. Run `pnpm affected -- --base origin/main` and pass `pnpm --filter ...<pkg> full-check` (or `pnpm full-check` for root changes). Add `.changeset/*.md` via `node scripts/add-changeset.ts --pkg <pkg>:<patch|minor|major> --summary "<summary>"` **only** for public-package releasable changes (`src/`, runtime config/deps, `locale/`, `icon.svg`, `rows/`, `cordis.patch.yml`, `README.md`; skip for repo/process/docs/tests/`packages/template`-only changes), then commit.
2. Run `node .specify/scripts/sync-baseline.ts --json`: exit 3 -> resolve conflicts, commit, rerun; exit 1 -> stop. If `MERGED=true`, re-run `pnpm full-check` (lockfile/root) or affected `full-check` (package-only).
3. Run `pnpm format` and commit remaining changes (Conventional Commit). Run `node .specify/scripts/check-spec-number.ts --json` (exit 4 -> report `CONFLICTS` and stop; exit 1 -> stop).
4. `git push -u origin "<BRANCH_NAME>"`. Create PR with `gh pr create --fill --base main` if none exists (reuse `<PR>` on restarts).
5. Run `node .specify/scripts/wait-pr-checks.ts --base-branch main "<PR>"` as a single background job; on `PASS`, run `node .specify/scripts/wait-pr-merge.ts --base-branch main "<PR>"` (do not self-merge unless explicitly asked).
   - Fetch/merge external `origin/<BRANCH_NAME>` commits before restarting from step 2.
   - `MERGED` -> Cleanup `--merged`.
   - `FAILED` / `CHECKS_FAILED` / `FEEDBACK` / `CONFLICTING` / `BEHIND` / `BASE_MISMATCH*` -> inspect/fix (`gh pr edit --base main` for base mismatch), restart step 2.
   - `DRAFT` -> `gh pr ready "<PR>"` or confirm, restart step 5.
   - `BLOCKED` -> resolve branch-protection blockers or report, then restart step 2 (code) or step 5.
   - `CLOSED*` / `ERROR:*` -> report and stop.

## Abandon

Confirm discarding uncommitted/unpushed work, then run Cleanup with `--abandon` (report exit 5 `WARNINGS`).

## Cleanup

1. Switch workdir to `MAIN_WORKTREE` and run `node .specify/scripts/sync-main.ts --json --prepare` (report stderr on failure, continue).
2. Run `node .specify/scripts/finish-worktree.ts --json --merged|--abandon --path "<WORKTREE_PATH>"`. Never force-remove on deliver refusal; report reason and stop.
3. Report PR URL (or discarded branch), cleanup status, and any `STASHED`, `TEMP_BRANCH`, `WARNINGS`, or sync errors.
