# ADR-001: The repository lives at `game/hebbel/`

Status: decided by the owner on 28 November 2026 (answer to Q1). Replaces the earlier "everything in `game/`, root question open" version.

## Context

The owner's rule is that nothing outside `game/` changes. The old git repository had its root above `game/`, which blocked GitHub Actions (they only read `.github/workflows/` at a repository root) and mixed the project with unrelated files.

## Decision

1. A new git repository is created at `game/hebbel/` with a fresh history. It is the project from now on.
2. Its remote is the existing private GitHub repository `Keerthi-k6/hebbel` (created earlier, still empty).
3. Layout inside `game/hebbel/`:

```
README.md          short project readme
docs/              the numbered planning docs, architecture/, demo/
assets/  tools/    art and the scripts that generate it (kept side by side)
app/               code (Phase 0 creates it)
content/  tasks/  ops/  playbook/
.claude/  .devcontainer/  .github/  CLAUDE.md  .gitignore
```

4. Claude Code is started from `game/hebbel/`, so its settings, hooks, agents and `CLAUDE.md` apply. Agents may only change files inside `game/hebbel/`; the guard hook enforces it.
5. GitHub Actions can now run from `game/hebbel/.github/workflows/`, for tests and linting only, with no paid AI (owner decision).

## Left for the owner (outside `game/`)

- The old repository above `game/` (its `.git` folder, `.gitignore`, `START_HERE.md` and the two zips) is not touched by agents. It still has a remote pointing at the same GitHub repository. Recommended: delete that old `.git` folder once the new repository is pushed, so nobody pushes from the wrong place and git does not treat `game/hebbel/` as an embedded repository.

## Consequences

- Old commits stay only in the old repository.
- Every path in the docs is relative to `game/hebbel/`.
