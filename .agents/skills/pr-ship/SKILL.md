---
name: pr-ship
description: >-
  Standard Git and GitHub Pull Request delivery workflow for PulseGrid.
  Use this skill whenever committing, pushing, or shipping changes to the repository:
  creates a feature branch, runs verification, commits, pushes, opens a PR,
  waits for GitHub Actions verification checks, watches the PR for user review
  comments and approval (fixing any comments before merging), and merges with a
  merge commit only after explicit user approval (or when the user explicitly
  requests auto-merge), then switches back to main and pulls the latest changes.
---

# PR Ship Workflow

Follow this procedure by default whenever committing or shipping changes in PulseGrid. Never commit directly to `main` unless the user explicitly asks to bypass a pull request.

**Default merge policy:** Do **not** merge a PR automatically unless the user explicitly asks to auto-merge. By default, watch the PR until the user approves it (on GitHub or in chat), addressing any PR review comments first.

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

7. **Watch the PR for review comments and approval (default)**
   - Skip this step **only** if the user explicitly instructed you to merge automatically without waiting for approval.
   - Share the PR link with the user and let them know CI is green and you are watching the PR for review comments or approval.
   - Poll the PR periodically (using the `schedule` tool — never a shell `sleep` loop) to check status, reviews, issue comments, and inline review comments:
     ```bash
     gh pr view <pr-number> --json state,reviewDecision,reviews,comments
     gh api repos/{owner}/{repo}/pulls/<pr-number>/comments
     ```
   - **If new comments or requested changes appear:**
     1. Read every unaddressed review/issue comment carefully.
     2. Implement the requested fixes on the same feature branch.
     3. Re-run `./scripts/verify.sh`, commit, and push.
     4. Reply to the PR comments (or post a concise summary comment) noting what was fixed.
     5. Watch `gh pr checks --watch` until green, then resume watching the PR for further feedback or approval.
   - **Stop watching** once one of these occurs:
     - The user approves the PR with no unaddressed comments → proceed to Step 8. Because GitHub does not allow a PR author to submit an `APPROVED` review on their own PR, any of the following counts as approval:
       - A GitHub `APPROVED` review.
       - A PR comment or review comment (`comments` / `reviews[].body`) from the user indicating it looks good and can be merged (e.g., `"LGTM"`, `"looks good"`, `"approved"`, `"you can merge it"`).
       - An explicit approval message from the user in chat.
     - The user merges or closes the PR themselves → cancel the watch schedule and proceed to Step 9 (if merged).

8. **Complete (merge) the PR**
   - Only run this once all checks are green, all PR comments are addressed, **and** the user has approved the PR (or explicitly asked to auto-merge).
   - Merge using a merge commit and delete both remote and local feature branches:
     ```bash
     gh pr merge --merge --delete-branch
     ```

9. **Switch to `main` and pull latest**
   - Cancel any active PR watch schedule.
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
- [ ] All PR review comments addressed and user approval received (unless auto-merge was explicitly requested).
- [ ] PR merged via merge commit (`--merge`) and feature branch deleted.
- [ ] Local checkout is on `main`, synced with `origin/main`, with a clean working tree.
