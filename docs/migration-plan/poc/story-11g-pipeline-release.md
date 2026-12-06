# POC 11G: Pipeline and Release Plumbing

**Status**: In progress

**Parent**: [POC 11 Story G](phase-11-poc-cleanup.md#story-g--pipeline-and-repository-protection)

**Goal**: Prove a safe, repeatable path from tested source to an installable Foundry v14 GitHub prerelease. A public, unadvertised and unpolished GitHub prerelease is acceptable; a Foundry package listing is deferred.

**Immediate delivery**: Publish `POC 14.0.0` / `v14.0.0` at the end of this conversation. [Milestone 9](https://github.com/Chapel-Studios/DnD35e/milestone/9) and [tracking issue #117](https://github.com/Chapel-Studios/DnD35e/issues/117) track this first publication, not completion of all Phase 10/11 work.

## Table of Contents

1. [Checklist: suggested order](#checklist-suggested-order)
2. [Scope and release boundary](#scope-and-release-boundary)
3. [Current state](#current-state)
4. [Versioning proposal](#versioning-proposal)
5. [Implementation and verification](#implementation-and-verification)
6. [Open decisions](#open-decisions)
7. [References](#references)

## Checklist: suggested order

Each numbered item is a proposed execution stop; agree on grouping before implementation and verify each stop before proceeding. G.1-G.3 in the parent phase remain the summary checklist until their full criteria are satisfied.

1. [ ] **Agree on release and version policy.** Settle the remaining installation method and runner host/trust boundaries. The owner approved numeric POC versions, retaining the existing team review setup, and an unadvertised public GitHub prerelease. Keep the existing repository name while its trademark implications are investigated.
2. [ ] **G.1: Version and package foundation.** Make `package.json` the version source for both generated manifests; keep the lockfile consistent; replace the legacy version updater; build an isolated production ZIP with a valid `system.json`, production packs, and required notices. Test archive layout and installability without overwriting a live installation.
   - [x] Implement the numeric package version source and remove the legacy updater; verify the isolated build, generated manifests, ZIP contents, and manual extraction.
   - [ ] Verify installation and production pack loading in Foundry using the actual release artifact.
3. [ ] **G.1: PR and release gates.** Add a PR workflow for `dev` and `main`; validate package version against the tag; require test success before packaging and release creation. Fail on mismatches and failing checks. Update pipeline/installation reference documentation.
   - [x] Implement the workflows and verify unit tests, coverage, YAML parsing, and tag/ancestry guard locally.
   - [x] Verify the PR checks in GitHub: #116 passed `CI / Checks` and merged into `dev` on 2026-12-06.
   - [ ] Verify the release workflow in GitHub; keep automatic publication disabled and manually publish only after verifying the actual artifact in isolated Foundry.
4. [ ] **G.2: Coverage, current release tracking, and user feedback.** Measure and record coverage, set enforceable floors just below baseline, prove a failing threshold fails the gate, track the immediate first-publication goal, and provide guided bug/feedback issue forms. Automated roadmap/phase synchronization and future-wave tracking are deferred.
   - [x] Verify locally and approve coverage floors and the below-threshold failure path (owner approval: 2026-12-06). GitHub execution remains pending the next PR.
   - [x] Create the first-publication milestone and one progress-tracking issue: milestone 9 and #117. Existing milestones, labels, and issue assignments were preserved.
   - [x] Implement, locally validate, and obtain owner approval for predefined Bug report and Feedback / suggestion issue forms; preserve the existing user-story template.
   - [ ] Verify issue forms are available through the default branch before publication.
5. [ ] **G.3 follow-up: Foundry runner and E2E automation.** Decide and provision a trusted v14 runner and license securely; implement nightly, promotion, and tag-release E2E gates. Verify passing and failing paths, isolation, and secret handling. Not a prerequisite for the owner-approved manually verified first prerelease; automatic publication remains disabled.
6. [ ] **G.1/G.3: GitHub configuration.** Add required checks while retaining the existing team review setup. Identify obsolete Actions and remove or disable them only after verifying they are unused. Verify checks actually block merges and release publication when they fail. Do not rename the repository unless separately approved.
7. [ ] **End-to-end proof and GitHub prerelease.** Run the pipeline on an approved commit: inspect the actual ZIP and manifest, install into an isolated Foundry v14 data directory, launch a test world, and verify representative production packs load. Record workflow runs, artifact/version identity, and results.

The owner's prerelease checklist and remaining POC 10 work still precede an advertised public release, but do not prevent an unadvertised GitHub prerelease to prove this pipeline. A Foundry directory listing is explicitly deferred pending agreement with the D35E team.

## Scope and release boundary

**In scope:** PR and tag gates, versioning, production packaging necessary for an installable artifact, current release tracking, guided user bug/feedback forms, coverage, E2E runner and workflows, repository protection, release instructions, and proof of the pipeline.

**Owner scope revision (2026-12-06):** the roadmap is not trusted while Alpha is awaiting replanning. Do not enforce roadmap/phase-data agreement or create future-wave milestones/labels. The unmerged automated sync implementation was withdrawn before any GitHub writes; retain the approved coverage work. Use the current Phase 10/11 plans to propose POC milestones, and obtain approval for their grouping and any issue assignments before changing GitHub.

**Immediate priority and publication approval (2026-12-06):** remaining POC milestone grouping is follow-up work, not a prerequisite for this conversation's release. The owner approved the first-publication path: the tag pipeline creates a draft, its actual ZIP is installed and verified in isolated Foundry v14 (world launch and production packs), then the verified draft is manually published. Permanent E2E runner/publication automation is follow-up work; automatic publishing remains draft-only.

**Not automatically in scope:** finishing the POC 10 checklist or the product and content work in Stories B-F. The parent phase marks B-F as pre-release work; this plan does not change those dispositions. They are not blanket prerequisites for implementing CI, but a specific failure can block an installable proof or safe distribution:

- **F.1/F.2:** A release archive must contain a valid production manifest and usable production packs. If the current packaging cannot achieve that, fix or coordinate the minimum required packaging work as part of the proof; do not mark the broader Story F complete.
- **F.3/E:** Regardless of release polish, any artifact actually distributed must include applicable licenses, notices and attribution, and must not redistribute content without established permission. Inspect the actual artifact; full content corrections remain tracked in F.3.
- **B-D:** HP, secrets, and equipment/action fixes are not inherently CI dependencies, but failing required tests or a disclosure issue affecting intended recipients must be resolved or explicitly addressed before that proof or distribution.

The repository is public. A GitHub **prerelease** is visible to repository readers; it is not private. The owner accepts this for an unadvertised, unpolished POC. Pushing tags and workflow logs may themselves be public; do not put sensitive data or restricted content in them.

**Install contract:** At minimum, the GitHub release contains a ZIP that a user can extract to a directory named `srd35e` under Foundry's `Data/systems`, with `system.json` at that system directory's root. The merged workflow packages the contents of `dist/` at the ZIP root; actual release installation still requires verification. A separate hosted manifest with `manifest` and `download` URLs is needed if installation through Foundry's manifest-URL UI is desired; this is distinct from manual ZIP extraction and must not be assumed.

## Current state

Historical snapshot from read-only GitHub and repository inspection on 2026-12-05; recheck before applying administrative changes:

- `Chapel-Studios/DnD35e` is public and defaults to `dev`. The remote had no tags or GitHub releases visible to the authenticated user. The working branch was `poc/11g_pipeline_work`.
- The `dev` branch contains `build.yml` and `update-version.yml`. The Actions workflow registry also lists older workflow paths; registry entries alone are not evidence that corresponding files exist on `dev`.
- The existing tag workflow builds and uploads a ZIP, but has no test gate or tag/package version check. `package.json` says `1.0.0`; generated system and E2E world manifests read `version.yaml`, currently `14.0.0-dev.1`. The scheduled legacy updater's recent runs failed at the commit step; the underlying cause was not inspected.
- Branch protection and active rulesets both apply. Classic protection requires two approvals on `dev` and one on `main`; the active rulesets require two approvals and team reviewers on **both**, plus additional review restrictions. Neither ruleset lists required status checks; `main` classic protection has an empty required-check list and `dev` has none. Reconcile both layers rather than assuming the classic setting is the effective total.
- No repository-level Actions secrets or repository self-hosted runners were listed. Organization-level runners/secrets and environment-scoped configuration were not checked; verify access before provisioning.
- Seven existing open milestones and ten labels were returned by the first API page. Preserve user-managed data unless an explicit synchronization policy is agreed.
- `phases.json` exists but is stale: it omits POC 9 and 10 and records statuses inconsistent with the roadmap. Reconcile its authoritative data before enabling any remote sync.
- Local E2E setup supports a license environment variable but requires local configuration for the Foundry path. The current coverage config has no thresholds. The existing lint script uses `--fix`, so CI must detect unwanted changes or use a non-mutating lint invocation.

### Progress after the initial snapshot

- On 2026-12-06, PR #116 merged into `dev` at `15d0ea93922917fc83e34e74c7dd2a8689bad1f1`; its `CI / Checks` run passed. It establishes the numeric package version source, PR checks, and checked root-layout packaging into a draft prerelease, and removes the legacy updater.
- Release execution, actual Foundry installation, E2E, and required-check configuration remain unverified or pending.

## Versioning proposal

**Owner decision:** The first number represents the Foundry generation: `14` for v14-compatible builds, `15` only when v15 is public and the system is compatible. Compatibility metadata remains the authoritative minimum/verified Foundry version.

**Approved:** `14.0.0` / `v14.0.0` for the first POC, then `14.0.1` for the next POC update; use POC in the GitHub release title. Later stage numbers remain illustrative:

| Stage | Manifest / `package.json` | Git tag | GitHub release title/status |
|---|---|---|---|
| First POC build | `14.0.0` | `v14.0.0` | `POC 14.0.0`, prerelease |
| POC fix | `14.0.1` | `v14.0.1` | `POC 14.0.1`, prerelease |
| First alpha | `14.1.0` | `v14.1.0` | `Alpha 14.1.0`, prerelease |
| First beta, illustrative | `14.2.0` | `v14.2.0` | `Beta 14.2.0`, prerelease |
| Stable, illustrative | `14.3.0` | `v14.3.0` | Stable release |

This keeps POC/alpha naming in titles while using numeric, monotonically increasing package versions. The initial minor number is not reserved as the eventual stable version: after `14.1.0`, stable `14.0.0` would be a downgrade. Decide later stage numbering before adopting it.

**Tradeoff:** Numerically `14.0.0` looks stable to SemVer tooling even when GitHub marks it as a prerelease; the release title, notes, and GitHub prerelease flag must communicate its maturity. Pinning the major to Foundry generations is a project-specific compatibility policy, **not strict SemVer major-version semantics**. Incompatible system changes within the same Foundry generation would need explicit release notes and migration policy.

`poc14.0.0` and `alpha14.1.1` are expressive labels but are not standard SemVer versions for `package.json`. SemVer prereleases such as `14.0.0-poc.1` are valid for npm, but Foundry's development guide says its version checks do not support `-` prerelease notation. Furthermore, SemVer compares `alpha` before `poc` at the same numeric version. Do not assume that `14.0.0-poc.1` → `14.0.0-alpha.1` is an upgrade. If the owner prefers suffixes, test actual Foundry v14 comparison and update behavior and resolve those ordering issues before adopting them; do not rely on SemVer comparison alone.

Versioned releases should be immutable in practice: build the same source commit into its matching package version/tag, and use a new version for subsequent changes. A `v` is a Git tag convention, not part of the proposed manifest version.

## Implementation and verification

### Package and PR gate

- Inspect the current build plugin and pack sources; ensure the release uses an isolated output directory, not the developer's or runner's live system directory. Verify `system.json` agrees with `package.json`, the lockfile and tag. Cover missing/invalid versions and mismatches with focused tests.
- Validate the manifest and ZIP contents, including pack paths, release files, excluded development-only content, license texts and attribution. Test extraction and a Foundry launch from a clean, separate data directory. Do not assume automatic manifest-URL installation from a manual ZIP test.
- Run install, prebuild checks, `npm run test:ci`, and `npm run coverage` for PRs targeting both protected branches. Avoid silent lint fixes on CI. Ensure forks and ordinary PRs do not get release credentials.
- Release checks must fail closed: no release asset is created or published on a version mismatch or failed unit/E2E gate. Confirm tag targets are allowed commits on the intended release branch; a tag trigger alone does not enforce ancestry.

### Current release tracking and coverage

- Milestone 9, `POC 14.0.0 - First GitHub prerelease`, and #117 track current publication progress. The seven historical milestones, existing labels, and existing issue assignments were preserved. Remaining Phase 10/11 milestone grouping is deferred until after the immediate release path is agreed.
- **Owner addition (2026-12-06):** GitHub Issue Forms for bug reports and general feedback/suggestions belong to this release story. Bug reports collect system/Foundry versions, reproduction steps, and expected/actual behavior; logs, screenshots, and browser/OS context are optional. Feedback must not require a full bug report. Warn against posting license keys, passwords, secrets, or private world data; preserve unrelated templates/contact links and do not change team assignments.
- **Issue-form implementation (2026-12-06), locally validated and owner-approved:** added [Bug report](../../../.github/ISSUE_TEMPLATE/bug-report.yml), [Feedback / suggestion](../../../.github/ISSUE_TEMPLATE/feedback.yml), and [form chooser configuration](../../../.github/ISSUE_TEMPLATE/config.yml). YAML parsing, unique field IDs, and required/optional shapes passed local validation. Bug reports use the existing `bug` label; feedback has no automatic label or assignee. The existing user-story template remains unchanged. Blank issues are disabled. GitHub rendering/availability remains to be verified after merge into `dev`.
- Automatic milestone/label sync, generated label files, and roadmap-based build checks are deferred until planning is reliable. Their unmerged scripts, workflow, tests, configuration, and phase-data edits were removed; no milestones or labels were created on GitHub.

- Coverage baseline measured on the merged PR #116 source on 2026-12-06:

  | Metric | Baseline | Approved global floor |
  |---|---:|---:|
  | Statements | 57.24% | 57% |
  | Branches | 53.48% | 53% |
  | Functions | 49.32% | 49% |
  | Lines | 59.06% | 59% |

  Floors apply to the existing coverage scope; they do not exclude additional source files or enforce per-file coverage. Locally verified and owner-approved on 2026-12-06; GitHub execution remains pending.

  - `npm run coverage` passed with the configured floors: 171 test files, 1,780 passed tests, and 8 todo. Branch coverage varied between 53.46% and 53.48% across local runs; both remain above the 53% floor.
  - `node node_modules\vitest\vitest.mjs run --coverage --coverage.thresholds.lines 100` ran the same full suite and exited 1 with `Coverage for lines (59.06%) does not meet global threshold (100%)`. No committed threshold or source regression was needed.
  - The initial `npm run coverage -- --coverage.thresholds.lines=100` invocation did not forward the override through the local PowerShell npm wrapper: npm warned about an unknown CLI config and ran coverage without it. That successful run was not accepted as failure-path proof.
  - ESLint and an isolated `npm run build` passed; the build validated 52 source files across three production packs without touching the live Foundry installation. The temporary build tree was removed.

- Milestones track goals, not publication permission or version progression. Bug fixes may ship between milestones as new numeric versions/tags; neither an unassigned issue nor an unfinished milestone blocks a patch. Urgent fixes based on `main` must be brought back to `dev`.
- Capture all reported baseline metrics and set explicit thresholds slightly below them. Demonstrate a below-floor fixture/configuration fails without leaving a deliberate regression in the repository.

### E2E and GitHub protection

- Choose the runner OS and Foundry installation; test Node, Playwright browsers, app path and the existing E2E snapshot. Use a dedicated test data directory, verify the cleanup target before running setup, and avoid concurrent tests on the same port or data directory.
- Runner options to investigate: a GitHub-hosted ephemeral VM, with licensed Foundry provisioned securely per job if feasible and permitted; or a separately hosted self-managed VM with Foundry preinstalled. The owner's laptop is not available as the runner. Compare costs, access to licensed binaries, license handling, E2E runtime and reliability before deciding.
- GitHub documents standard hosted runners as free for public repositories; its standard public Linux VM lists 4 CPUs and 16 GB RAM. This does not prove that the Foundry/Playwright suite works there. Foundry's dedicated-server requirements specify Node 24 or 26 for v14, whereas this repository's `.nvmrc` currently specifies Node 20; check the actual Foundry and build requirements before selecting Node versions.
- Provision the license without printing or committing its contents. Use repository, organization or environment secrets as appropriate; verify availability and cleanup of any temporary files. Do not assume license portability or reuse policy without testing and checking applicable terms.
- Never run untrusted fork PR code on a persistent privileged self-hosted runner with secrets. Define trusted-source/approval rules or an isolated, disposable runner strategy; ensure required checks cannot be bypassed by a skipped job or an untrusted workflow change.
- Run E2E on nightly `dev`, `dev` → `main` promotion, and release candidates. Ensure release publication waits for actual E2E success, not just tag creation. Verify failures surface and block the intended operation.
- Preserve the current dev-team review setup, including effective classic protections, rulesets and bypass rules; do not reduce approvals to accommodate a solo maintainer. Inspect both layers before adding and testing required check names. Use a controlled PR to verify required checks, and keep a documented recovery path.
- Inventory Actions workflows and their triggers before cleanup. Distinguish files present on `dev`, historic registry entries, and GitHub-managed dynamic workflows; do not disable active review or team-notification functionality.
- The existing repository name and `srd35e` system ID need not match for CI or installation. Keep the current name while its trademark implications are investigated. If a rename is later approved, inventory links and remotes and verify redirects, permissions and workflows.

### Proof and publication

- Create the GitHub prerelease and retrieve its actual ZIP for the installation test. A draft may be used for staging, but is not a substitute for proving the published artifact.
- Verify archive paths, production packs, notices, generated version and compatibility, then launch a world using a separate Foundry data directory. Capture results without exposing license material.
- A GitHub prerelease is publicly accessible in this public repository; do not advertise it or submit a Foundry directory listing during 11g. The separate prerelease checklist and remaining POC 10 work precede an advertised release.

## Open decisions

1. Is extracting the ZIP manually sufficient, or should 11g also support installation by a hosted manifest URL and subsequent update checks?
2. Which runner approach is feasible and permitted, and what is the safe policy for untrusted PRs? Can promotion and tag runs be restricted to trusted source commits?
3. **Scope revised by owner (2026-12-06):** preserve existing milestones, labels, and issue assignments; defer automated phase sync and future-wave tracking while Alpha is awaiting replanning. The immediate first-publication milestone and tracking issue exist; remaining POC milestone grouping is follow-up work. The repository-name question remains under investigation.
4. Are the proposed execution stops and sequencing acceptable, or should any be grouped differently?
5. **Resolved (owner approval: 2026-12-06):** manually publish the pipeline-created first draft only after isolated Foundry installation/world/production-pack verification; automatic publication remains disabled pending E2E automation.

## References

- [POC 11 cleanup and Story G](phase-11-poc-cleanup.md#story-g--pipeline-and-repository-protection) — existing acceptance criteria and remaining release work.
- [POC 8 pipeline plan](phase-08-pipeline-and-branching.md) — historical target; reconcile with the actual implementation.
- [Foundry system development](https://foundryvtt.com/article/system-development/) — system directory/manifest and manual versus manifest-URL installation.
- [Foundry package versioning guidance](https://foundryvtt.com/article/intro-development/#appendix-about-package-versioning) — basic numeric versions and prerelease notation limitation.
- [SemVer 2.0.0](https://semver.org/) and [npm package version](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#version) — syntax and precedence.
- [GitHub release management](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository) — draft and prerelease behavior.
- [GitHub-hosted runner specifications](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) and [self-hosted runners](https://docs.github.com/en/actions/concepts/runners/self-hosted-runners) — runner options and responsibilities.
- [Foundry requirements](https://foundryvtt.com/article/requirements/) and [Foundry license](https://foundryvtt.com/article/license/) — dedicated-server requirements and license terms.
