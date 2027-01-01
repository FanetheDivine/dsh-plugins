---
name: speckit-worktree-create
description: Start a Spec Kit feature.
---

# Create Feature Worktree

Create a feature branch and nested worktree at `worktrees/<NNN>-<short-name>`, initialize the repository, then continue with `/speckit-specify`.

## Steps

1. Pick a branch type from `feat`, `fix`, `refactor`, `docs`, `test`, or `chore`, and derive a 2 to 4 word kebab-case short name from the feature description.

2. Always sync the primary checkout, even inside an existing worktree:

   ```sh
   node .specify/scripts/sync-main.ts --json
   ```

   - Exit 0: continue.
   - Exit 2: report stderr, ask the user to fix the primary checkout, and stop.
   - Exit 1: report stderr and stop.

3. Run from the repository root. Pass `--base-ref` only when the user requests a specific base:

   ```sh
   node .specify/scripts/create-worktree.ts --json --type "<type>" --short-name "<short-name>"
   ```

   - When `IN_WORKTREE` is `true`, reuse the current worktree.
   - On failure, report the error and stop.

4. Switch the session working directory to `WORKTREE_PATH`, or make all file paths relative to it.

5. Initialize the repository in `WORKTREE_PATH` following the repository's initialization convention, such as the repository initialization command in `AGENTS.md`:

   - When `IN_WORKTREE` is `true` and the worktree is already initialized, skip re-initialization.
   - On failure, report the error and stop.

6. Report `BRANCH_NAME` and `WORKTREE_PATH`, then run `/speckit-specify`.
