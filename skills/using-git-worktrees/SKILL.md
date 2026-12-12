---
name: using-git-worktrees
description: Considering an isolated checkout, parallel experiments or safe workspace cleanup. Рабочие деревья Git.
---

# Choose a Git boundary

Inspect git status --short --branch, git worktree list --porcelain and git rev-parse HEAD. Record which changes belong to the user. An explanation or a read-only review usually needs no additional tree.

When isolation is requested or an experiment would collide with local edits, choose a fresh permitted path outside the existing tree. Follow host instructions for creating and attaching a worktree. Pin the source commit. Create a dedicated branch for changes that will be kept. Use detached mode only for a disposable comparison. Check HEAD and status inside before running the baseline.

Identify shared caches, external services and local data needed by the test. Avoid copying secrets or assuming worktree isolation covers those resources. Preserve unfinished or unmerged work. Clean up only a known tree with authorization after checking status, untracked files and unique commits.

## Example

A customer has an uncommitted settings change. Compare the regression at two known commits in separate temporary trees. Record both hashes and keep the customer's checkout untouched.

## Evidence

Return the isolation decision, actual paths and revisions, baseline outcome, remaining work and cleanup status.
