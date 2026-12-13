# POC Phase 11: POC Cleanup

**Status**: 🔶 In Progress

> **Milestone**: POC  
> **Dependencies**: poc.1, poc.2, poc.3, poc.4, poc.5, poc.6, poc.7, poc.8, poc.9, poc.10  
> **Goal**: Separate cleanup needed for a working PoC release from follow-up hardening and polish.

> **To story — settings cleanup**:
> - **Reads**: all system setting reads should go through the typed `getSystemSetting()` accessor (`src/settings/shared/systemSettings.mts`); `useSettingsStore` already builds on it. About 40 direct `game.settings.get(SYSTEM_ID, ...)` call sites remain, and `SystemSettings` does not yet list every registered key. Migrate them and complete the type.
> - **Saves**: settings menus should save through `saveSystemSettings()`, which honours `requiresReload` like Foundry's core dialog. Combat, Game Rules and Display use it; Skills, Roll, Health and Currency still call `game.settings.set` directly.
> - **Reload audit**: review every registered setting and add `requiresReload: true` where a change only takes effect after reload (data preparation, registration-time behaviour, cached UI). Only `disableAmmoTracking` has it so far.

---

## Table of Contents

1. [Checklist](#checklist)
2. [Overview & Scope](#overview--scope)
3. [Story Chart](#story-chart)
4. [Stories](#stories)
5. [Notes for Future Additions](#notes-for-future-additions)

---

## Checklist

### ✅ Complete
- [x] Create cleanup phase stub and register in roadmap tracking.
- [x] [E.1 / 11.25](#task-1125--resolve-phase-1-licensing-and-foundry-types-provenance) Review project licensing and Foundry type-definition provenance.
- [x] [E.2](#e2--srdogl-licensing) Review SRD/OGL licensing.
- [x] [E.3](#e3--remove-placeholder-roll-cursor) Disable the unfinished roll cursor.
- [x] [A.3 / 11.24](#a3--formgroup-permissions-and-masked-editing) Check FormGroup permissions and masked editing, coordinating with 11.11 and 11.13; fix actual gaps.
- [x] [P](#story-p--system-rebrand) Rebrand the system as 3.5 SRD System (`srd35e`).
- [x] [G.1 / 11.38](#task-1138--add-pr-and-release-test-gates) PR and release workflows are accepted by the owner.
- [x] [G.2 / 11.39](#task-1139--add-phase-sync-and-coverage-thresholds) Coverage, issue forms, and first-publication tracking are complete; automated phase sync is deferred.
- [x] G.3 branch checks are accepted; the Foundry E2E runner is moved to [Alpha Phase 12](../alpha/phase-12-enhancements.md#completion-checklist).

### ❌ Not Started — Before PoC release

- [x] [A.1 / 11.1](#a1--formgroup-update-correctness) Check FormGroup updates for lost writes or unsurfaced errors; fix any actual failures.
- [x] [A.2 / 11.13](#task-1113--review-multi-option-toggle-permissions) Review multi-option toggle visibility and editability handling.
- [ ] [B.1 / 11.8](#task-118--token-hud-store-integration-and-shared-hp-bars) Reuse the character-sheet HP bar presentation for token HP bars, including negative HP.
- [ ] [B.2 / 11.11](#task-1111--reassess-skipped-actor-hp-mask-test) Check masked actor HP behavior and fix any missing intended functionality.
- [ ] [B.3 / 11.21](#task-1121--hp-driven-conditions) Automate HP-driven conditions and their mechanics using the built-in condition system.
- [ ] [C.1 / 11.9](#task-119--hide-undisclosed-effects-from-field-tooltips) Prevent field effect indicators and tooltips from disclosing hidden effects.
- [ ] [C.2 / 11.10](#task-1110--secret-image-masking-and-refresh) Complete secret image masking, authoring, and refresh.
- [ ] [C.3 / 11.28](#task-1128--remove-stale-player-edit-secrets-on-reveal) Remove stale Player Edit Secrets when Reveal All is used.
- [ ] [D.1 / 11.14](#task-1114--reassess-the-equipment-slot-none-option) Correct the equipment-slot "none" option so it does not mark an item equipped.
- [ ] [D.2 / 11.15](#task-1115--configurable-action-availability-enforcement) Add warn/allow and enforce action-availability modes with a GM bypass.
- [ ] [F.1 / 11.31](#task-1131--verify-compendium-manifest-and-folder-round-trip) Verify production manifest schema, pack exposure, and Foundry loading.
- [ ] [F.2](#f2--production-pack-builds) Ensure production builds include packs.
- [ ] [F.3](#f3--release-pack-data-cleanup) Update release pack data, actions, descriptions, and missing fields for the current system.
- [ ] Address poc.10's prerelease playtest follow-ups: [ranged attacks](./phase-10-basic-combat.md#prerelease-playtest--ranged-attacks), [AoO experience](./phase-10-basic-combat.md#prerelease-playtest--aoo-experience), and [bonus rounds](./phase-10-basic-combat.md#prerelease-playtest--bonus-rounds).

### ❌ Not Started — After PoC release

- [ ] [H.1 / 11.1](#task-111--formgroup-updater-contract-pass) Standardize FormGroup updater contracts (async Promise-returning callbacks).
- [ ] [H.2 / 11.24](#task-1124--formgroup-audit-backlog) Review and address the remaining FormGroup API migration and audit backlog.
- [ ] [I.1 / 11.8](#i1--token-hud-store-refactor) Refactor Token HUD data into Pinia stores and add focused coverage.
- [ ] [I.2 / 11.11](#i2--actor-hp-mask-regression-test) Reassess and restore the skipped actor HP mask test.
- [ ] [J.1](#j1--whole-item-secrets) Support whole-item Secrets.
- [ ] [J.2 / 11.2](#task-112--ae-pipeline-codebase-todos-moved-from-poc7) AE pipeline codebase TODOs (`_shimChanges` blocked on v16 upgrade; `Hooks.onError`/`LogHelper` still open) — moved from poc.7. `createDialog` type cast fixed directly (no `as any` needed).
- [ ] [J.3 / 11.18](#task-1118--review-effect-duration-inputs) Review shared value/unit input reuse for effect duration.
- [ ] [J.4 / 11.30](#task-1130--cache-material-types-for-aspectpicker) Cache named Material ActiveEffect entries for parent-material AspectPicker suggestions.
- [ ] [K.1 / 11.7](#task-117--show-total-item-value-for-stacked-quantities) Show total stack value on item sheets in display modes when quantity > 1, respecting visibility and masking.
- [ ] [L.1 / 11.31](#l1--development-manifest-and-folder-round-trip) Verify the development manifest and compendium folder round-trip.
- [ ] [L.2](#l2--non-production-pack-build-triggers) Restrict non-production pack-build triggers.
- [ ] [L.3 / 11.32](#task-1132--verify-and-document-the-csv-authoring-workflow) Verify and document the CSV authoring workflow.
- [ ] [M.1 / 11.23](#task-1123--review-eslint-configuration) Review ESLint semistandard integration.
- [ ] [M.2 / 11.19](#task-1119--review-event-checker-registry) Review event checker registration and its stale registry TODO.
- [ ] [M.3 / 11.20](#task-1120--review-document-id-typing) Review Foundry document ID typing in the document mixin.
- [ ] [N.1 / 11.3](#task-113--lang-file-cleanup-organization--deduplication) Lang file cleanup — organize and deduplicate `src/lang/en/*.json`.
- [ ] [N.2 / 11.4](#task-114--review-_displaynamedisplayname-getters-on-itemsrd35e) Review `_displayName`/`displayName` getters on `ItemSrd35e` (duplicate `name` getter's logic — still needed?).
- [ ] [N.3 / 11.6](#task-116--remove-redundant-per-component-localize-redeclarations) Remove redundant per-component `localize` redeclarations now that `app.config.globalProperties.localize` covers template-only usage.
- [ ] [N.4 / 11.17](#task-1117--review-header-name-formula-wrapper) Review the header name formula wrapper and display hints.
- [ ] [O.1 / 11.12](#task-1112--investigate-field-permissions-e2e-flakiness) Investigate field-permissions E2E flakiness and parallel execution; address it before release if it blocks the pipeline.
- [ ] [O.2 / 11.16](#task-1116--formgroup-control-slot-tests) Resolve NumberFormGroup and TextFormGroup editable control-slot tests.
- [ ] [O.3 / 11.22](#task-1122--restore-projectile-action-type-coverage) Restore projectile action type coverage.
- [ ] [O.4 / 11.26](#task-1126--verify-material-ae-ux-in-the-dev-world) Verify Material AE UX in the dev world.
- [ ] [O.5 / 11.27](#task-1127--test-compendium-transfer-of-embedded-secret-aes) Test compendium transfer of embedded Secret AEs.
- [ ] [O.6 / 11.29](#task-1129--verify-localization-across-current-ui) Verify localization across current UI.
- [ ] [O.7 / 11.33](#task-1133--cover-material-ae-application-and-stacking-integration) Cover Material AE application and stacking integration.
- [ ] [O.8 / 11.34](#task-1134--test-compendium-uuid-helpers) Test compendium UUID helpers.
- [ ] [O.9 / 11.35](#task-1135--test-actor-ac-contributions) Test actor AC contributions.
- [ ] [O.10 / 11.37](#task-1137--cover-d20roll-serialization-and-save-roll-contracts) Cover D20Roll serialization and save-roll contracts.
- [ ] [O.11 / 11.41](#task-1141--cover-token-ruler-movement-budget-feedback-in-e2e) Cover token ruler movement-budget feedback in E2E.
- [ ] [O.12 / 11.42](#task-1142--cover-movement-action-hud-capability-gates-in-e2e) Cover movement-action HUD capability gates in E2E.
- [ ] [Q.1](#q1--clean-up-local-and-origin-branches) Review and clean up obsolete local and origin branches.
- [ ] [Q.2](#q2--review-code-maintainability) Review code for duplication, code smells, and tangled control flow.

- [ ] Add more POC cleanup tasks as they are discovered during final POC work.

---

## Overview & Scope

This phase collects cleanup candidates discovered during POC and separates release requirements from follow-up work.

Use it to track unfinished intended functionality, pipeline and legal work, and debt discovered while implementing earlier POC phases.

Add further cleanup candidates as they are discovered, with an explicit release bucket.

Release buckets are a first-pass triage, not an execution order. Existing tests still run in the release pipeline; new test backfill can follow release. Split tasks have separate references in each checklist bucket. Story letters identify work, not delivery order.

Original task IDs and headings are retained for cross-references. The checklist uses story references alongside those IDs; Stories A-G and P are before-release work, while Stories H-O and Q are post-release follow-ups.

---

## Story Chart

| Story | Timing | Scope | Dependencies |
|---|---|---|---|
| [A](#story-a--formgroup-correctness-and-permissions) | Before | Updater reliability and permission checks. | No additional story dependency specified. |
| [B](#story-b--hp-conditions-and-token-bars) | Before | Shared HP bars, masked HP behavior, and HP-driven conditions. | No additional story dependency specified. |
| [C](#story-c--secrets-and-effect-disclosure) | Before | Effect disclosure, secret images, and reveal cleanup. | No additional story dependency specified. |
| [D](#story-d--equipment-and-action-availability) | Before | Equipment slot correctness and action policies. | No additional story dependency specified. |
| [E](#story-e--licensing-and-provenance) | Before | Project and Foundry types review, plus SRD/OGL licensing. | No additional story dependency specified. |
| [F](#story-f--production-compendium-packaging) | Before | Production pack builds, manifests, loading, and release data cleanup. | Pack data cleanup coordinates with E.2 for SRD/OGL licensing. |
| [G](#story-g--pipeline-and-repository-protection) | Before | Release and PR gates, current release tracking/feedback forms, coverage, and branch protection. | The Foundry E2E runner moved to [Alpha Phase 12](../alpha/phase-12-enhancements.md#completion-checklist). |
| [H](#story-h--formgroup-api-cleanup) | After | Updater contracts and remaining FormGroup audit. | No additional story dependency specified. |
| [I](#story-i--token-hud-and-hp-test-follow-ups) | After | Token HUD store refactor and masked HP test. | No additional story dependency specified. |
| [J](#story-j--active-effects-materials-and-secrets) | After | AE pipeline, duration inputs, Material suggestions, and whole-item Secrets. | No additional story dependency specified. |
| [K](#story-k--item-stack-value) | After | Display total stack value. | No additional story dependency specified. |
| [L](#story-l--development-compendium-and-authoring) | After | Development manifest, pack-build triggers, and authoring workflow. | No additional story dependency specified. |
| [M](#story-m--tooling-and-document-infrastructure) | After | ESLint, event-check registration, and document ID typing. | No additional story dependency specified. |
| [N](#story-n--sheet-presentation-and-localization) | After | Language organization, display-name accessors, and formula wrapper review. | No additional story dependency specified. |
| [O](#story-o--testing-and-verification-backfill) | After | Deferred component, integration, manual, and E2E verification. | No additional story dependency specified. |
| [P](#story-p--system-rebrand) | Before | System rebrand to 3.5 SRD System (`srd35e`). | Repository-name decision remains separate; release ZIP content review remains in F.3. |
| [Q](#story-q--repository-and-code-maintenance) | After | Branch cleanup and code maintainability review. | No additional story dependency specified. |

Fix test flakiness before release if it blocks the required pipeline. The [Advanced Active Effect change editor](../post-release/WISHLIST.md#advanced-active-effect-change-editor) remains on the wishlist with no assigned phase.

---

## Stories

### Story A — FormGroup correctness and permissions

**Timing**: Before PoC release.

**Scope**: Updater reliability and permission checks.

#### A.1 — FormGroup update correctness

**Objective**: Check FormGroup updates for lost writes or unsurfaced errors and fix actual failures. The broader updater contract is tracked in H.1 (Task 11.1).

FormGroup updates report failures without a serialization queue. Rare rapid edits can overwrite earlier updates; optimistic editing is deferred to the [wishlist](../post-release/WISHLIST.md#optimistic-formgroup-updates).

#### Task 11.13 — Review multi-option toggle permissions

**Story reference**: A.2

**Objective**: Assess the visibility and editability TODO in [`MultiOptionToggle.vue`](../../../src/vue/components/fields/MultiOptionToggle.vue) against its current consumers.

**Draft acceptance criteria**:
- Identify consumers that act on permission-controlled document fields and verify their visibility and editability behavior, including read-only sheets.
- Address any gaps at the appropriate component or consumer boundary without imposing document-specific behavior on unrelated generic toggles.
- Add focused coverage for any permission behavior changed.

#### A.3 — FormGroup permissions and masked editing

**Objective**: Check FormGroup permissions, view modes, and masked editing and fix actual gaps, coordinating with A.2 (Task 11.13) and B.2 (Task 11.11). The remaining audit and API migration are tracked in H.2 (Task 11.24).

Forced editors use view-aware values outside Edit mode; masked player rich-text and formula editors do not expose source values. Read-only control slots and formula editing honor field editability. Actor HP mask round-trip verification remains in B.2.

---

### Story B — HP, conditions, and token bars

**Timing**: Before PoC release.

**Scope**: Shared HP bars, masked HP behavior, and HP-driven conditions.

#### Task 11.8 — Token HUD store integration and shared HP bars

**Story reference**: B.1

**Objective**: Reuse the character sheet's HP bar presentation for token HP bars, including negative HP.

**Draft acceptance criteria**:
- Reuse the HP bar presentation and segment/value logic from the character sheet's [`CreatureHP.vue`](../../../src/documents/actors/creature/sheet/components/CreatureHP.vue) for token HP bars, extracting shared pieces where needed instead of maintaining separate implementations. This covers the token bars themselves, not only the compact HUD HP updater.
- Verify consistent current/max HP, temporary HP, and nonlethal-damage presentation between sheet and token bars, respecting token bar visibility settings and field masking.
- Address negative current HP in the shared HP bar presentation; verify values and bar rendering above, at, and below zero on both the character sheet and token.

Token HUD store refactoring and focused coverage are tracked in I.1.

#### Task 11.11 — Reassess skipped actor HP mask test

**Story reference**: B.2

**Objective**: Check masked actor HP behavior and fix any missing intended functionality. The skipped actor delta-mirror test in [`hp-masked-edit.spec.ts`](../../../tests/e2e/hp-masked-edit.spec.ts) cites an incomplete poc.6 mask implementation.

**Draft acceptance criteria**:
- Check the current actor mask read/write behavior and whether the skip rationale still applies.
- Verify the actor's true and player-visible HP values after a masked edit.
- Fix any gaps in intended behavior.

The skipped test follow-up is tracked in I.2.

#### Task 11.21 — HP-driven conditions

**Story reference**: B.3

**Objective**: Replace the status placeholders in [`_debug.mts`](../../../src/documents/actors/creature/_debug.mts) with HP-driven condition automation using the built-in condition system.

**Draft acceptance criteria**:
- Automatically apply and remove the appropriate dead, dying, disabled, staggered, and unconscious conditions as HP and nonlethal damage change, including their gameplay effects.
- Use the built-in condition system so GMs can toggle conditions on and off.
- Define and verify how automatic changes interact with GM toggles and conditions from other sources, and how death and resurrection are handled; do not assume an HP increase alone is resurrection.
- Verify threshold transitions and recovery, including simultaneous HP and nonlethal changes.
- Test the existing HP-adjustment lifecycle events across world-default and per-actor death thresholds, including damage, dying/death transitions, recovery payloads, and the distinction between damage-applier events and direct sheet HP edits.

---

### Story C — Secrets and effect disclosure

**Timing**: Before PoC release.

**Scope**: Effect disclosure, secret images, and reveal cleanup.

#### Task 11.9 — Hide undisclosed effects from field tooltips

**Story reference**: C.1

**Objective**: Review the TODO in [`HasActiveEffectsNotification.vue`](../../../src/vue/components/fields/formGroups/HasActiveEffectsNotification.vue) and prevent field indicators and tooltips from disclosing effects that should be hidden in the current view.

**Draft acceptance criteria**:
- Make field effect indicators and their tooltip entries respect the current view mode and effect disclosure rules, including additional field paths.
- Verify that hidden-only effects do not reveal an indicator or details in player-visible views, while authorized views retain the appropriate details.
- Add focused coverage for hidden-only and mixed visible/hidden effects.
- Coordinate with the existing dual-stack UI design in [poc.2 §2.5.3](phase-02-active-effect-on-item.md#253-dual-stack-in-sheet-ui-hasactiveeffectsnotification--overrides); verify its terminology and assumptions against the current implementation.

#### Task 11.10 — Secret image masking and refresh

**Story reference**: C.2

**Objective**: Complete the deferred root-level image masking work referenced by the TODO in [`refreshOwningDocument.mts`](../../../src/documents/activeEffects/baseActiveEffect/logic/refreshOwningDocument.mts).

**Draft acceptance criteria**:
- Resolve image-picker authoring, masked image storage, and Foundry file-field handling as described in the [poc.2 secret image follow-up](phase-02-active-effect-on-item.md#2124-secret-images-img--after-closeout).
- Refresh affected sheet and directory/sidebar consumers when secret image values change, without exposing masked values to unauthorized users.
- Verify masked and true image presentation and refresh behavior for appropriate users and views.

#### Task 11.28 — Remove stale Player Edit Secrets on reveal

**Story reference**: C.3

**Objective**: Delete stale Player Edit Secret AEs when Reveal All disables every Secret AE, rather than leaving disabled overrides for the GM to remove manually.

**Acceptance criteria**:
- Reveal All disables ordinary Secret AEs and deletes Player Edit Secret AEs from the item.
- After Reveal All, Player Edit Secret overrides no longer affect the player's view, which shows the item's true values.
- Disabling or revealing an individual Secret does not trigger this cleanup.

---

### Story D — Equipment and action availability

**Timing**: Before PoC release.

**Scope**: Equipment slot correctness and action policies.

#### Task 11.14 — Reassess the equipment-slot "none" option

**Story reference**: D.1

**Objective**: Resolve the redundant sentinel TODO in [`equipmentSlots.mts`](../../../src/constants/equipmentSlots.mts) for the current multi-select.

**Draft acceptance criteria**:
- Review how an empty selection and the "none" option interact with `equippedSlotIds` and equipped state.
- Remove or correct redundant behavior without assuming a single-select schema; verify selecting and clearing equipment slots.

#### Task 11.15 — Configurable action-availability enforcement

**Story reference**: D.2

**Objective**: Replace the fixed warn-and-block behavior identified in [`ActionDataModel.mts`](../../../src/documents/items/baseItem/actions/ActionDataModel.mts) with the action-economy policy also planned in [alpha.7](../alpha/phase-07-combat-tracker.md#87-action-economy-settings).

**Draft acceptance criteria**:
- Provide world-configurable warn-and-allow and enforce modes, with a GM bypass; do not add a silent-allow mode.
- Define and verify how allowed actions interact with an exhausted action budget, including the GM bypass.
- Verify the selected policy is applied consistently to action execution and that warnings and blocking behave as intended.
- Keep the alpha.7 plan aligned with the resulting implementation.

---

### Story E — Licensing and provenance

**Timing**: Before PoC release.

**Scope**: Project and Foundry types review, SRD/OGL licensing, and asset provenance.

**Working direction**:
- Use PolyForm Noncommercial 1.0.0 for project-owned code, with additional permission for paid hosting of official releases, including modifications needed for hosting compatibility, and for independently authored commercial modules to call APIs, wrap or extend classes, and monkey-patch or replace behavior at runtime, without distributing project-owned implementation code. The user accepted PolyForm's permissions for specified organizations regardless of funding. The project confirmed authority to relicense its code, including contributions and code imported from the earlier repository.
- Prefer OGL 1.0a for original game data that the project has the rights to contribute, as well as applicable SRD-derived content. Confirm the boundaries and requirements before applying it.
- Review art separately by asset and existing license, including Andy's custom assets; do not assume one license applies to all art.
- Exclude the SRD journal compendium item and its diagrams from the packaged system release pending provenance review. Keep the source in the repository; it will remain in automatically generated source archives and prior releases.

#### Task 11.25 — Resolve Phase 1 licensing and Foundry types provenance

**Story reference**: E.1

**Objective**: Close the deferred Phase 1 items 1.W and 1.X by resolving the project-license review and determining whether the vendored Foundry type declarations can remain.

**Why now**:
- The project code license is PolyForm Noncommercial 1.0.0 with additional permissions described in `NOTICE`. The build copies the license and notices into the packaged system; non-code material retains its applicable terms. Review earlier grants and third-party rights separately.
- An isolated production sourcemap identified bundled Vue packages `@vue/shared`, `@vue/reactivity`, `@vue/runtime-core`, and `@vue/runtime-dom` (all version 3.5.27 in the current lockfile). Their identical MIT license and copyright notice are included in `THIRD_PARTY_LICENSES.txt`; an isolated release ZIP check verified it is packaged alongside the other notices. Re-audit bundled dependencies and their license notices when dependencies or build configuration change.
- `types/foundry/package.json` identifies the package as Foundry types used by PF2e and declares Apache-2.0. The original local package metadata and `common/utils/bitmask.d.mts` have identical Git blob hashes to [PF2e commit `4f678afabc`](https://github.com/foundryvtt/pf2e/tree/4f678afabc/types/foundry); that commit's repository license is Apache-2.0. Other sampled files differ, so this does not establish the exact import revision or the origin of every declaration.
- Against [PF2e commit `f82093f9`](https://github.com/foundryvtt/pf2e/tree/f82093f9e8ab35dcb0e6592a38784d27138a5adf/types/foundry), 510 of 639 files in the initial local import match exactly, 122 differ, and 7 are absent upstream. The local repository has since modified 607 of the initially imported files; the exact upstream baseline and changes predating the local import remain unresolved.
- The declarations include additional attribution and MIT license markers, and may contain Foundry-derived material. `types/foundry/NOTICE` records the referenced PixiJS filters MIT license and robust-predicates Unlicense; other attributions still need source review. The MIT marker on `client/canvas/layers/walls.d.mts` appears in both the [original PF2e addition](https://github.com/foundryvtt/pf2e/commit/2691e71b27c726e9e198c5b0fe55003f0e54ac54) and [Foundry's version 12 API documentation](https://foundryvtt.com/api/v12/classes/client.WallsLayer.html#identifyInteriorArea), but neither identifies the method's copyright holder. The [historical PF2e README](https://github.com/foundryvtt/pf2e/blob/4f678afabc/README.md#licenses) also cites Foundry's limited package-development license; review it separately instead of assuming the PF2e package label resolves every right.
- Foundry's [wall-to-region issue](https://github.com/foundryvtt/foundryvtt/issues/10710) identifies the method as part of that feature but supplies no copyright notice. The later [independent Foundry VTT Types declaration](https://github.com/League-of-Foundry-Developers/foundry-vtt-types/commit/b9cc8502330b34e8af7066846d0734e3131faf8f) attributes the MIT marker to Foundry, without naming a copyright holder. Neither resolves the notice.
- Declaration comments also cite Paul Bourke's line-intersection work, Wikipedia's HSV conversion formulas, Clipper's CleanPolygon function, and Rob Spencer's spline article. These references are indexed in `types/foundry/NOTICE`; the declarations do not establish whether source implementation or prose was copied, or which terms would apply. The Clipper version is unspecified.
- [Foundry's package-development license](https://foundryvtt.com/article/license/) restricts when packages may include Foundry software code and requires them to be designed for use with licensed Foundry software. Whether and how those terms apply to the vendored declarations and generated stubs remains uncertain; the Apache package label alone is not a determination.
- The project owner chose to retain the declarations and proceed with the attribution gathered so far, without asserting that the remaining uncertainties are resolved or seeking a prior Foundry determination. Respond to any rights-holder clarification or request and update the notices as needed.
- The locally installed D35E system includes a GPL license file and an OGL file with a game-content designation and copyright notices. This is a limited comparison of its packaged notices, not evidence that its terms or attribution establish rights for this project.
- An isolated dist build's `main.mjs.map` contained no `types/foundry` sources. Production builds omit the vendored directory, including its license and notice; development builds retain the license and notice. The declarations and generated stubs remain in the public source repository and its source archives; this release-bundle finding does not resolve their source-distribution rights or rule out Foundry-derived material elsewhere.
- `types/foundry/LICENSE` now includes Apache-2.0 and `types/foundry/NOTICE` records the PF2e attribution and upstream copyright notice. The 607 files changed since the initial local import now carry prominent modification notices. Of the 32 unchanged since import, 26 match one of the two PF2e snapshots above. The other six `.mjs` files match TypeScript's transpilation of their accompanying `.mts` files from the initial local import, ignoring comments and formatting; they are marked as generated adaptations.
- Production assets include eight image files: two SVGs attributed to Andy Ronding, five SVGs from Game-icons.net, and `roll-cursor.png`. The project confirmed it has distribution rights to the unfinished cursor; it remains packaged but is no longer used under E.3.
- The `rolling-dices.svg` artwork closely matches [Rolling dice by Delapouite](https://game-icons.net/1x1/delapouite/rolling-dices.html), licensed CC BY 3.0. The local SVG differs in path encoding and styling; its attribution names the artist, links the original and license, and identifies the visible adaptations.
- The artwork path in `gladius.svg` matches [Gladius by Skoll](https://game-icons.net/1x1/skoll/gladius.html), licensed CC BY 3.0. Its attribution now names the artist, links the original and license, and identifies the styling adaptations.
- The artwork path in `shield-badge.svg` matches [Crenulated shield by Lorc](https://game-icons.net/1x1/lorc/crenulated-shield.html), licensed CC BY 3.0. Its attribution links the original and identifies the styling adaptations.
- The artwork paths in `crown.svg` and `lily.svg` match [Crown](https://game-icons.net/1x1/lorc/crown.html) and [Trefoil lily](https://game-icons.net/1x1/lorc/trefoil-lily.html) by Lorc, both licensed CC BY 3.0. Their attribution links the originals and notes the added SVG dimensions.
- `shield.svg` and `equip_silhouette.svg` are attributed to Andy Ronding. The project confirmed Andy permits distributing both as project contributions; the same understanding applies to Andy's other artwork. No explicit terms for modifications or independent third-party reuse were provided, so the attribution does not claim those permissions.
- An isolated dist build and ZIP check verified that all eight production images and the updated attribution file are packaged, while SRD journal diagrams are excluded. Release-pack references to `icons/svg/` point to Foundry assets rather than files included in the system package.
- The separate SRD/OGL licensing work in E.2 concerns shipped game content and does not resolve the project-license or type-definition provenance questions.

**Acceptance criteria**:
- Inventory source and release content, rights holders, and applicable licenses; verify authority from contributors before applying a new license to their work.
- Review the project-license decision and code boundaries recorded in `LICENSE`, `README.md`, `NOTICE`, `package.json`, and `package-lock.json`, including earlier grants and the additional permissions.
- Trace the `types/foundry` import as far as possible, including applicable upstream and third-party notices and Foundry terms; retain it with required license copies, attribution, preserved notices, and prominent notices in modified files, or replace declarations only if the review requires it.
- If replacement is required, limit the rewrite to the Foundry API surface used by this system and verify with `npm run typecheck`.
- Review asset provenance and per-asset permissions separately; preserve existing licenses and obtain permission or remove/replace assets whose redistribution rights cannot be established.
- Verify an isolated production package includes the applicable license texts, notices, and attribution.

The review and isolated package checks are complete to the extent described above. Actual release ZIP verification remains under [F.3](#f3--release-pack-data-cleanup); no project release was available to inspect at the time of this review.

#### E.2 — SRD/OGL licensing

- The documentation pack and its SRD diagrams are excluded from production/dist builds, but retained for development. An isolated production build and ZIP check verified their absence; the source remains in the repository and automatically generated source archives. Reintroduction into packaged releases requires separate text and image provenance and redistribution review.
- The production weapons pack currently contains 37 weapons and 5 ammunition items. All 42 have empty descriptions and no embedded effects, so there is no weapon-description prose to compare with the SRD. The entries contain names and structured statistics; their images reference Foundry's `icons/svg/item-bag.svg`.
- A comparison against the working reference's equipment table found all 37 weapon names, prices, weights, first medium damage dice, critical ranges and multipliers, proficiency categories, handedness categories, and listed damage-type sets agree, accounting for table footnotes and name order. This does not verify all action mechanics or establish provenance. Four of the five ammunition entries match the table's per-unit prices and weights; the Dart entry does not. Quarterstaff's second damage component and the distinction between alternative and combined damage types also need mechanics review under F.3.
- A recursive review of release-pack JSON found nine non-empty `description` fields: seven in Crown Knight and two in Lily Knight, all on embedded effects. They describe PoC test effects, masks, and formulas; no descriptions were found in the weapons or materials packs. Git history attributes all nine current description lines to PoC fixture changes (`63a88277`, `d3818cff`, `95fdd237`, `dc62c495`, and `3bfee75e`). Their project-specific content and history support treating them as project contributions, but do not independently prove authorship or establish provenance for other release text, including localization and names. Artwork remains a separate review.
- Example data boundaries: the Longsword entry combines rules statistics and an attack action with system-specific JSON fields and a Foundry icon reference; Broken Weapon contains system-managed effect configuration; Crown Knight includes a project-specific effect description and references a separate image asset. Pack membership alone does not establish ownership or make every field Open Game Content, and an asset path does not grant rights to the referenced image.
- The project confirmed authority to contribute its original game-data contributions and chose OGL 1.0a for the game-content portions of release packs, including project-authored descriptions and actions. Code, artwork, and technical metadata remain outside that choice; third-party material retains its applicable terms. The chosen original-content notice is "3.5 System Game Content, Copyright 2026, Rev. Jake Blackwell".
- Project-original character and item names, such as Crown Knight, Lily Knight, Crownguard, and Regent's Thorn, are excluded from the project's Open Game Content designation. This decision does not change the existing terms for generic SRD names.
- `NOTICE` designates rules descriptions, statistics, and embedded action/effect mechanics in current and future production packs as Open Game Content, subject to the stated rights and exclusions for original character and item names, code, images, and technical metadata. Verify third-party provenance and required notices whenever pack contents change.
- English localization contains 1,698 strings. A review of all 129 strings at least 70 characters long, plus 43 rule-related strings at least 55 characters long, found interface guidance and short rules summaries rather than an identifiable block of website prose; condition entries are labels only. This is a screening, not proof of provenance for every string or a comparison against an authoritative 3.5 SRD.
- Wizards' former [3.5 SRD download page](https://www.wizards.com/default.asp?x=d20/article/srd35) now redirects elsewhere. The [Wayback index](https://web.archive.org/cdx/search/cdx?url=wizards.com%2Fdefault.asp%3Fx%3Dd20%2Farticle%2Fsrd35&output=json&filter=statuscode%3A200&filter=mimetype%3Atext%2Fhtml&collapse=timestamp%3A4) records historical captures, but replay returned HTTP 503 during this review. Use the [third-party RTF collection](https://github.com/orey/DD-3e/tree/1686f078c29496815dac11a6c6482f889e024779/en/rtf-source) as the working reference for now: sampled files have Wizards of the Coast document metadata, but the collection has not been verified against an original publisher download and is not established as authoritative.
- The working reference's [legal document](https://github.com/orey/DD-3e/blob/1686f078c29496815dac11a6c6482f889e024779/en/rtf-source/00_Legal.rtf) designates certain material as Product Identity, describes the remainder as Open Game Content, and includes the OGL and an SRD copyright notice. For distributed Open Game Content, OGL 1.0a requires identifying the content, including the license and relevant copyright notices, and marking it for use under the license. The OGL does not restrict Open Game Content to noncommercial use; keep its boundaries distinct from the project code's PolyForm terms.
- The working reference's equipment document marks its content as OGL 1.0a material, and its legal document's Section 15 contains separate OGL and SRD copyright notices. `OGL-1.0a.txt` retains these notices and adds the project's approved original-content notice. An isolated dist build and ZIP check verified the packaged `LICENSE`, `NOTICE`, and `OGL-1.0a.txt` match their source files alongside the three production packs. Actual release verification is tracked in F.3.
- The reference's Product Identity list includes the original game's name and abbreviation. The [system manifest template](../../../system.json.template) uses the title "3.5 SRD System" following [Story P](#story-p--system-rebrand). Review compatibility references against the OGL's Product Identity and trademark provisions and any separate applicable permission; the SRD license alone should not be assumed to authorize branding. Descriptive trademark use and the OGL's contractual provisions are separate questions; an unofficial disclaimer alone does not resolve them.
- An earlier search found the original game's abbreviation in the character-sheet and theme labels; those labels have since been renamed. Player's Handbook and Dungeon Master's Guide labels for diagonal movement options in `src/lang/en` still require review; their presence alone does not determine whether their use is permitted. The same earlier search found no matching terms in the production-pack source JSON at the time of review.
- The RTF collection has not been copied into this repository. Before vendoring it, review the entire collection for source fidelity, Product Identity, embedded assets, and redistribution terms, and include the applicable license, notices, and Open Game Content identification. A sample of five files showed no RTF picture or embedded-object markers; this does not establish that the remaining files or their contents are clear to redistribute.
- Inventory retained game data and verify any text sourced from SRD websites against the actual licensed SRD material; do not assume every page or image on an SRD website is licensed SRD content.
- Identify Open Game Content and product identity, verify source-specific copyright notices, and include the OGL text and applicable notices with distributed Open Game Content. Do not copy the legacy D35E product declaration or copyright list wholesale without verifying applicability.
- Keep the Open Game Content designation and copyright notices current when production data changes; do not assume future additions share the provenance of the reviewed entries.

#### E.3 — Remove placeholder roll cursor

Rollable controls use the normal pointer instead of the unfinished custom cursor. The project has distribution rights to `roll-cursor.png`, so the asset remains packaged for future use.

---

### Story F — Production compendium packaging

**Timing**: Before PoC release.

**Scope**: Production pack builds, manifests, loading, and release data cleanup.

#### Task 11.31 — Verify compendium manifest and folder round-trip

**Story reference**: F.1

**Objective**: Close the remaining Phase 5 pack verification gaps without duplicating source-pack validation or existing compendium integration coverage.

**Acceptance criteria**:
- Validate the generated production `system.json` manifest against Foundry's `PackageCompendiumData` schema.
- Verify production builds exclude development-only packs, including the documentation pack.
- In Foundry, verify registered production packs load.

Development manifest and folder round-trip verification are tracked in L.1.

#### F.2 — Production pack builds

Ensure production builds include packs. Restricting non-production pack-build triggers is tracked in L.2.

#### F.3 — Release pack data cleanup

**Objective**: Before release, update shipped compendium data to match the system's current data models and action functionality.

**Acceptance criteria**:
- Review production pack entries and update outdated data and applicable actions to work with the system as it exists at release.
- Check the Dart ammunition entry's price and weight against the working SRD reference. Review Quarterstaff's second damage component and whether Dagger, Halberd, and Scythe correctly implement alternative rather than combined damage types.
- Add missing descriptions and other applicable data, including for weapons, ammunition, and material effects.
- Use the working SRD reference in E.2 to check SRD-derived content; coordinate licensing and attribution with E.2, and do not assume website additions or images are SRD content.
- Validate the updated pack data and verify representative entries and actions in the built system.
- After the rebrand and pack cleanup, inspect the actual release ZIP for applicable license texts, notices, artwork attribution, production packs, and exclusion of the SRD journal and diagrams. Check additional third-party notices as needed.

---

### Story G — Pipeline and repository protection

**Timing**: Before PoC release.

**Scope**: Release and PR gates, current release tracking/feedback forms, coverage, and branch protection. Foundry E2E CI moved to Alpha.

#### Task 11.38 — Add PR and release test gates

**Story reference**: G.1

**Objective**: Complete the repository-owned PR and release workflows from poc.8, using the existing test commands.

**Progress**: The [Story G plan](story-11g-pipeline-release.md) tracks the version and workflow implementation merged in PR #116, passing GitHub PR/release workflows, and required `Checks` configuration on `dev` and `main`. The owner accepts branching and releasing as complete without further verification. Foundry E2E automation moved to [Alpha Phase 12](../alpha/phase-12-enhancements.md#completion-checklist).

**Acceptance criteria**:
- Add the PR gate for pull requests to `dev` and `main`, running install, prebuild checks, `npm run test:ci`, and `npm run coverage` so configured thresholds are enforced.
- Update the tag-driven release workflow to validate the package version and require the test suite to pass before building and publishing release assets.
- Retain the current repository name while its trademark implications are investigated; do not rename it without separate approval.
- Reconcile or remove the legacy `version.yaml` updater workflow and script so version handling matches the chosen `package.json` source of truth.
- Update the pipeline reference documentation to match the workflows that actually ship.

#### Task 11.39 — Add phase sync and coverage thresholds

**Story reference**: G.2

**Objective**: Establish measurable coverage gates, track the immediate first POC publication, and provide predefined user bug/feedback forms.

**Progress**: Coverage floors are locally verified and owner-approved, and GitHub PR checks have passed with coverage enabled. The owner verified issue-form rendering. The owner withdrew automated phase synchronization because the roadmap is not trusted and Alpha will be replanned. Its unmerged implementation was removed before any GitHub writes. [Milestone 9](https://github.com/Chapel-Studios/DnD35e/milestone/9) and [#117](https://github.com/Chapel-Studios/DnD35e/issues/117) tracked the first-publication goal; the issue is closed after owner acceptance. Remaining POC milestone grouping is follow-up work. See the [Story G plan](story-11g-pipeline-release.md).

Coverage enforcement depends on Task 11.38's PR workflow; POC milestone setup can proceed independently.

**Acceptance criteria**:
- Track the current first-publication goal with a POC milestone, preserving existing milestones, labels, and issue assignments unless separately approved.
- Add and verify GitHub issue forms for bug reports and feedback/suggestions, collecting useful version/reproduction context without exposing secrets or changing team assignments.
- Defer automated phase/label synchronization, generated configuration, and future-wave tracking until planning is reliable; do not make roadmap consistency a build or release gate.
- Run the existing coverage command, record the baseline, and configure thresholds in `vitest.config.ts` just below that baseline.
- Verify that a below-threshold change fails the CI coverage check.

#### Task 11.40 — Finish E2E CI and repository protection setup

**Story reference**: G.3

**Disposition (owner decision: 2026-12-06):** required PR checks are configured and accepted, with review rules preserved. The Foundry E2E runner and its automation are **not implemented** and have moved to [Alpha Phase 12](../alpha/phase-12-enhancements.md#completion-checklist). They are not a PoC completion requirement; their hosting and any future release gates remain undecided.

---

### Story H — FormGroup API cleanup

**Timing**: After PoC release.

**Scope**: Updater contracts and remaining FormGroup audit.

#### Task 11.1 — FormGroup updater contract pass

**Story reference**: H.1

**Objective**: Make FormGroup updater callbacks consistently async and Promise-returning.

**Why now**:
- We currently have mixed sync/async updater patterns across FormGroup wrappers.
- `DocumentSheetStore` updater APIs already return `Promise<boolean>`.
- A uniform async contract will simplify wrapper composition, test expectations, and future masking/view-mode routing work.

**Draft acceptance criteria**:
- All FormGroup-like wrappers use updater functions that return Promises.
- Explicit `onUpdate` props accept Promise-returning handlers consistently.
- No wrapper silently drops async completion state.
- Unit tests cover at least one async update path per major FormGroup category.

#### Task 11.24 — FormGroup audit backlog

**Story reference**: H.2

**Objective**: Review and address the unchecked work in the [FormGroup audit TODO](../../reference/form-groups-audit-todo.md) during PoC 11, coordinating with Task 11.1.

**Draft acceptance criteria**:
- Reconcile the audit against current implementation and identify overlap with other PoC 11 tasks.
- Discuss unresolved behavioral and API design decisions before implementation; do not assume every proposed migration is still appropriate.
- Complete the agreed audit work and verify permissions, view modes, masked editing, and affected FormGroup behavior.
- Update the audit and related documentation to reflect the result.

---

### Story I — Token HUD and HP test follow-ups

**Timing**: After PoC release.

**Scope**: Token HUD store refactor and masked HP test.

#### I.1 — Token HUD store refactor

**Objective**: Move Token HUD state into Pinia stores following existing sheet-store conventions.

**Acceptance criteria**:
- Move reactive HUD state, derived display data, and action-palette data into Pinia stores following existing sheet-store conventions, reducing hardcoded view data and direct data preparation in [`TokenHudSrd35e.mts`](../../../src/documents/token/hud/TokenHudSrd35e.mts). Keep the Foundry application class focused on lifecycle integration and forwarding interactions.
- Preserve token-specific action economy, selection changes, ownership checks, field permissions, and masked/true-value behavior when moving data into stores.
- Add focused coverage for reactive HUD updates and sheet/token HP bar consistency.

The release-critical token HP bars remain in B.1 (Task 11.8).

#### I.2 — Actor HP mask regression test

**Objective**: Reassess the skipped actor delta-mirror test in [`hp-masked-edit.spec.ts`](../../../tests/e2e/hp-masked-edit.spec.ts).

**Acceptance criteria**:
- Update and re-enable the test as appropriate, or address the missing behavior needed for it to pass.
- Verify the actor's true and player-visible HP values after a masked edit.

The release-critical behavior check remains in B.2 (Task 11.11).

---

### Story J — Active Effects, Materials, and Secrets

**Timing**: After PoC release.

**Scope**: AE pipeline, duration inputs, Material suggestions, and whole-item Secrets.

#### J.1 — Whole-item Secrets

- we need to update secrets to be able to apply to the entire item, e.g. a curse or diseased item the character doesn't know they're carrying.

#### Task 11.2 — AE pipeline codebase TODOs (moved from poc.7)

**Story reference**: J.2

**Objective**: Resolve remaining TODO notes left in the AE apply pipeline during poc.7 work, none of which needed to block poc.7 itself.

- [ ] **Remove `ActiveEffect._shimChanges` compat shim** ([`applyStackedChanges.mts`](../../../src/documents/activeEffects/baseActiveEffect/logic/applyStackedChanges.mts)): The `_shimChanges(changes)` call is explicitly marked for removal in v16. **Blocked — not actionable yet**: the system currently targets Foundry v14; revisit once the project actually upgrades to v16. If v16 migration transforms old AE data, remove the shim call and its TODO comment. If the shim is still required for pre-migration data, keep it but update the comment with the specific migration that will obsolete it.
- [ ] **Integrate Hooks.onError pattern into LogHelper** ([`ItemSrd35e.mts`](../../../src/documents/items/baseItem/ItemSrd35e.mts)): The `applyActiveEffects()` method uses `LogHelper.error()` as a substitute for Foundry's `Hooks.onError()` pattern. Evaluate whether `LogHelper` should wrap `Hooks.onError()` for consistency with Foundry's error surfacing (e.g., error hooks that modules can listen to), or if the current direct logging is sufficient.

#### Task 11.18 — Review effect duration inputs

**Story reference**: J.3

**Objective**: Evaluate the `ValueUnitInput` reuse TODO in [`EffectDuration.vue`](../../../src/documents/activeEffects/baseActiveEffect/sheet/tabs/EffectDuration.vue).

**Draft acceptance criteria**:
- Reuse the shared component if appropriate, preserving centralized value/unit updates, field permissions, and display behavior; otherwise document why separate inputs remain.
- Verify duration value and unit editing.

#### Task 11.30 — Cache material types for AspectPicker

**Story reference**: J.4

**Objective**: Build a compendium-index-backed cache of named Material ActiveEffect entries and use it to support parent-material composition in the Material AspectPicker, following the base weapon name pattern in [`BaseWeaponNameCache`](../../../src/documents/items/physical/weapon/logic/BaseWeaponNameCache.mts), [`ItemTypeNameCache`](../../../src/documents/items/physical/logic/ItemTypeNameCache.mts), and [`useItemTypeNames`](../../../src/documents/items/physical/logic/useItemTypeNames.mts).

**Why now**:
- Phase 4's parent/no-parent Material AspectPicker E2E scenario was deferred because parent-material composition had no production surface.
- Materials are ActiveEffect documents in compendia, so this cache must index Material effects rather than rely on the Item-only base weapon cache.

**Acceptance criteria**:
- Read only the required index fields from ActiveEffect compendium packs and include named entries of the Material effect type.
- Cache names and only the metadata needed for parent filtering; do not load full documents just to build the suggestion set.
- Follow the base weapon name cache lifecycle: share an in-flight load, support invalidation and subscriber refresh, ignore superseded results, clean up subscriptions with the caller's scope, and surface index errors through the established error-reporting path. Adapt the index query for ActiveEffect packs rather than weakening the Item-only query used by base weapon names.
- Provide the complete cached material set when there is no parent and the parent-filtered set when composing with a parent material.
- Add focused coverage for cache filtering, reuse, invalidation, and stale loads, plus E2E coverage for AspectPicker suggestions with and without a parent.

---

### Story K — Item stack value

**Timing**: After PoC release.

**Scope**: Display total stack value.

#### Task 11.7 — Show total item value for stacked quantities

**Story reference**: K.1

**Objective**: In item sheet display modes (`play` and `true`), show the total value of the stack when quantity is greater than 1.

**Draft acceptance criteria**:
- When quantity > 1, display total value as the view-aware per-item price multiplied by the view-aware quantity.
- Preserve field visibility and masking rules; do not expose hidden or true prices through the total.
- Keep edit mode's price as the per-item price; calculating the total must not change stored data.
- Verify quantities of 1 and greater than 1, including masked price/quantity values.

---

### Story L — Development compendium and authoring

**Timing**: After PoC release.

**Scope**: Development manifest, pack-build triggers, and authoring workflow.

#### L.1 — Development manifest and folder round-trip

**Acceptance criteria**:
- Validate the generated development `system.json` manifest against Foundry's `PackageCompendiumData` schema.
- Verify development builds include development-only packs.
- In Foundry, verify the existing in-pack folder structure survives unpack, rebuild, and reload without orphaned documents.

Production manifest and pack loading remain in F.1 (Task 11.31).

#### L.2 — Non-production pack build triggers

Restrict non-production pack building to the specific command. Production builds must still build packs, as tracked in F.2.

#### Task 11.32 — Verify and document the CSV authoring workflow

**Story reference**: L.3

**Objective**: Complete the deferred Phase 5 manual check for the existing development CSV macro and document the workflow that is actually supported.

**Acceptance criteria**:
- Run the dev CSV-import macro using [`ItemCreation.SAMPLE.csv`](../../../ItemCreation.SAMPLE.csv); verify it creates documents with valid Foundry-generated IDs and the expected source fields.
- Unpack the created documents and verify the resulting JSON can be validated and rebuilt into the compendium.
- Add `AUTHORING.md` documenting CSV → dev macro → unpack → edit JSON → validate/build, including the `_Folder.json` convention. Do not document Phase 5 transformation scripts; D35E transformation tooling belongs to Release Phase 6.

---

### Story M — Tooling and document infrastructure

**Timing**: After PoC release.

**Scope**: ESLint, event-check registration, and document ID typing.

#### Task 11.23 — Review ESLint configuration

**Story reference**: M.1

**Objective**: Evaluate the semistandard integration TODO in [`eslint.config.js`](../../../eslint.config.js).

**Draft acceptance criteria**:
- Determine whether to keep the current integration or adopt the newer flat-config packages; document the rationale.
- If changing configuration, preserve intended rules and verify linting.

#### Task 11.19 — Review event checker registry

**Story reference**: M.2

**Objective**: Reassess the registry TODO in [`DocumentEventEmitter.mts`](../../../src/helpers/documentEvents/DocumentEventEmitter.mts), including whether its note still matches the Set-based implementation.

Duplicate registration currently attempts to delete a newly constructed object from the Set, rather than the stored entry. Built-in checks appear to be registered once per document constructor; investigate earlier if normal PoC use can register the same check more than once.

**Draft acceptance criteria**:
- Review event-check registration and duplicate handling, and fix any issues identified.
- Remove or update the stale TODO; add focused coverage for any behavior corrected.

#### Task 11.20 — Review document ID typing

**Story reference**: M.3

**Objective**: Investigate the explicit `id` declaration and Foundry type inference TODO in [`DocumentSrd35e.mts`](../../../src/documents/document/DocumentSrd35e.mts).

**Draft acceptance criteria**:
- Determine whether the declaration is necessary and whether it correctly reflects Foundry document IDs.
- Fix the typing or document the constraint, and verify type-checking.

---

### Story N — Sheet presentation and localization

**Timing**: After PoC release.

**Scope**: Language organization, display-name accessors, and formula wrapper review.

#### Task 11.3 — Lang file cleanup (organization & deduplication)

**Story reference**: N.1

**Objective**: `src/lang/en/*.json` has grown ad hoc across phases — audit for inconsistent key organization and duplicate/near-duplicate strings (e.g. the same label defined under more than one document type's file, or both a `FIELDS.*` entry and a bespoke top-level entry for the same concept).

**Draft acceptance criteria**:
- Inventory all `src/lang/en/*.json` files and flag duplicate string values/keys that should share one localization key.
- Establish (or confirm) a consistent key-ordering/section convention per file and apply it uniformly.
- Cross-check against `_old_lang/en.json` only for coverage gaps, not as a structural template.
- Resolve the hardcoded Material details-tab label in [`index.mts`](../../../src/documents/activeEffects/material/sheet/tabs/index.mts), using the existing localization conventions.
- No functional/rendering changes — this is a content-organization pass, verified by `npm run build` (lang bundling) still succeeding and no `game.i18n.localize` misses.

#### Task 11.4 — Review `_displayName`/`displayName` getters on `ItemSrd35e`

**Story reference**: N.2

**Objective**: `ItemSrd35e._displayName`/`.displayName` (`src/documents/items/baseItem/ItemSrd35e.mts`) duplicate the exact same `getDisplayName(fallbackName, this.system, this)` logic as the `name` getter directly above them. Confirm whether any caller actually needs a separate accessor from `name`, or if these are leftover from before `name` itself became formula-driven.

**Draft acceptance criteria**:
- Find all consumers of `.displayName`/`._displayName` across `src/` and Vue components.
- If no consumer needs a distinct value from `.name`, remove both getters and repoint callers to `.name`.
- If a real distinction is needed (e.g. a non-masked/true-value variant), document why and rename for clarity instead of leaving `_displayName`/`displayName` as unexplained duplicates.

#### Task 11.6 — Remove redundant per-component `localize` redeclarations

**Story reference**: N.3

**Objective**: `app.config.globalProperties.localize` is now registered once in `useVueAppBaseMixin` (`src/vue/apps/globalVueProperties.mts`), so any `<template>`-only usage of `localize('key')` resolves automatically with no import. ~30 existing components still have their own `const localize = (key: string) => game.i18n.localize(key);` which now just shadows the global one.

**Why now**: Discovered while extracting `HpUpdater.vue` — see `/memories/repo/vue-global-properties-localize.md` for the mechanism and its `<script setup>` limitation.

**Draft acceptance criteria**:
- Audit all `const localize = (key: string) => game.i18n.localize(key);` declarations across `src/`.
- Remove the declaration (and now-unused import, if any) from components where `localize` is only referenced inside `<template>`.
- Leave the local declaration in place for components that also call `localize` from `<script setup>` logic (computed, functions) — global properties aren't reachable there.
- No behavior change; verified by `npm run build` and `npx vue-tsc --noEmit`.

#### Task 11.17 — Review header name formula wrapper

**Story reference**: N.4

**Objective**: Evaluate the [`HeaderNameField.vue`](../../../src/documents/document/sheet/components/HeaderNameField.vue) formula wrapper and its display/hint behavior, also tracked in [poc.7](phase-07-roll-formulas.md).

**Draft acceptance criteria**:
- Decide whether shared `FormulaFormGroup` functionality can replace the wrapper without regressing display-mode hints or styling.
- Implement the chosen approach or document why the wrapper remains; verify edit and display modes.

---

### Story O — Testing and verification backfill

**Timing**: After PoC release.

**Scope**: Deferred component, integration, manual, and E2E verification.

#### Task 11.12 — Investigate field-permissions E2E flakiness

**Story reference**: O.1

**Objective**: Investigate the isolation and flakiness TODO in [`field-permissions.spec.ts`](../../../tests/e2e/field-permissions.spec.ts).

**Draft acceptance criteria**:
- Identify and address the cause of the test suite's interference or flakiness.
- Verify the affected tests alongside other E2E tests and restore parallel execution when safe.

#### Task 11.16 — FormGroup control-slot tests

**Story reference**: O.2

**Objective**: Resolve the pending editable-slot tests in [`NumberFormGroup.test.mts`](../../../tests/unit/components/NumberFormGroup.test.mts) and [`TextFormGroup.test.mts`](../../../tests/unit/components/TextFormGroup.test.mts).

**Draft acceptance criteria**:
- Verify both wrappers forward the resolved editable state to their controls slot for editable and non-editable fields.
- Replace the pending cases with passing tests, addressing any behavior gaps found.

#### Task 11.22 — Restore projectile action type coverage

**Story reference**: O.3

**Objective**: Resolve the stale projectile action type assertion TODO in [`formula-data-types.test.mts`](../../../tests/unit/familiar/formula-data-types.test.mts).

**Draft acceptance criteria**:
- Move or replace the assertion to cover the current projectile action's `isAmmoRequired` source type.
- Verify the relevant type test passes.

#### Task 11.26 — Verify Material AE UX in the dev world

**Story reference**: O.4

**Objective**: Complete the practical Material workflow verification deferred from POC Phase 2, focusing on interactive behaviors not directly covered by current automated tests.

**Acceptance criteria**:
- In the dev world, edit a Material AE and switch its subtype through the sheet UI.
- Verify generated changes and the parent item's derived values update after edits.
- Review stacking feedback in the sheet for understandable applied/ignored results.
- Record any concrete UX defects; keep fixes within existing behavior and route net-new UI requests separately.

#### Task 11.27 — Test compendium transfer of embedded Secret AEs

**Story reference**: O.5

**Objective**: Add direct regression coverage for the POC Phase 2 requirement that a compendium item with an embedded Secret AE transfers correctly.

**Acceptance criteria**:
- Export an item with an embedded Secret AE to a test compendium and import it into the world.
- Verify the imported Secret retains its type, mask change data, and player-visible masking behavior while the true item data remains unchanged.
- Verify the source compendium item and its embedded Secret remain unchanged.

#### Task 11.29 — Verify localization across current UI

**Story reference**: O.6

**Objective**: Complete the deferred Phase 3 manual verification of user-facing localization on currently implemented sheets.

**Acceptance criteria**:
- Build the system and inspect current item, weapon, effect, material, and Character actor sheets, including Bio/Notes and Settings.
- Verify section headers, tabs, buttons, dropdowns, tooltips, and schema-derived labels use localized text.
- Switch to another system language and verify translated values when an additional locale is available.
- Record and resolve concrete localization defects; route findings already assigned to a later phase there rather than duplicating them.

#### Task 11.33 — Cover Material AE application and stacking integration

**Story reference**: O.7

**Objective**: Add focused integration coverage for Material AE effects and stacking combinations not established by the current sync, details-tab, and generic stacking tests.

**Acceptance criteria**:
- Verify generated Material AE changes affect the parent item's derived values and regenerate after a subtype change.
- Verify two standard Material AEs resolve highest-wins for a shared field, while standard, Broken, and Masterwork bonus types apply independently.
- Verify Material AE change overrides carry the correct subtype and bonus-type metadata into stacking.
- Verify the integrated result's stacking history identifies applied and suppressed changes correctly.

#### Task 11.34 — Test compendium UUID helpers

**Story reference**: O.8

**Objective**: Add direct regression coverage for the implemented UUID helpers, which currently have no matching tests.

**Acceptance criteria**:
- Cover valid and invalid UUID handling for `isValidUuid` and `fromCompendiumUuid`.
- Cover successful and unsuccessful entries in `resolveUuids`, including preservation of the input UUID keys.
- Keep Foundry resolution mocked or stubbed at the narrow boundary; do not require live compendium data for unit coverage.

#### Task 11.35 — Test actor AC contributions

**Story reference**: O.9

**Objective**: Add focused regression coverage for the actor defense-change pipeline that provides the Phase 6 AC baseline.

**Acceptance criteria**:
- Cover normal and touch AC contributions from the current Creature defense-change pipeline, including base, size, and eligible DEX contributions.
- Verify that denying DEX to AC removes the DEX contribution from both normal and touch AC.
- Verify the resulting contributions affect the derived AC values and are represented in `effectOverrides`.
- Keep equipment-based AC, armor/shield interactions, and armor check penalty out of scope; those belong to Beta Phase 1.

#### Task 11.37 — Cover D20Roll serialization and save-roll contracts

**Story reference**: O.10

**Objective**: Add focused regression tests for D20Roll natural-result/serialization behavior and the save-roll dialog/chat-card pipeline.

**Acceptance criteria**:
- Test natural 1 and natural 20 detection, and verify `Roll.fromData()` reconstructs a serialized D20Roll.
- Cover save-dialog preview/default/cancel behavior and save-card modifier breakdown and DC-result rendering.
- Verify `rollSave` dialog, skip-dialog, and chat-message behavior, including the situational modifier in the resulting card.
- Keep attack confirmation coverage with Phase 10; its E2E flow already exercises natural-20 confirmation.

#### Task 11.41 — Cover token ruler movement-budget feedback in E2E

**Story reference**: O.11

**Objective**: Add real-Foundry E2E coverage for the ruler behavior delivered in poc.9.

**Acceptance criteria**:
- Verify token-drag ruler waypoints display the traveled distance and movement budget.
- Verify that the path/waypoint styling changes after the actor's movement budget is exceeded, including a 40ft drag on a 30ft-speed actor.

#### Task 11.42 — Cover movement-action HUD capability gates in E2E

**Story reference**: O.12

**Objective**: Verify the Token HUD only offers movement actions valid for the actor's current speed and condition.

**Acceptance criteria**:
- Verify speed-based actions, including climb, appear only when the actor has the matching speed.
- Verify crawl is unavailable while standing and available while Prone.
- Verify jump, blink, and displace remain unavailable until their movement rules are implemented.
- Keep combat-only action availability and movement action economy coverage in the existing poc.10 E2E tests.

---

### Story P — System rebrand

**Timing**: Before PoC release; complete.

**Scope**: Rebrand the system as 3.5 SRD System, using the `srd35e` system ID and corresponding code, configuration, and documentation names.

**Result**: Implemented and merged in [PR #112](https://github.com/Chapel-Studios/DnD35e/pull/112). Validation included typecheck, production build, pack validation, a development build, and the full unit suite (1,631 passed, 12 todo). Following conflict resolution, typecheck and 18 targeted tests passed.

The repository-name decision remains separate, remaining branding and trademark references are noted in E.2, and release ZIP content review is tracked in F.3.

---

### Story Q — Repository and code maintenance

**Timing**: After PoC release.

**Scope**: Obsolete branch cleanup and code maintainability review.

#### Q.1 — Clean up local and origin branches

**Objective**: Review old local and origin branches and remove those no longer needed.

**Draft acceptance criteria**:
- Inventory branches and identify merged, unmerged, active, protected, and shared branches, including any associated open PRs.
- Present deletion candidates for approval before deleting; preserve active, protected, and unmerged work unless explicitly approved.
- Delete only approved local and origin branches, then verify the remaining branch list.

#### Q.2 — Review code maintainability

**Objective**: Review the codebase for code smells, unnecessary duplication, and tangled control flow.

**Draft acceptance criteria**:
- Identify concrete areas where duplication, coupling, or control flow makes behavior difficult to understand or maintain.
- Present prioritized findings and proposed dispositions for approval before making changes.
- Address approved findings in scoped changes with appropriate regression verification; avoid refactoring solely for abstraction or style.

---

## Notes for Future Additions

When adding tasks to this phase:
- Prefer concrete, verifiable cleanup items (not broad themes).
- Add a short rationale and expected verification for each task.
- Keep tasks scoped to cleanup/hardening, not net-new feature delivery.
