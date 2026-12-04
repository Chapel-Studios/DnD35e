# POC Phase 8: Pipeline & Branching

**Status**: ✅ Complete

> **Milestone**: POC
> **Dependencies**: —
> **Goal**: Lock in the branching model, PR gates, and release pipeline so every subsequent phase ships through the same flow. Independent of the rest of POC — can run any time before POC closes — but the test runner from poc.4 plugs into the PR gate when it lands.

This phase is closed for the POC audit. The repo-owned workflow work and GitHub-side setup that remain are tracked in POC 11 Tasks 11.38–11.40. The earlier pipeline proposal, PR #45, was closed without merging and is historical rather than a completion signal.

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

E2E tests do **not** run on every PR — they require a live Foundry instance with a license, which is not redistributable to GitHub-hosted runners. Instead, E2E runs in three places, all on a self-hosted runner that has the Foundry installer and license file available:

| When | Workflow | Trigger | Purpose |
|------|----------|---------|---------|
| **Nightly against `dev`** | `.github/workflows/e2e-nightly.yml` | `schedule: cron` (overnight, repo timezone) | Catch drift early on the integration branch |
| **Dev → main promotion** | `.github/workflows/e2e-promotion.yml` | `pull_request` to `main` | Required check; no promotion to `main` on broken E2E |
| **Release tag** | `build.yml` (existing) | `push` of `v*.*.*` tag | Final gate before release; no bad release ships |

**Self-hosted runner requirements** (one-time admin setup, tracked separately as ops):
- Linux host (or Windows if preferred)
- Foundry v14 installed at a known root path; runner sets `FOUNDRY_ROOT_PATH` env (consumed by `scripts/setup-e2e.mjs` in lieu of `local.config.json`)
- Node 20+, Playwright browsers installed (`npx playwright install`)
- Repo `runs-on` label set to identify the runner (e.g. `[self-hosted, foundry]`)

**License provisioning** (CI runs without a Foundry license at the default path):
- Store the contents of a signed `Config/license.json` (from any activated Foundry install) as a GitHub Actions secret named `E2E_LICENSE_JSON`
- `scripts/setup-e2e.mjs` writes it verbatim to the provisioned data dir — no network call to Foundry's license server
- Signed payloads are portable across machines; the same secret works for nightly, promotion, and release workflows
- Resolution order in the script: `E2E_LICENSE_JSON` env → `E2E_LICENSE_PATH`/`foundryLicenseFile` config → `<foundryRootPath>/Config/license.json` (local dev fallback)

**Test world snapshot**: committed under `tests/e2e/fixtures/test-world/`. `world.json` is generated from `world.json.template` (sibling of the world dir) by `scripts/build-test-world-json.mjs`, wired into `pretest:e2e`. CI does not need to rebuild the snapshot — it's pristine in the repo and copied into the runner's data dir each run.

**Local dev**: `npm run test:e2e` runs against the developer's local Foundry, configured via `local.config.json` (`foundryRootPath` canonical, `foundryDataPath`/`foundryLicenseFile` optional overrides). Same Playwright config as CI.

E2E test scaffold and helpers are owned by **poc.4**. This phase only wires them into CI.

## 8.5 Coverage Monitoring

Vitest built-in thresholds, configured in `vite.config.ts` under `test.coverage.thresholds`. Numbers are filled in **after poc.4 establishes the test suite** — run `npm run coverage`, record baseline, commit thresholds slightly below those numbers. Any PR that drops a metric below floor fails the `test.yml` check.

## 8.6 Phase ↔ Milestone ↔ Label Sync

`docs/migration-plan/phases.json` is the source of truth for the roadmap and drives:

- GitHub milestones (`scripts/sync-milestones.mjs`, run by `sync-phases.yml` on push to `dev`)
- `.github/labels.yml` phase section (`scripts/generate-labels.mjs`, run in `prebuild` and on push to `dev`; `sync-labels.yml` pushes labels to GitHub)

This replaces the legacy `version.yaml` / `update-version.yml` stack.

## 8.7 Files Involved

These are the target files for the remaining repository-owned work, now tracked in POC 11 Tasks 11.38–11.40. `phases.json` already exists; its synchronization scripts and workflows do not.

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
- [x] Story 5 — E2E workflows, runner/license provisioning, branch-protection checks, and verification routed to POC 11 Task 11.40.
- [x] Preserve current branch-review requirements while adding required checks: two approvals on `dev`, one on `main`.

---

## Related

- [POC 11 Cleanup](phase-11-poc-cleanup.md) — remaining Phase 8 implementation and operations tasks
- [poc/phase-04-testing-infrastructure.md](phase-04-testing-infrastructure.md) — provides `npm run test:ci` for the PR gate
- [PR #45](https://github.com/Chapel-Studios/DnD35e/pull/45) — closed without merging; historical proposal
