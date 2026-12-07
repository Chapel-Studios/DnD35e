# POC Phase 8: Pipeline & Branching

**Status**: ✅ Complete

> **Milestone**: POC
> **Dependencies**: —
> **Goal**: Lock in the branching model, PR gates, and release pipeline so every subsequent phase ships through the same flow. Independent of the rest of POC — can run any time before POC closes — but the test runner from poc.4 plugs into the PR gate when it lands.

This phase is closed for the POC audit. PR/release and branch-check work was accepted in POC 11; the Foundry E2E runner moved to [Alpha Phase 12](../alpha/phase-12-enhancements.md#completion-checklist). The earlier pipeline proposal, PR #45, was closed without merging and is historical rather than a completion signal.

---

## 8.1 Branching Model

**Decided**: `feature/*` → `dev` → `main` → `release/*` → Foundry publish

| Branch | Purpose |
|--------|---------|
| `feature/*` | All development work. Branched from `dev`, merged back via PR. |
| `dev` | Integration branch. All features land here first. Acts as staging — power users who want bleeding-edge builds pull from here. Tests must pass before any PR merges. |
| `main` | Pre-release staging. When `dev` is stable, a PR from `dev` → `main` promotes it. Power users can download from here before Foundry publish. Tests must pass. |
| `release/*` | Tagged release branch cut from `main`. Published to Foundry package repository. Read-only after publish. |
| `hotfix/*` | Off `main`, bypasses `dev`, with mandatory backport to `dev`. Not yet exercised. |

**No RC branches.** Tags on `main` are the canonical release marker.

The branching and CI reference documents named in the original plan are not present; creating/updating them is included in POC 11 Task 11.38.

## 8.2 PR Gate (`test.yml`)

A new workflow `.github/workflows/test.yml` runs on every PR targeting `dev` or `main`:

- Triggers: `pull_request` to `dev`, `main`
- Steps: `npm ci` → existing `prebuild` (lint + typecheck) → `npm run test:ci` → `npm run coverage`
- Branch protection: `test.yml` is a required status check. Preserve the current review requirements: two approvals on `dev`, one on `main`.
- **Vitest only** \u2014 E2E does not run here (see \u00a78.4)

`npm run test:ci` executes the real Vitest suite established in poc.4. Coverage is run separately so the configured thresholds can fail the PR gate.

## 8.3 Release Pipeline (`build.yml`)

`build.yml` is tag-driven (`v*.*.*` on `main`):

- Runs `npm run test:ci` before build so release tags cannot be cut on broken code
- Builds, zips, creates a GitHub Release
- Version validated against `package.json` (single source of truth)

`dev → main` promotion is PR-gated; auto-merge on green checks is deferred until release cadence is established.

## 8.4 E2E in CI

Foundry E2E tests do not currently run in CI. The earlier self-hosted runner, schedule, and release-gate proposal was not implemented or selected. Revisit hosting, license handling, and automation scope under the [Alpha runner task](../alpha/phase-12-enhancements.md#completion-checklist).

Local Playwright tests use a configured Foundry installation and a test-world snapshot. The current setup wipes its configured E2E data directory and teardown kills the process on its configured port; it must not be used against shared or unverified resources.

## 8.5 Coverage Monitoring

Vitest built-in thresholds, configured in `vite.config.ts` under `test.coverage.thresholds`. Numbers are filled in **after poc.4 establishes the test suite** — run `npm run coverage`, record baseline, commit thresholds slightly below those numbers. Any PR that drops a metric below floor fails the `test.yml` check.

## 8.6 Phase ↔ Milestone ↔ Label Sync

`docs/migration-plan/phases.json` is the source of truth for the roadmap and drives:

- GitHub milestones (`scripts/sync-milestones.mjs`, run by `sync-phases.yml` on push to `dev`)
- `.github/labels.yml` phase section (`scripts/generate-labels.mjs`, run in `prebuild` and on push to `dev`; `sync-labels.yml` pushes labels to GitHub)

This replaces the legacy `version.yaml` / `update-version.yml` stack.

## 8.7 Files Involved

These are historical proposal targets, not a current implementation checklist. Foundry E2E automation moved to [Alpha Phase 12](../alpha/phase-12-enhancements.md#completion-checklist); phase synchronization remains deferred.

| Action | Path | Notes |
|--------|------|-------|
| Create | `.github/workflows/test.yml` | PR gate (Vitest only — fast) |
| Create | `.github/workflows/e2e-nightly.yml` | Nightly E2E against `dev` (self-hosted) |
| Create | `.github/workflows/e2e-promotion.yml` | E2E gate on `dev → main` PRs (self-hosted) |
| Modify | `.github/workflows/build.yml` | Tag-driven; adds `npm run test:ci` step (Vitest) and `npm run test:e2e` step (self-hosted) |
| Create | `.github/workflows/sync-phases.yml` | Push-to-`dev` milestone + label sync |
| Create | `.github/workflows/sync-labels.yml` | Pushes `labels.yml` to GitHub |
| Create | `.github/labels.yml` | Wave-organized; phase section auto-generated |
| Modify | `docs/migration-plan/phases.json` | Roadmap source of truth; add sync consumers |
| Create | `scripts/sync-milestones.mjs` | Milestone sync |
| Create | `scripts/generate-labels.mjs` | Label section regeneration |
| Delete | `version.yaml`, `scripts/update-version-yaml.mjs`, `.github/workflows/update-version.yml` | Replaced by the above |
| Create | `docs/branching-strategy.md`, `docs/architecture/ci-cd-pipeline.md` | Reference docs matching the implemented branching and CI pipeline |

---

## Skill Routing

| Story | Routing | Notes |
|-------|---------|-------|
| 1 — PR gate workflow | Lead dev | Branch protection setup is admin-gated |
| 2 — Release pipeline | Lead dev | Tag → Release flow needs verification on a throwaway tag |
| 3 — Phases.json sync | Flexible | Pattern-following once scripts exist |
| 4 — Coverage thresholds | Lead dev or pair | Runs after poc.4 |
| 5 — E2E CI workflows | Lead dev | Self-hosted runner setup + three workflows; depends on poc.4 helpers |

---

## Completion Checklist

### ✅ Closed for the POC audit

- [x] Story 1 — PR gate implementation and verification routed to POC 11 Task 11.38.
- [x] Story 2 — Release test/build pipeline and verification routed to POC 11 Task 11.38.
- [x] Stories 3–4 — `phases.json` synchronization and coverage thresholds routed to POC 11 Task 11.39.
- [x] Story 5 — branch checks accepted in POC 11; unimplemented E2E runner work moved to [Alpha Phase 12](../alpha/phase-12-enhancements.md#completion-checklist).
- [x] Preserve current branch-review requirements while adding required checks: two approvals on `dev`, one on `main`.

---

## Related

- [POC 11 Cleanup](phase-11-poc-cleanup.md) — remaining Phase 8 implementation and operations tasks
- [poc/phase-04-testing-infrastructure.md](phase-04-testing-infrastructure.md) — provides `npm run test:ci` for the PR gate
- [PR #45](https://github.com/Chapel-Studios/DnD35e/pull/45) — closed without merging; historical proposal
