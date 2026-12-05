---
name: pr-ship
description: >-
  Standard Git and GitHub Pull Request delivery workflow for PulseGrid.
  Use this skill whenever committing, pushing, or shipping changes to the repository:
  creates a feature branch, runs verification, commits, pushes, opens a PR,
  waits for GitHub Actions verification checks, merges with a merge commit and
  deletes the branch, then switches back to main and pulls the latest changes.
---

# PR Ship Workflow

Follow this procedure by default whenever committing or shipping changes in PulseGrid. Never commit directly to `main` unless the user explicitly asks to bypass a pull request.

## Prerequisites

- Verify `gh` is authenticated (`gh auth status`) and the working tree has the intended changes (`git status`).
- Confirm the local verification harness passes (`./scripts/verify.sh`) before pushing.

## Steps

1. **Create or verify feature branch**
   - Check the current branch (`git branch --show-current`).
   - If currently on `main`, create and switch to a descriptive branch using `<type>/<short-kebab-summary>` (for example: `feat/phase-1-design-system`, `fix/toast-layout`, `chore/update-deps`):
     ```bash
     git checkout -b <branch-name>
     ```
   - If already on an appropriate non-`main` feature branch for this task, stay on it.

2. **Review & verify locally**
   - Inspect `git status` and `git diff --stat` to ensure no unintended files, secrets, or stray artifacts are staged.
   - Run `./scripts/verify.sh` and confirm exit code `0`.

3. **Stage and commit**
   - Stage intended changes explicitly (`git add ...` or `git add -A` after reviewing `git status`).
   - Commit using a concise Conventional Commit message (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`):
     ```bash
     git commit -m "<type>(<optional-scope>): <summary>"
     ```

4. **Push branch to `origin`**
   ```bash
   git push -u origin <branch-name>
   ```

5. **Create Pull Request**
   - Open a PR targeting `main` with a clear title and concise summary (what changed + verification results):
     ```bash
     gh pr create --base main --title "<pr-title>" --body "<summary>"
     ```
   - If a PR already exists for the current branch, reuse it instead of creating a duplicate.

6. **Wait for verification pipeline(s)**
   - Watch all required/configured GitHub Actions checks until completion:
     ```bash
     gh pr checks --watch
     ```
   - **If any check fails:** Do **not** merge. Inspect the failing run (`gh run view <run-id> --log-failed`), fix the issue on the same branch, re-run `./scripts/verify.sh`, commit, push, and watch `gh pr checks --watch` again until all checks pass.

7. **Complete (merge) the PR**
   - Once all checks are green, merge using a merge commit and delete both remote and local feature branches:
     ```bash
     gh pr merge --merge --delete-branch
     ```

8. **Switch to `main` and pull latest**
   - Ensure the local repository is on `main`, fast-forwarded to `origin/main`, and clean:
     ```bash
     git checkout main
     git pull --ff-only origin main
     git status --short
     ```
   - If the deleted feature branch still exists locally, remove it cleanly (`git branch -d <branch-name>`).

## Completion Checklist

- [ ] `./scripts/verify.sh` passed locally.
- [ ] PR opened from a non-`main` branch and all CI checks passed.
- [ ] PR merged via merge commit (`--merge`) and feature branch deleted.
- [ ] Local checkout is on `main`, synced with `origin/main`, with a clean working tree.
