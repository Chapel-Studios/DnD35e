# POC Phase 11: POC Cleanup

**Status**: 📖 Rough Sketch

> **Milestone**: POC  
> **Dependencies**: poc.1, poc.2, poc.3, poc.4, poc.5, poc.6, poc.7, poc.8, poc.9, poc.10  
> **Goal**: Capture and execute end-of-POC cleanup tasks in one place so we can harden patterns before moving into Alpha.

---

## Table of Contents

1. [Overview & Scope](#overview--scope)
2. [Initial Task Seed](#initial-task-seed)
3. [Checklist](#checklist)
4. [Notes for Future Additions](#notes-for-future-additions)

---

## Overview & Scope

This phase is intentionally a catch-all cleanup bucket at the tail end of POC.

Use it to collect debt discovered while implementing earlier POC phases, especially where behavior is already working but patterns are inconsistent, hard to reason about, or risky to carry into Alpha.

Current shape is intentionally light-weight (rough sketch). We will keep appending tasks as cleanup candidates are discovered.

---

## Initial Task Seed

### Task 11.1 — FormGroup updater contract pass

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

---

### Task 11.2 — AE pipeline codebase TODOs (moved from poc.7)

**Objective**: Resolve remaining TODO notes left in the AE apply pipeline during poc.7 work, none of which needed to block poc.7 itself.

- [ ] **Remove `ActiveEffect._shimChanges` compat shim** ([`applyStackedChanges.mts`](../../../src/documents/activeEffects/baseActiveEffect/logic/applyStackedChanges.mts)): The `_shimChanges(changes)` call is explicitly marked for removal in v16. **Blocked — not actionable yet**: the system currently targets Foundry v14; revisit once the project actually upgrades to v16. If v16 migration transforms old AE data, remove the shim call and its TODO comment. If the shim is still required for pre-migration data, keep it but update the comment with the specific migration that will obsolete it.
- [ ] **Integrate Hooks.onError pattern into LogHelper** ([`ItemDnd35e.mts`](../../../src/documents/items/baseItem/ItemDnd35e.mts)): The `applyActiveEffects()` method uses `LogHelper.error()` as a substitute for Foundry's `Hooks.onError()` pattern. Evaluate whether `LogHelper` should wrap `Hooks.onError()` for consistency with Foundry's error surfacing (e.g., error hooks that modules can listen to), or if the current direct logging is sufficient.

### Task 11.3 — Lang file cleanup (organization & deduplication)

**Objective**: `src/lang/en/*.json` has grown ad hoc across phases — audit for inconsistent key organization and duplicate/near-duplicate strings (e.g. the same label defined under more than one document type's file, or both a `FIELDS.*` entry and a bespoke top-level entry for the same concept).

**Draft acceptance criteria**:
- Inventory all `src/lang/en/*.json` files and flag duplicate string values/keys that should share one localization key.
- Establish (or confirm) a consistent key-ordering/section convention per file and apply it uniformly.
- Cross-check against `_old_lang/en.json` only for coverage gaps, not as a structural template.
- Resolve the hardcoded Material details-tab label in [`index.mts`](../../../src/documents/activeEffects/material/sheet/tabs/index.mts), using the existing localization conventions.
- No functional/rendering changes — this is a content-organization pass, verified by `npm run build` (lang bundling) still succeeding and no `game.i18n.localize` misses.

---

### Task 11.4 — Review `_displayName`/`displayName` getters on `ItemDnd35e`

**Objective**: `ItemDnd35e._displayName`/`.displayName` (`src/documents/items/baseItem/ItemDnd35e.mts`) duplicate the exact same `getDisplayName(fallbackName, this.system, this)` logic as the `name` getter directly above them. Confirm whether any caller actually needs a separate accessor from `name`, or if these are leftover from before `name` itself became formula-driven.

**Draft acceptance criteria**:
- Find all consumers of `.displayName`/`._displayName` across `src/` and Vue components.
- If no consumer needs a distinct value from `.name`, remove both getters and repoint callers to `.name`.
- If a real distinction is needed (e.g. a non-masked/true-value variant), document why and rename for clarity instead of leaving `_displayName`/`displayName` as unexplained duplicates.

---

### Task 11.5 — Advanced Change Editor; slim down `EffectChangesList` inline columns

**Objective**: `EffectChangesList.vue` (`src/documents/activeEffects/baseActiveEffect/sheet/components/EffectChangesList.vue`) currently renders every change row as a wide inline grid — `default` variant shows Field/Key, Type, Value, Bonus Type, Condition, and Priority all at once, leaving each column (especially Field/Key and Value, which host formula editors) too cramped to be usable. Add a per-row "Advanced" editor (dialog or popover) that holds the less-frequently-touched columns, and slim the inline row down to just the columns that need to stay visible at a glance.

**Why now**: Field/Key and Value are formula-driven ([`AspectPicker.vue`](../../../src/vue/components/fields/formGroups/AspectPicker.vue) / [`FormulaFormGroup.vue`](../../../src/helpers/formulae/FormulaFormGroup.vue)) and need real width to be legible; Type, Bonus Type, Condition, and Priority are lower-frequency edits that don't need permanent screen real estate on every row.

**Draft acceptance criteria**:
- Add an "Advanced" trigger per row (icon button, likely alongside the existing delete/`FieldControls` cluster) that opens a dialog or popover scoped to that single change.
- Advanced editor exposes the columns removed from the inline row (see open decision below) using the same existing sub-components/updater calls (`updateChangeField`, `FormulaFormGroup` for Condition) — no new data plumbing, just relocated UI.
- Inline row keeps at minimum Field/Key and Value; both get a larger effective share of `gridColumns` once other columns are removed.
- Row-level validation (`row-context` / `rowFieldErrors`) must remain visible/reachable even for fields moved into the advanced editor — e.g. surface an error indicator on the Advanced trigger itself when a hidden field (Condition, etc.) has an error, so problems aren't silently hidden behind the dialog.
- `mask` variant is reviewed but likely untouched — it's already a slim 3-4 column layout (Key, arrow, Value, Priority); confirm whether Priority should also move to advanced for consistency or stay inline since the row is already short.
- Update `gridColumns` computed and the `changes-table-header` row to match whatever the final inline column set is.
- Existing unit tests in [`EffectChangesList.test.mts`](../../../tests/unit/components/EffectChangesList.test.mts) updated for the new DOM shape; add coverage for opening the advanced editor and confirming an edit made there round-trips through `updateChangeField`.

**Open decisions** *(explore-at-phase-start)*:
- Exact column split: candidates to move to Advanced are Type, Bonus Type, Condition, and Priority. Type may need to stay inline since it affects how Value's `expectedType` is interpreted at a glance — decide after prototyping.
- Dialog vs. popover/inline-expand UX for the Advanced editor — pick whichever reads better once a mock is in hand; default assumption if unresolved: a small `Dialog`-based editor (consistent with other per-row "advanced" affordances like `AspectPicker`'s conditional editor) rather than an inline expand-in-place row.

---

### Task 11.6 — Remove redundant per-component `localize` redeclarations

**Objective**: `app.config.globalProperties.localize` is now registered once in `useVueAppBaseMixin` (`src/vue/apps/globalVueProperties.mts`), so any `<template>`-only usage of `localize('key')` resolves automatically with no import. ~30 existing components still have their own `const localize = (key: string) => game.i18n.localize(key);` which now just shadows the global one.

**Why now**: Discovered while extracting `HpUpdater.vue` — see `/memories/repo/vue-global-properties-localize.md` for the mechanism and its `<script setup>` limitation.

**Draft acceptance criteria**:
- Audit all `const localize = (key: string) => game.i18n.localize(key);` declarations across `src/`.
- Remove the declaration (and now-unused import, if any) from components where `localize` is only referenced inside `<template>`.
- Leave the local declaration in place for components that also call `localize` from `<script setup>` logic (computed, functions) — global properties aren't reachable there.
- No behavior change; verified by `npm run build` and `npx vue-tsc --noEmit`.

---

### Task 11.7 — Show total item value for stacked quantities

**Objective**: In item sheet display modes (`play` and `true`), show the total value of the stack when quantity is greater than 1.

**Draft acceptance criteria**:
- When quantity > 1, display total value as the view-aware per-item price multiplied by the view-aware quantity.
- Preserve field visibility and masking rules; do not expose hidden or true prices through the total.
- Keep edit mode's price as the per-item price; calculating the total must not change stored data.
- Verify quantities of 1 and greater than 1, including masked price/quantity values.

---

### Task 11.8 — Token HUD store integration and shared HP bars

**Objective**: Bring the Token HUD into line with the Pinia store patterns used elsewhere, and reuse the character sheet's HP bar presentation for token HP bars.

**Draft acceptance criteria**:
- Move reactive HUD state, derived display data, and action-palette data into Pinia stores following existing sheet-store conventions, reducing hardcoded view data and direct data preparation in [`TokenHudDnd35e.mts`](../../../src/documents/token/hud/TokenHudDnd35e.mts). Keep the Foundry application class focused on lifecycle integration and forwarding interactions.
- Preserve token-specific action economy, selection changes, ownership checks, field permissions, and masked/true-value behavior when moving data into stores.
- Reuse the HP bar presentation and segment/value logic from the character sheet's [`CreatureHP.vue`](../../../src/documents/actors/creature/sheet/components/CreatureHP.vue) for token HP bars, extracting shared pieces where needed instead of maintaining separate implementations. This covers the token bars themselves, not only the compact HUD HP updater.
- Verify consistent current/max HP, temporary HP, and nonlethal-damage presentation between sheet and token bars, respecting token bar visibility settings and field masking.
- Address negative current HP in the shared HP bar presentation; verify values and bar rendering above, at, and below zero on both the character sheet and token.
- Add focused coverage for reactive HUD updates and sheet/token HP bar consistency.

---

### Task 11.9 — Hide undisclosed effects from field tooltips

**Objective**: Review the TODO in [`HasActiveEffectsNotification.vue`](../../../src/vue/components/fields/formGroups/HasActiveEffectsNotification.vue) and prevent field indicators and tooltips from disclosing effects that should be hidden in the current view.

**Draft acceptance criteria**:
- Make field effect indicators and their tooltip entries respect the current view mode and effect disclosure rules, including additional field paths.
- Verify that hidden-only effects do not reveal an indicator or details in player-visible views, while authorized views retain the appropriate details.
- Add focused coverage for hidden-only and mixed visible/hidden effects.
- Coordinate with the existing dual-stack UI design in [poc.2 §2.5.3](phase-02-active-effect-on-item.md#253-dual-stack-in-sheet-ui-hasactiveeffectsnotification--overrides); verify its terminology and assumptions against the current implementation.

---

### Task 11.10 — Secret image masking and refresh

**Objective**: Complete the deferred root-level image masking work referenced by the TODO in [`refreshOwningDocument.mts`](../../../src/documents/activeEffects/baseActiveEffect/logic/refreshOwningDocument.mts).

**Draft acceptance criteria**:
- Resolve image-picker authoring, masked image storage, and Foundry file-field handling as described in the [poc.2 secret image follow-up](phase-02-active-effect-on-item.md#2124-secret-images-img--after-closeout).
- Refresh affected sheet and directory/sidebar consumers when secret image values change, without exposing masked values to unauthorized users.
- Verify masked and true image presentation and refresh behavior for appropriate users and views.

---

### Task 11.11 — Reassess skipped actor HP mask test

**Objective**: Investigate the skipped actor delta-mirror test in [`hp-masked-edit.spec.ts`](../../../tests/e2e/hp-masked-edit.spec.ts), whose TODO cites an incomplete poc.6 mask implementation.

**Draft acceptance criteria**:
- Check the current actor mask read/write behavior and whether the skip rationale still applies.
- Update and re-enable the test as appropriate, or address the missing behavior needed for it to pass.
- Verify the actor's true and player-visible HP values after a masked edit.

---

### Task 11.12 — Investigate field-permissions E2E flakiness

**Objective**: Investigate the isolation and flakiness TODO in [`field-permissions.spec.ts`](../../../tests/e2e/field-permissions.spec.ts).

**Draft acceptance criteria**:
- Identify and address the cause of the test suite's interference or flakiness.
- Verify the affected tests alongside other E2E tests and restore parallel execution when safe.

---

### Task 11.13 — Review multi-option toggle permissions

**Objective**: Assess the visibility and editability TODO in [`MultiOptionToggle.vue`](../../../src/vue/components/fields/MultiOptionToggle.vue) against its current consumers.

**Draft acceptance criteria**:
- Identify consumers that act on permission-controlled document fields and verify their visibility and editability behavior, including read-only sheets.
- Address any gaps at the appropriate component or consumer boundary without imposing document-specific behavior on unrelated generic toggles.
- Add focused coverage for any permission behavior changed.

---

### Task 11.14 — Reassess the equipment-slot "none" option

**Objective**: Resolve the redundant sentinel TODO in [`equipmentSlots.mts`](../../../src/constants/equipmentSlots.mts) for the current multi-select.

**Draft acceptance criteria**:
- Review how an empty selection and the "none" option interact with `equippedSlotIds` and equipped state.
- Remove or correct redundant behavior without assuming a single-select schema; verify selecting and clearing equipment slots.

---

### Task 11.15 — Configurable action-availability enforcement

**Objective**: Replace the fixed warn-and-block behavior identified in [`ActionDataModel.mts`](../../../src/documents/items/baseItem/actions/ActionDataModel.mts) with the action-economy policy also planned in [alpha.7](../alpha/phase-07-combat-tracker.md#87-action-economy-settings).

**Draft acceptance criteria**:
- Provide world-configurable warn-and-allow and enforce modes, with a GM bypass; do not add a silent-allow mode.
- Define and verify how allowed actions interact with an exhausted action budget, including the GM bypass.
- Verify the selected policy is applied consistently to action execution and that warnings and blocking behave as intended.
- Keep the alpha.7 plan aligned with the resulting implementation.

---

### Task 11.16 — FormGroup control-slot tests

**Objective**: Resolve the pending editable-slot tests in [`NumberFormGroup.test.mts`](../../../tests/unit/components/NumberFormGroup.test.mts) and [`TextFormGroup.test.mts`](../../../tests/unit/components/TextFormGroup.test.mts).

**Draft acceptance criteria**:
- Verify both wrappers forward the resolved editable state to their controls slot for editable and non-editable fields.
- Replace the pending cases with passing tests, addressing any behavior gaps found.

---

### Task 11.17 — Review header name formula wrapper

**Objective**: Evaluate the [`HeaderNameField.vue`](../../../src/documents/document/sheet/components/HeaderNameField.vue) formula wrapper and its display/hint behavior, also tracked in [poc.7](phase-07-roll-formulas.md).

**Draft acceptance criteria**:
- Decide whether shared `FormulaFormGroup` functionality can replace the wrapper without regressing display-mode hints or styling.
- Implement the chosen approach or document why the wrapper remains; verify edit and display modes.

---

### Task 11.18 — Review effect duration inputs

**Objective**: Evaluate the `ValueUnitInput` reuse TODO in [`EffectDuration.vue`](../../../src/documents/activeEffects/baseActiveEffect/sheet/tabs/EffectDuration.vue).

**Draft acceptance criteria**:
- Reuse the shared component if appropriate, preserving centralized value/unit updates, field permissions, and display behavior; otherwise document why separate inputs remain.
- Verify duration value and unit editing.

---

### Task 11.19 — Review event checker registry

**Objective**: Reassess the registry TODO in [`DocumentEventEmitter.mts`](../../../src/helpers/documentEvents/DocumentEventEmitter.mts), including whether its note still matches the Set-based implementation.

**Draft acceptance criteria**:
- Review event-check registration and duplicate handling, and fix any issues identified.
- Remove or update the stale TODO; add focused coverage for any behavior corrected.

---

### Task 11.20 — Review document ID typing

**Objective**: Investigate the explicit `id` declaration and Foundry type inference TODO in [`DocumentDnd35e.mts`](../../../src/documents/document/DocumentDnd35e.mts).

**Draft acceptance criteria**:
- Determine whether the declaration is necessary and whether it correctly reflects Foundry document IDs.
- Fix the typing or document the constraint, and verify type-checking.

---

### Task 11.21 — HP-driven conditions

**Objective**: Replace the status placeholders in [`_debug.mts`](../../../src/documents/actors/creature/_debug.mts) with HP-driven condition automation using the built-in condition system.

**Draft acceptance criteria**:
- Automatically apply and remove the appropriate dead, dying, disabled, staggered, and unconscious conditions as HP and nonlethal damage change, including their gameplay effects.
- Use the built-in condition system so GMs can toggle conditions on and off.
- Define and verify how automatic changes interact with GM toggles and conditions from other sources, and how death and resurrection are handled; do not assume an HP increase alone is resurrection.
- Verify threshold transitions and recovery, including simultaneous HP and nonlethal changes.
- Test the existing HP-adjustment lifecycle events across world-default and per-actor death thresholds, including damage, dying/death transitions, recovery payloads, and the distinction between damage-applier events and direct sheet HP edits.

---

### Task 11.22 — Restore projectile action type coverage

**Objective**: Resolve the stale projectile action type assertion TODO in [`formula-data-types.test.mts`](../../../tests/unit/familiar/formula-data-types.test.mts).

**Draft acceptance criteria**:
- Move or replace the assertion to cover the current projectile action's `isAmmoRequired` source type.
- Verify the relevant type test passes.

---

### Task 11.23 — Review ESLint configuration

**Objective**: Evaluate the semistandard integration TODO in [`eslint.config.js`](../../../eslint.config.js).

**Draft acceptance criteria**:
- Determine whether to keep the current integration or adopt the newer flat-config packages; document the rationale.
- If changing configuration, preserve intended rules and verify linting.

---

### Task 11.24 — FormGroup audit backlog

**Objective**: Review and address the unchecked work in the [FormGroup audit TODO](../../reference/form-groups-audit-todo.md) during PoC 11, coordinating with Task 11.1.

**Draft acceptance criteria**:
- Reconcile the audit against current implementation and identify overlap with other PoC 11 tasks.
- Discuss unresolved behavioral and API design decisions before implementation; do not assume every proposed migration is still appropriate.
- Complete the agreed audit work and verify permissions, view modes, masked editing, and affected FormGroup behavior.
- Update the audit and related documentation to reflect the result.

---

### Task 11.25 — Resolve Phase 1 licensing and Foundry types provenance

**Objective**: Close the deferred Phase 1 items 1.W and 1.X by resolving the project-license review and determining whether the vendored Foundry type declarations can remain.

**Why now**:
- The repository metadata is inconsistent: `package.json` declares ISC, while `LICENSE`, `README.md`, and `NOTICE` describe CC BY-NC-ND 4.0.
- `types/foundry/package.json` identifies the package as Foundry types used by PF2e and declares Apache-2.0; confirm the source and applicable notices before deciding whether to retain or replace it.
- The separate SRD/OGL license note below concerns shipped game content and does not resolve the project-license or type-definition provenance questions.

**Acceptance criteria**:
- Record the project-license decision with appropriate review; align `LICENSE`, `README.md`, `NOTICE`, and `package.json` with that decision.
- Verify the provenance and license terms for `types/foundry`; retain it with any required notices or replace declarations only if the review requires it.
- If replacement is required, limit the rewrite to the Foundry API surface used by this system and verify with `npm run typecheck`.

---

### Task 11.26 — Verify Material AE UX in the dev world

**Objective**: Complete the practical Material workflow verification deferred from POC Phase 2, focusing on interactive behaviors not directly covered by current automated tests.

**Acceptance criteria**:
- In the dev world, edit a Material AE and switch its subtype through the sheet UI.
- Verify generated changes and the parent item's derived values update after edits.
- Review stacking feedback in the sheet for understandable applied/ignored results.
- Record any concrete UX defects; keep fixes within existing behavior and route net-new UI requests separately.

---

### Task 11.27 — Test compendium transfer of embedded Secret AEs

**Objective**: Add direct regression coverage for the POC Phase 2 requirement that a compendium item with an embedded Secret AE transfers correctly.

**Acceptance criteria**:
- Export an item with an embedded Secret AE to a test compendium and import it into the world.
- Verify the imported Secret retains its type, mask change data, and player-visible masking behavior while the true item data remains unchanged.
- Verify the source compendium item and its embedded Secret remain unchanged.

---

### Task 11.28 — Remove stale Player Edit Secrets on reveal

**Objective**: Delete stale Player Edit Secret AEs when Reveal All disables every Secret AE, rather than leaving disabled overrides for the GM to remove manually.

**Acceptance criteria**:
- Reveal All disables ordinary Secret AEs and deletes Player Edit Secret AEs from the item.
- After Reveal All, Player Edit Secret overrides no longer affect the player's view, which shows the item's true values.
- Disabling or revealing an individual Secret does not trigger this cleanup.

---

### Task 11.29 — Verify localization across current UI

**Objective**: Complete the deferred Phase 3 manual verification of user-facing localization on currently implemented sheets.

**Acceptance criteria**:
- Build the system and inspect current item, weapon, effect, material, and Character actor sheets, including Bio/Notes and Settings.
- Verify section headers, tabs, buttons, dropdowns, tooltips, and schema-derived labels use localized text.
- Switch to another system language and verify translated values when an additional locale is available.
- Record and resolve concrete localization defects; route findings already assigned to a later phase there rather than duplicating them.

---

### Task 11.30 — Cache material types for AspectPicker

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

### Task 11.31 — Verify compendium manifest and folder round-trip

**Objective**: Close the remaining Phase 5 pack verification gaps without duplicating source-pack validation or existing compendium integration coverage.

**Acceptance criteria**:
- Validate generated production and development `system.json` manifests against Foundry's `PackageCompendiumData` schema.
- Verify production builds exclude development-only packs while development builds include them; confirm the production documentation pack remains registered.
- In Foundry, verify registered packs load and the existing in-pack folder structure survives unpack, rebuild, and reload without orphaned documents.

### Task 11.32 — Verify and document the CSV authoring workflow

**Objective**: Complete the deferred Phase 5 manual check for the existing development CSV macro and document the workflow that is actually supported.

**Acceptance criteria**:
- Run the dev CSV-import macro using [`ItemCreation.SAMPLE.csv`](../../../ItemCreation.SAMPLE.csv); verify it creates documents with valid Foundry-generated IDs and the expected source fields.
- Unpack the created documents and verify the resulting JSON can be validated and rebuilt into the compendium.
- Add `AUTHORING.md` documenting CSV → dev macro → unpack → edit JSON → validate/build, including the `_Folder.json` convention. Do not document Phase 5 transformation scripts; D35E transformation tooling belongs to Release Phase 6.

### Task 11.33 — Cover Material AE application and stacking integration

**Objective**: Add focused integration coverage for Material AE effects and stacking combinations not established by the current sync, details-tab, and generic stacking tests.

**Acceptance criteria**:
- Verify generated Material AE changes affect the parent item's derived values and regenerate after a subtype change.
- Verify two standard Material AEs resolve highest-wins for a shared field, while standard, Broken, and Masterwork bonus types apply independently.
- Verify Material AE change overrides carry the correct subtype and bonus-type metadata into stacking.
- Verify the integrated result's stacking history identifies applied and suppressed changes correctly.

### Task 11.34 — Test compendium UUID helpers

**Objective**: Add direct regression coverage for the implemented UUID helpers, which currently have no matching tests.

**Acceptance criteria**:
- Cover valid and invalid UUID handling for `isValidUuid` and `fromCompendiumUuid`.
- Cover successful and unsuccessful entries in `resolveUuids`, including preservation of the input UUID keys.
- Keep Foundry resolution mocked or stubbed at the narrow boundary; do not require live compendium data for unit coverage.

---

### Task 11.35 — Test actor AC contributions

**Objective**: Add focused regression coverage for the actor defense-change pipeline that provides the Phase 6 AC baseline.

**Acceptance criteria**:
- Cover normal and touch AC contributions from the current Creature defense-change pipeline, including base, size, and eligible DEX contributions.
- Verify that denying DEX to AC removes the DEX contribution from both normal and touch AC.
- Verify the resulting contributions affect the derived AC values and are represented in `effectOverrides`.
- Keep equipment-based AC, armor/shield interactions, and armor check penalty out of scope; those belong to Beta Phase 1.

---

### Task 11.37 — Cover D20Roll serialization and save-roll contracts

**Objective**: Add focused regression tests for D20Roll natural-result/serialization behavior and the save-roll dialog/chat-card pipeline.

**Acceptance criteria**:
- Test natural 1 and natural 20 detection, and verify `Roll.fromData()` reconstructs a serialized D20Roll.
- Cover save-dialog preview/default/cancel behavior and save-card modifier breakdown and DC-result rendering.
- Verify `rollSave` dialog, skip-dialog, and chat-message behavior, including the situational modifier in the resulting card.
- Keep attack confirmation coverage with Phase 10; its E2E flow already exercises natural-20 confirmation.

---

### Task 11.38 — Add PR and release test gates

**Objective**: Complete the repository-owned PR and release workflows from poc.8, using the existing test commands.

**Acceptance criteria**:
- Add the PR gate for pull requests to `dev` and `main`, running install, prebuild checks, `npm run test:ci`, and `npm run coverage` so configured thresholds are enforced.
- Update the tag-driven release workflow to validate the package version and require the test suite to pass before building and publishing release assets.
- Reconcile or remove the legacy `version.yaml` updater workflow and script so version handling matches the chosen `package.json` source of truth.
- Update the pipeline reference documentation to match the workflows that actually ship.

---

### Task 11.39 — Add phase sync and coverage thresholds

**Objective**: Complete `phases.json`-driven GitHub milestone/label synchronization and establish measurable coverage gates.

Coverage enforcement depends on Task 11.38's PR workflow; phase synchronization can proceed independently.

**Acceptance criteria**:
- Add and verify scripts/workflows that sync milestones and generated phase labels from `phases.json`.
- Add the generated-label configuration and ensure the sync remains idempotent.
- Run the existing coverage command, record the baseline, and configure thresholds in `vitest.config.ts` just below that baseline.
- Verify that a below-threshold change fails the CI coverage check.

---

### Task 11.40 — Finish E2E CI and repository protection setup

**Objective**: Complete the self-hosted Foundry E2E workflows and configure branch protections to enforce the intended checks.

The workflow and branch-check portions depend on Task 11.38; runner provisioning can proceed independently.

**Acceptance criteria**:
- Add nightly `dev`, `dev`→`main` promotion, and tag-release E2E workflows using the existing Playwright setup.
- Provision a self-hosted runner with Foundry v14 and Playwright, plus the `E2E_LICENSE_JSON` repository secret; do not expose secret contents in logs.
- Require the PR test workflow on both `dev` and `main`, and the promotion E2E workflow on `main`.
- Preserve the current review requirements: two approvals on `dev`, one on `main`.
- Verify that failing required checks block promotion/release and that the nightly workflow reports failures.

---

### Task 11.41 — Cover token ruler movement-budget feedback in E2E

**Objective**: Add real-Foundry E2E coverage for the ruler behavior delivered in poc.9.

**Acceptance criteria**:
- Verify token-drag ruler waypoints display the traveled distance and movement budget.
- Verify that the path/waypoint styling changes after the actor's movement budget is exceeded, including a 40ft drag on a 30ft-speed actor.

---

### Task 11.42 — Cover movement-action HUD capability gates in E2E

**Objective**: Verify the Token HUD only offers movement actions valid for the actor's current speed and condition.

**Acceptance criteria**:
- Verify speed-based actions, including climb, appear only when the actor has the matching speed.
- Verify crawl is unavailable while standing and available while Prone.
- Verify jump, blink, and displace remain unavailable until their movement rules are implemented.
- Keep combat-only action availability and movement action economy coverage in the existing poc.10 E2E tests.

---

## Checklist

### ✅ Complete
- [x] Create cleanup phase stub and register in roadmap tracking.

### 🔶 In Progress
- None yet.

### ❌ Not Started
- [ ] 11.1 FormGroup updater contract pass (async Promise-returning callbacks).
- [ ] 11.2 AE pipeline codebase TODOs (`_shimChanges` blocked on v16 upgrade; `Hooks.onError`/`LogHelper` still open) — moved from poc.7. `createDialog` type cast fixed directly (no `as any` needed).
- [ ] 11.3 Lang file cleanup — organize and deduplicate `src/lang/en/*.json`.
- [ ] 11.4 Review `_displayName`/`displayName` getters on `ItemDnd35e` (duplicate `name` getter's logic — still needed?).
- [ ] 11.5 Advanced Change Editor; slim down `EffectChangesList` inline columns (move Type/Bonus Type/Condition/Priority to a per-row advanced dialog).
- [ ] 11.6 Remove redundant per-component `localize` redeclarations now that `app.config.globalProperties.localize` covers template-only usage.
- [ ] 11.7 Show total stack value on item sheets in display modes when quantity > 1, respecting visibility and masking.
- [ ] 11.8 Refactor Token HUD data into Pinia stores and reuse the character-sheet HP bar presentation for token HP bars, including negative HP.
- [ ] 11.9 Prevent field effect indicators and tooltips from disclosing hidden effects.
- [ ] 11.10 Complete secret image masking, authoring, and refresh.
- [ ] 11.11 Reassess and restore the skipped actor HP mask test.
- [ ] 11.12 Investigate field-permissions E2E flakiness and parallel execution.
- [ ] 11.13 Review multi-option toggle visibility and editability handling.
- [ ] 11.14 Reassess the equipment-slot "none" option.
- [ ] 11.15 Add warn/allow and enforce action-availability modes with a GM bypass.
- [ ] 11.16 Resolve NumberFormGroup and TextFormGroup editable control-slot tests.
- [ ] 11.17 Review the header name formula wrapper and display hints.
- [ ] 11.18 Review shared value/unit input reuse for effect duration.
- [ ] 11.19 Review event checker registration and its stale registry TODO.
- [ ] 11.20 Review Foundry document ID typing in the document mixin.
- [ ] 11.21 Automate HP-driven conditions and their mechanics using the built-in condition system.
- [ ] 11.22 Restore projectile action type coverage.
- [ ] 11.23 Review ESLint semistandard integration.
- [ ] 11.24 Review and address the FormGroup audit backlog.
- [ ] 11.25 Resolve the Phase 1 project-license review and Foundry type-definition provenance.
- [ ] 11.26 Verify Material AE UX in the dev world.
- [ ] 11.27 Test compendium transfer of embedded Secret AEs.
- [ ] 11.28 Remove stale Player Edit Secrets when Reveal All is used.
- [ ] 11.29 Verify localization across current UI.
- [ ] 11.30 Cache named Material ActiveEffect entries for parent-material AspectPicker suggestions.
- [ ] 11.31 Verify compendium manifest and folder round-trip.
- [ ] 11.32 Verify and document the CSV authoring workflow.
- [ ] 11.33 Cover Material AE application and stacking integration.
- [ ] 11.34 Test compendium UUID helpers.
- [ ] 11.35 Test actor AC contributions.
- [ ] 11.36 Make save-pill behavior view-mode aware.
- [ ] 11.37 Cover D20Roll serialization and save-roll contracts.
- [ ] 11.38 Add PR and release test gates.
- [ ] 11.39 Add phase sync and coverage thresholds.
- [ ] 11.40 Finish E2E CI and repository protection setup.
- [ ] 11.41 Cover token ruler movement-budget feedback in E2E.
- [ ] 11.42 Cover movement-action HUD capability gates in E2E.
- [ ] Add more POC cleanup tasks as they are discovered during final POC work.

---

## Notes for Future Additions

When adding tasks to this phase:
- Prefer concrete, verifiable cleanup items (not broad themes).
- Add a short rationale and expected verification for each task.
- Keep tasks scoped to cleanup/hardening, not net-new feature delivery.


# manual notes to be sorted later
- fix pack building to only happen on specific command and as part of prod build.
- copy the SRD/OGL license (`OGL.txt`) from the old D35E system and find a way to display/reference it in dnd35e — needed since the system ships SRD-derived content (the SRD journal, and eventually spells/powers/magic items/bestiary) and the OGL requires a copy of the license to accompany any Open Game Content distributed.
- we need to update secrets to be able to apply to the entire item, e.g. a curse or diseased item the character doesn't know they're carrying.