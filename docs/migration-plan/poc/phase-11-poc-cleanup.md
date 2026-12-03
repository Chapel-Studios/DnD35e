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

- [ ] **Remove `ActiveEffect._shimChanges` compat shim** (`ItemDnd35e.mts:131`): The `_shimChanges(changes)` call is explicitly marked `// todo remove in v16`. **Blocked — not actionable yet**: the system currently targets Foundry v14; revisit once the project actually upgrades to v16. If v16 migration transforms old AE data, remove the shim call and its TODO comment. If the shim is still required for pre-migration data, keep it but update the comment with the specific migration that will obsolete it.
- [ ] **Integrate Hooks.onError pattern into LogHelper** (`ItemDnd35e.mts:93`): The `applyActiveEffects()` method uses `LogHelper.error()` as a substitute for Foundry's `Hooks.onError()` pattern. Evaluate whether `LogHelper` should wrap `Hooks.onError()` for consistency with Foundry's error surfacing (e.g., error hooks that modules can listen to), or if the current direct logging is sufficient.

### Task 11.3 — Lang file cleanup (organization & deduplication)

**Objective**: `src/lang/en/*.json` has grown ad hoc across phases — audit for inconsistent key organization and duplicate/near-duplicate strings (e.g. the same label defined under more than one document type's file, or both a `FIELDS.*` entry and a bespoke top-level entry for the same concept).

**Draft acceptance criteria**:
- Inventory all `src/lang/en/*.json` files and flag duplicate string values/keys that should share one localization key.
- Establish (or confirm) a consistent key-ordering/section convention per file and apply it uniformly.
- Cross-check against `_old_lang/en.json` only for coverage gaps, not as a structural template.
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

## Checklist

### ✅ Complete
- [ ] Create cleanup phase stub and register in roadmap tracking.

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
- [ ] Add more POC cleanup tasks as they are discovered during final POC work.

---

## Notes for Future Additions

When adding tasks to this phase:
- Prefer concrete, verifiable cleanup items (not broad themes).
- Add a short rationale and expected verification for each task.
- Keep tasks scoped to cleanup/hardening, not net-new feature delivery.


# manual notes to be sorted later
- fix pack building to only happen on specific command and as part of prod build.
- implement weapons pack with srd weapons
- copy the SRD/OGL license (`OGL.txt`) from the old D35E system and find a way to display/reference it in dnd35e — needed since the system ships SRD-derived content (the SRD journal, and eventually spells/powers/magic items/bestiary) and the OGL requires a copy of the license to accompany any Open Game Content distributed.
- we need to update secrets to be able to apply to the entire item, e.g. a curse or diseased item the character doesn't know they're carrying.