# POC Phase 6: Actor Foundation

**Status**: ✅ Complete

> **Milestone**: POC
> **Dependencies**: poc.1, poc.3
> **Goal**: Deliver a usable Character actor foundation that poc.10 (Basic Combat) and alpha.3 (Action System) can consume through stable `#self.*` formula paths and sheet/store APIs.

---

## 1. What Phase 6 Delivers

Phase 6 is complete when all of the following are true:

- A Character actor is fully registered, opens the Vue sheet, and has stable system schema defaults.
- Ability scores and core derived scaffolding (HP/AC/saves/init/BAB/speed/currency/encumbrance fields) exist and are readable through view-aware getters.
- Sheet organization is usable for ongoing work (attributes/actions/inventory/features/skills/effects/spells/Bio-Notes/settings), with dedicated-phase placeholders explicit.
- Actor-side effect and event infrastructure is ready for combat and condition phases.
- The remaining gaps are reduced to explicit, scoped implementation tasks (not open-ended discovery).

---

## 2. Current Architecture Snapshot (Authoritative)

### 2.1 Actor Runtime and Registration

Implemented:

- `CONFIG.Actor.documentClass = ActorProxyDnd35e` in actor registration.
- `CharacterSystemModel` is registered in `CONFIG.Actor.dataModels`.
- Character sheet is registered as default for `character` actors.
- Actor update flow refreshes active document stores through the shared store refresh hook.

Key files:

- `src/documents/actors/registration.mts`
- `src/documents/actors/baseActor/ActorDnd35e.mts`
- `src/documents/actors/character/sheet/CharacterSheet.mts`

### 2.2 Data Models

Implemented model chain:

- `ActorSystemModel` (base speed fields + derived speed totals)
- `CreatureSystemModel` (abilities, hp scaffold, defense scaffold, saves, init, bio, level, size, settings, notes, currency, encumbrance, misc derived flags)
- `CharacterSystemModel` (xp value + character-level fields)

Current actor-type scope:

- Character-only in runtime actor type registry.
- NPC/Object/Trap dedicated models remain deferred (Phase 23 scope).

Key files:

- `src/documents/actors/baseActor/data/ActorSystemModel.mts`
- `src/documents/actors/creature/data/CreatureSystemModel.mts`
- `src/documents/actors/character/data/CharacterSystemModel.mts`
- `src/documents/actors/actorTypes.mts`

### 2.3 Sheet Surface

Current Character sheet tabs:

- `attributes`, `actions`, `inventory`, `features`, `skills`, `effects`, `spells`, `notes` (labelled Bio on Character), `settings`

Current state:

- Attributes, Actions, Bio/Notes, Settings, and Effects tabs are implemented.
- Inventory tab is implemented: grouped item list, equip/carry toggles, container assignment, and live carried-weight/encumbrance aggregation (Story D delivered).
- Character uses one integrated description tab labelled Bio; the inherited description surface includes identity and physical sections, biography, session notes, and GM notes. Creature's description tab is labelled Notes.
- Features, Skills, and Spells remain dedicated-phase placeholders. Features are owned by Alpha Phase 6; the full skills system is deferred to the dedicated phase after Alpha Phase 12; initial Paladin spellbook work is Alpha Phase 11, with full spellbooks in Beta Phase 2. Buffs are not a current Character tab; Buff AEs are owned by Alpha Phase 9 and Beta Phase 3.

Current Bio/Notes implementation: `CreatureSystemModel` stores `notes` and `gmNotes` as HTML fields under `system.bio.notes` and `system.bio.gmNotes`; the former top-level `notes` field is removed. `CreatureStore` exposes both through view-aware getters. `GmNotes` wraps `RichTextEditorFormGroup` in the existing `DmControl`, and the schema defaults `gmNotes` visibility and editability to `gmOnly`. No existing actors means no migration is required. Verification: 72 targeted unit tests passed, including schema shape and GM/nonGM character editor wiring; `npm run typecheck` passed.

Key files:

- `src/documents/actors/creature/sheet/tabs/index.mts`
- `src/documents/actors/creature/sheet/tabs/ActionsTab.vue`
- `src/documents/actors/creature/sheet/tabs/AttributesTab.vue`
- `src/documents/actors/creature/sheet/tabs/CreatureInventoryTab.vue`
- `src/documents/actors/creature/sheet/tabs/CreatureDescriptionTab.vue`
- `src/documents/actors/creature/sheet/tabs/SettingsTab.vue`
- `src/documents/actors/baseActor/sheet/components/InventoryListTable.vue`
- `src/documents/actors/baseActor/sheet/tabs/ActorEffectsTab.vue`
- `src/documents/actors/character/sheet/CharacterStore.mts`
- `src/documents/actors/character/sheet/tabs/CharacterDescriptionTab.vue`

### 2.4 Formula and Event Infrastructure

Implemented:

- Actor HP, damage, dying, death, and nonlethal lifecycle event checks and registrations are in place.
- World death-threshold settings and per-actor overrides drive dying/death transitions.
- Actor effects use the shared stacking pipeline and expose per-field `effectOverrides` history, matching the item inspection surface.
- `DocumentEventEmitter.wellKnownEvents` exists.
- Actor `applyActiveEffects(phase)` pipeline exists with actor-target filtering and transferred item-effect iteration.

Deferred to POC 11:

- Built-in condition automation from HP/nonlethal transitions and direct transition/event regression coverage: [Task 11.21](phase-11-poc-cleanup.md#task-1121--hp-driven-conditions).

Key files:

- `src/helpers/DocumentEventEmitter.mts`
- `src/documents/actors/baseActor/ActorDnd35e.mts`

---

## 3. Story Plan (Current Execution Plan)

This section records the delivered stories and the disposition of follow-up items found during the Phase 6 audit.

## Story A: Character Core Runtime

**Status**: ✅ Complete

**Outcome**: Character actor runtime is stable and predictable for all downstream systems.

Done:

- Character actor proxy and system model registration.
- Character sheet registration.
- Character-only actor type placeholder with explicit forward reference for later actor types.
- `persisted: false` behavior validation for current derived actor fields is complete for Phase 6 scope.

Deferred / Not Needed Right Now:

- POC 9 sets the required `prototypeToken.bar1` HP attribute directly; no current consumer uses `CONFIG.Actor.trackableAttributes`. Revisit only if a later actor/token feature introduces a concrete need.
- `isOfType(...types)` helper strategy is intentionally skipped until a concrete consumer requires it.

Acceptance:

- New Character actor opens correctly, has all expected `system` defaults, and keeps derived fields prep-safe.

## Story B: Actor Schema and Derived Baseline

**Status**: ✅ Complete

**Outcome**: Core combat-adjacent actor fields are reliable inputs for formula and action phases.

Done:

- Ability score structure (`score`, derived `mod`) and ability-mod derivation logic.
- HP/defense/saves/init/BAB/speed/currency/encumbrance schema scaffolding exists.
- AC is contributed through Creature's defense-change pipeline and shared stacking history; full equipment-based AC remains in Beta Phase 1.
- HP max runtime stub currently set for sheet usability.
- Derived writes for Phase 6 combat baseline are complete, including encumbrance tier/penalty derivation (delivered with Story D).
- Intended derived fields are tagged/treated as non-persisted where required for current scope.

Acceptance:

- Changing ability scores updates dependent derived stats consistently after prep.
- Core derived values survive reopen/re-render correctly (with source vs derived separation intact).

## Story C: First-Pass Tab Cleanup (Non-Dedicated Tabs)

**Status**: ✅ Complete

**Outcome**: Non-dedicated tabs are cleaned up for first-pass usability, with explicit defer boundaries for tabs owned by other stories/phases.

Done:

- Character sheet composition and store injection are wired.
- Attributes, Actions, Inventory, Bio/Notes, Settings, and Effects tabs are present.
- Bio language editing and spell resistance formula field editing are wired through view-aware updaters/form groups.
- Bio/Notes are presented through one integrated description tab, without a separate duplicate Bio tab.
- Settings has functional actor options and no longer contains the first-pass placeholder copy.

Disposition:

- Verify actor-sheet localization, including Bio/Notes and Settings labels/tooltips, through [POC 11 Task 11.29](phase-11-poc-cleanup.md#task-1129--verify-localization-across-current-ui).
- Features, Skills, Spells, and Buffs remain with their dedicated later-phase owners, documented in §2.3; no duplicate implementation task is needed here.

Acceptance:

- GM can view/edit foundational actor fields in Attributes and the merged Bio+Notes tab.
- Settings tab is clean, coherent, and free of obvious placeholder UX debt in first-pass scope.
- Defer boundaries are documented in this phase plan and the owning later-phase specifications.

## Story D: Inventory, Equipment, Currency Integration

**Status**: ✅ Complete

**Outcome**: Inventory behavior is usable and feeds weight/encumbrance/combat readiness.

Done:

- Item-side schema has `containerId` and equipment slot structures.
- Coinage field infrastructure is stable and tested in unit/e2e contexts.
- Actor inventory list/grouping and equip toggles (`CreatureInventoryTab.vue`, `InventoryListTable.vue`, `InventoryItemRow.vue`).
- Actor-level carried weight aggregation from owned items, computed live with no backing ActiveEffect (`PhysicalItem.getContributedActorChanges()`).
- Encumbrance tier derivation from STR + carried weight (`CreatureSystemModel._prepareEncumbrance()`), with penalties (max Dex bonus, armor check penalty, land speed downgrade) applied the same live way (`Creature.getSelfContributedChanges()`).
- Container UI and container assignment behavior (`ContainerInventory.vue`, containment AE).

Acceptance:

- Dragging or creating owned items makes them visible in inventory.
- Equip operations affect inventory state and derived weight/encumbrance behavior.

## Story E: Actor Effects and Lifecycle Events

**Status**: ✅ Complete; condition automation is deferred to POC 11.

**Outcome**: Actor effects and lifecycle events are ready for combat/action phases.

Done:

- HP adjustment emits damage events; HP threshold transitions emit the registered dying and death lifecycle events.
- World defaults distinguish party members from standard actors; actors can override the death-threshold formula.
- Actor effect changes are processed by phase through the shared stacking engine, which records inspection history on `effectOverrides`.
- Automatic application of built-in conditions and direct event-transition test coverage are tracked in [POC 11 Task 11.21](phase-11-poc-cleanup.md#task-1121--hp-driven-conditions).

Acceptance:

- Damage events emit deterministically.
- Effect applications produce predictable actor overrides and visible stat impact.

## Story F: Test and Verification Gate

**Status**: ✅ Complete; remaining targeted coverage is routed to POC 11.

**Outcome**: Phase 6 has a reliable regression net and explicit handoff confidence.

Done:

- Unit tests exist for ability modifier derivation edge cases.
- Coinage field behavior has unit + e2e coverage.
- Unit coverage for encumbrance tier/weight aggregation (`carryingCapacity.test.mts`, `creature.model.test.mts`) and the underlying stacking engine (`applyStackedChanges.test.mts`).
- E2E coverage for encumbrance tier progression (`encumbrance-penalties.spec.ts`) and container nesting (`container-nesting.spec.ts`).
- Unit coverage for default saves, initiative, and BAB values; E2E coverage for equipping and unequipping an inventory weapon (`equip-toggle.spec.ts`).

Deferred coverage:

- Actor AC contribution coverage is tracked in [POC 11 Task 11.35](phase-11-poc-cleanup.md#task-1135--test-actor-ac-contributions).
- Damage/death event and threshold-transition coverage is tracked in [POC 11 Task 11.21](phase-11-poc-cleanup.md#task-1121--hp-driven-conditions).

---

## 4. Delivered Work (What Is Done)

This list is complete for work currently implemented and relevant to Phase 6:

- Actor runtime registration and proxy wiring for Character actors.
- Core actor model chain (`ActorSystemModel` -> `CreatureSystemModel` -> `CharacterSystemModel`).
- Ability modifier derivation and unit test coverage for formula correctness and edge cases.
- Character sheet tab framework with active tabs for attributes/actions/inventory/features/skills/effects/spells/Bio-Notes/settings.
- Integrated Bio/Notes description surface with identity, physical, language, biography, session-note, and GM-note editing.
- Actor settings for party membership, death-threshold overrides, token sync, and shared vision.
- Actor HP/damage/death lifecycle events, threshold settings, and actor active-effect phase application.
- Actor effect stacking history through the shared `effectOverrides` inspection surface.
- Currency field foundation on actors and validated coinage field behavior through tests.
- Inventory tab: grouped item list, equip toggles, container assignment.
- Live carried-weight and encumbrance-penalty computation with no backing ActiveEffect (`ActorDnd35e.getSelfContributedChanges()` / `getContributedActorChanges()`).

---

## 5. Deferred Work and Dispositions

Phase 6 is complete. These focused follow-ups are owned outside this phase:

- **HP-driven conditions and lifecycle regression coverage** — [POC 11 Task 11.21](phase-11-poc-cleanup.md#task-1121--hp-driven-conditions). Event and threshold infrastructure exists; this task completes condition automation and tests transitions.
- **Actor-sheet localization walkthrough** — [POC 11 Task 11.29](phase-11-poc-cleanup.md#task-1129--verify-localization-across-current-ui).
- **Actor AC contribution tests** — [POC 11 Task 11.35](phase-11-poc-cleanup.md#task-1135--test-actor-ac-contributions). Full equipment-based AC remains [Beta Phase 1](../beta/phase-01-equipment-loot.md).
- **Features, Skills, Spells, and Buffs** — remain with the later-phase owners listed in §2.3; no Phase 6 implementation is implied.

## 6. Working Rules for Contributors

- Treat this document as current-state implementation guidance; update it whenever scope or completion changes.
- Keep actor formula paths stable for downstream consumers (`poc.10`, `alpha.3`).
- Prefer view-aware getter/updater APIs for sheet reads/writes.
- For new actor UI work, ship with at least one targeted unit test and one integration/e2e test when user-visible behavior is involved.
- If a task is deferred, mark it explicitly here with owner phase and clear reason.

---

## 7. Phase 6 Exit Checklist

- [x] Story A acceptance met
- [x] Story B acceptance met
- [x] Story C acceptance met
- [x] Story D acceptance met
- [x] Story E event and effect infrastructure met; condition automation is assigned to POC 11
- [x] Story F acceptance met
- [x] `docs/migration-plan/roadmap.md` row and `docs/migration-plan/phases.json` status match final Phase 6 state

---

## 8. Handoff

No Phase 6 implementation tasks remain. Continue with the deferred work through POC 11 and the later-phase owners listed above.
