# 3.5 SRD System

## Acknowledgments

This project is a ground-up remake of the original [3.5e SRD system for Foundry VTT](https://foundryvtt.com/packages/D35E), developed by Antoni "Rughalt" Sobkowicz. We thank Rughalt for building and maintaining the D35E system and for allowing this successor project to move forward.

The original D35E codebase served as our primary technical reference throughout development. Its data models, UI conventions, and overall feature set directly shaped the architecture and scope of this implementation.

> **Note:** This repository is currently an early proof of concept and is not yet a feature-complete replacement for the original D35E system.


Project code, game content, and artwork have different terms. See
[`NOTICE`](NOTICE), [`LICENSE`](LICENSE), [`OGL-1.0a.txt`](OGL-1.0a.txt), and
[`THIRD_PARTY_LICENSES.txt`](THIRD_PARTY_LICENSES.txt).

* The Foundry types include work by the PF2e system developers. See
  [`types/foundry/NOTICE`](types/foundry/NOTICE) and
  [`types/foundry/LICENSE`](types/foundry/LICENSE) for attribution and Apache-2.0 terms.

## Bugs and feedback

Use the [GitHub issue forms](https://github.com/Chapel-Studios/DnD35e/issues/new/choose)
to report a bug or share feedback/suggestions. Bug reports ask for your system
and Foundry versions, reproduction steps, and expected versus actual behavior.
Screenshots and logs are welcome, but remove license keys, passwords, secrets,
and private world data before posting.

## Development Setup

1. Install dependencies:
   ```sh
   npm ci
   ```

2. Copy the local config template and set your Foundry install root:
   ```sh
   cp local.config.json.example local.config.json
   ```
   Edit `local.config.json` and set `foundryRootPath` to your Foundry install root (everything else — systems dir, license, app entry — is derived from this):
   ```json
   {
     "foundryRootPath": "C:/Foundry/V14"
   }
   ```
   Set `foundryDataPath` only if your Foundry data dir is not the default `<root>/Data` (i.e. you run Foundry with a custom `--dataPath`).

3. Build:
   ```sh
   npm run build          # production build
   npm run dev:watch      # development watch build
   ```

Build output is written to `<foundryRootPath>/Data/systems/srd35e/` (or `<foundryDataPath>/systems/srd35e/` if `foundryDataPath` is set) when `local.config.json` is present. Without it (e.g. CI), the build falls back to `dist/` automatically.

`npm run dev:watch` leaves all pack databases untouched: it neither compiles packs nor removes stale pack directories. To rebuild packs, stop Foundry and run `npm run packs:build`.

## Build & Release Process

### CI (GitHub Actions)

- Pull requests to `dev` or `main` run prebuild checks, unit tests, and coverage.
  Global coverage floors are 57% statements, 53% branches, 49% functions, and
  59% lines. Falling below any floor fails the coverage command in PR and
  release workflows; required-check branch protection is still pending.
- A `v*.*.*` tag must match the numeric `package.json` version and point to a
  commit on `main`. The release workflow runs the checks before building.
- The workflow creates a **draft prerelease**, not an automatically published
  release. For the first POC, owner-approved manual publication requires testing
  the actual ZIP in an isolated Foundry v14 installation, including a world
  launch and production pack loading. Permanent automated E2E/publication
  gates remain follow-up work.
- Release assets include `srd35e-dist-<tag>.zip` and `system.json`. The ZIP
  contains the system files at its root, without source maps. For a manual
  installation, extract it into Foundry's `Data/systems/srd35e/` directory;
  `system.json` must be at that directory's root.

Node is pinned via `.nvmrc` and used by CI. Newly built release manifests
include versioned GitHub manifest and ZIP URLs for Foundry installation.
Versioned manifest URLs do not provide an automatic update channel; the
already-published `v14.0.0` manifest does not include these URLs.

Milestones track planning goals, not release cadence. Bug patches can ship
between milestones with a new numeric version and matching tag; do not reuse
a published version/tag.

## Foundry Version Updates

Foundry frequently changes its world data layout (LevelDB schema, manifest
fields, migration touchpoints) between releases. Bumping the supported
Foundry version is therefore **not just a metadata change** — the committed
E2E test world snapshot must also be re-migrated and re-snapshotted, or
Playwright runs will fail to launch the world on the new build.

Follow these steps in order whenever the target Foundry version changes.

### 1. Update manifest metadata

Edit **`system.json.template`** (the committed template — `system.json` is
generated):

- `compatibility.minimum` — lowest Foundry version we still support
- `compatibility.verified` — Foundry version this release is tested against

Edit **`tests/e2e/fixtures/test-world/srd35e-e2e/world.json.template`** to
match:

- `coreVersion` — the new full Foundry version (e.g. `"14.359"` → `"15.310"`)
- `compatibility.minimum` / `compatibility.verified`

Both templates feed generated, git-ignored manifests via
`npm run build:system-json` and `npm run build:test-world-json`.

### 2. Re-snapshot the E2E test world

Foundry will migrate the LevelDB stores the first time it opens the world
on a new version. The committed snapshot must be the **post-migration**
state, otherwise every test run will trigger migration writes and our
"hermetic copy" assumption breaks.

1. Follow [`tests/e2e/fixtures/test-world/SETUP.md`](tests/e2e/fixtures/test-world/SETUP.md)
   against the new Foundry version. Start from the committed snapshot —
   copy `tests/e2e/fixtures/test-world/srd35e-e2e/` into your scratch
   Foundry data dir's `Data/worlds/`.
2. Launch Foundry on the new version and open the `srd35e-e2e` world. Let
   it run the migration silently, then **exit cleanly** (do not force-quit
   — LevelDB needs a clean shutdown to flush logs).
3. Copy the migrated `Data/worlds/srd35e-e2e/data/` directory back over
   `tests/e2e/fixtures/test-world/srd35e-e2e/data/`, replacing all files.
4. Delete the Foundry-written `world.json` and let
   `npm run build:test-world-json` regenerate it from the template
   (already wired into `prebuild` and `pretest:e2e`).
5. `git status` should show updates only inside
   `tests/e2e/fixtures/test-world/srd35e-e2e/data/`. The LevelDB files are
   pinned to binary via `.gitattributes` so CRLF conversion cannot corrupt
   them — do not override that.

### 3. Validate

```sh
npm run build      # regenerates system.json and world.json
npm test           # unit tests
npm run test:e2e   # Playwright launches Foundry against the new snapshot
```

If the E2E suite cannot open the world, the migration didn't complete or
the snapshot wasn't copied back cleanly — repeat step 2.

### 4. Bump `.nvmrc` if required

Major Foundry releases occasionally bump the required Node version. Check
the Foundry release notes and update `.nvmrc` to match before opening the
PR, so CI uses the same Node version as the new Foundry build.

### 5. Commit

One commit, scoped to the version bump:

```
chore(foundry): bump verified version to <X.Y.Z>

- system.json.template + world.json.template: compatibility + coreVersion
- tests/e2e/fixtures/test-world/srd35e-e2e/data: re-migrated snapshot
- .nvmrc: <only if Node version changed>
```

## Version metadata automation

`package.json` is the source of the system version. The build uses it to
generate both `system.json` and the E2E test world's `world.json`. Update the
package and lockfile together, for example with `npm version <version>
--no-git-tag-version`, before tagging a release. Versions use three numeric
components; release titles and GitHub's prerelease flag identify POC builds.

## AI Tooling (GitHub Copilot)

This project includes custom instruction files, skills, and agents to provide domain-specific guidance for GitHub Copilot Chat. These are defined in configuration files under `.github/` and integrate with VS Code's Copilot Chat.

**Setup**: VS Code Copilot Chat discovers and loads custom instructions from `.github/copilot-instructions.md` and related configuration files. No additional setup is required beyond opening the workspace in VS Code.

**Invocation**: 
- Custom agents: Use `@agent-name` syntax in Copilot Chat (e.g. `@planning`, `@kb-curator`)
- Custom skills: Use `/skill-name` syntax in Copilot Chat (e.g. `/phase-reference`)
- Instruction files: Load automatically — no user action needed (see below)

### Agents

| Agent | Purpose |
|-------|---------|
| `@planning` | Design new phases, refine architecture, make cross-phase decisions |
| `@silversmith` | Implement phases one checklist item at a time — discuss, build, test, approve |
| `@kb-curator` | End-of-session documentation review, pattern extraction, KB maintenance |

> **Tip**: At the end of every session, type **`@kb-curator curate the kb`** — it reviews your session, proposes documentation updates, and coaches you on AI tools you could have used.

Full list: see [`.github/AGENTS.md`](.github/AGENTS.md)

### Skills

| Skill | Purpose |
|-------|---------|
| `/phase-reference` | Look up which phase covers a feature, track progress, check dependencies |
| `/phase-planning` | Improve planning docs — consolidate, update checklists, extract patterns |
| `/foundry-reference` | Query Foundry VTT v14 API, data structures, hooks, and common patterns |
| `/system-comparison` | Compare how D35E (legacy), dnd5e, and PF2e Foundry systems implement mechanics |
| `/srd-lookup` | Look up raw 3.5e SRD rules — spells, feats, conditions, combat mechanics |
| `/d35e-reference` | D35E legacy system schema — item types, actor paths, `changes[]` template |
| `/implementation-guide` | Step-by-step workflows for adding item types, mechanics, or compendium entries |
| `/e2e-testing` | Add a Playwright E2E spec — selectors, helpers, isolation, pitfalls |

Full list: see [`.github/AGENTS.md`](.github/AGENTS.md)

### Instruction Files

Context-specific instructions stored in `.github/instructions/`. Each file has frontmatter with a `description` used for contextual matching. Files with an `applyTo` glob auto-load when editing matching files; files without it are included by Copilot when it determines they are relevant to the current task.

| File | Loading | Covers |
|------|---------|--------|
| `vue-sheet-patterns` | Auto-loads on `src/**/*.vue` | Sheet view modes, EditValue, FormGroups |
| `foundry-data-fields` | By relevance | Field types, hierarchy, options |
| `srd35e-patterns` | By relevance | Composition chains, data models, formulas, AEs |
| `srd35e-field` | By relevance | Compound field shape, value access, type patterns |
| `form-groups` | By relevance | FormGroup variants, API, layout patterns |
| `formula-familiar` | By relevance | FormulaFamiliar autocomplete system |
| `e2e-testing` | Auto-loads on `tests/e2e/**` | Playwright selectors, helpers, isolation, blur/overlay/view-mode pitfalls |

### Discovery

For the full list with detailed capabilities, see [.github/AGENTS.md](.github/AGENTS.md).

---

## License

Project-owned code is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE),
with additional permissions described in [NOTICE](NOTICE).

### What you can do
- Use, study, and modify the code for noncommercial purposes.
- Publish and share noncommercial forks, preserving the required notices.
- Charge for hosting official releases, including modifications needed for
  compatibility with the hosting service.
- Develop and sell independently authored modules that call APIs, wrap or extend
  classes, and monkey-patch or replace system behavior at runtime.

### Commercial use
The additional permissions do not authorize selling modified standalone versions
or distributing project-owned implementation code in a module. Commercial uses
outside these permissions may require separate permission. PolyForm includes
specific permissions for certain organizations regardless of their funding;
see [LICENSE](LICENSE).

These are summaries, not substitutes for the license and additional permissions.
PolyForm does not require fork authors to publish their changes.

### Attribution and other material
Required Notice: This project includes DnD35e code by RevJake.
Required Notice: Original source: https://github.com/Chapel-Studios/DnD35e

Game data and artwork are not automatically covered by the code license; their
applicable terms are under review. Third-party material retains its own terms,
and earlier license grants may still apply; see [NOTICE](NOTICE).
