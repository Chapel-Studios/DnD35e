# POC Phase 1: Item Foundation (Weapon PoC)

**Status**: **COMPLETE** (April 16, 2026)

> **Milestone**: POC  
> **Dependencies**: None  
> **Goal**: A single weapon item type that can be created, opened, edited, and saved. Establishes the data model, Vue sheet, and component composition patterns.

---

## Summary

**Items Completed (9)**: 1.A, 1.B, 1.C, 1.G, 1.H, 1.I, 1.L, 1.M, 1.N  
**Still Deferred**: 1.E (→ poc.10), 1.W–1.X (→ poc.11 Task 11.25)
**Wishlisted**: 1.F (→ [Post-Release Wishlist](../post-release/WISHLIST.md#weapons--combat))

**Follow-Up Completed**: 1.K (→ poc.4), 1.O–1.V (→ poc.2 §2.7), inventory/equipment (→ poc.6)
**Items Already Complete (pre-session)**: Data model chain, document chain, infrastructure, identifiable system

**Key Achievements**:
- Weapon item type fully functional (create, edit, save, delete)
- Schema updated with `isBaseWeaponType`, `noAmmoRequired` for Phase 8+ compatibility
- Damage types expanded with energy types, proper localization structure
- Header status badges for physical/equippable items
- Removed technical debt (`derivedName` field)

---

## Completion Checklist

### ✅ Complete — Data Model Chain

- [x] `Dnd35eDocumentSystemModel` — `version`, `slug`, `nameFormula`, `description`
- [x] `ItemSystemModelBase` — `origin` (originId/originVersion/originPack), `isPsionic`, `isEpic`
- [x] `IdentifiableSchemaMixin` — `isIdentifiable`, `isIdentified`
- [x] `PhysicalItemSystemModel` — `hp`, `hardness`, `quantity`, `weight`, `isCarried`, `size`, `price`, `resalePrice`, `brokenResalePrice`, `isBroken`, `containerId`
- [x] `EquippableItemSystemModel` — `isEquipped`, `equippedSlotIds`, `isMelded`, `designedForSize`, `isWeightlessWhenEquipped`
- [x] `WeaponSystemModel` — `isMasterwork`, `weaponType`, `weaponSubtype`, `weaponBaseType`, `weaponDamage` (damageRoll, damageType, critRange, critMultiplier, rangeIncrement, attackFormula, damageFormula), `attackNotes`, `damageNotes`

### ✅ Complete — Document Chain

- [x] `ItemDnd35e` — custom AE pipeline (`applyActiveEffects(phase)`), `prepareBaseData()`, sealed `prepareDerivedData()`, `_prepareDerivedItemData()` hook
- [x] `Dnd35eDocumentMixin` — formula registration, `_preCreate()`, `update()` name formula resolution
- [x] `IdentifiableDocumentMixin` — unidentified name formula, identified/unidentified name switching
- [x] `Weapon` document class registered as concrete type

### ✅ Complete — Infrastructure

- [x] `CONFIG.Item.dataModels.weapon = WeaponSystemModel`
- [x] `CONFIG.Item.documentClass = ItemProxyDnd35e`
- [x] `registerFamiliarSchema('Item', 'weapon', ...)` for formula resolution
- [x] Sheet registered: `WeaponSheet` as default for type `weapon`
- [x] Hooks: `preCreateItem`, `updateItem` for name formula + store refresh
- [x] Pure Vue rendering (AppV2 + `VueDocumentSheetMixin`) — no Handlebars

### ✅ Complete — Identifiable System

- [x] Schema mixin (`isIdentifiable`, `isIdentified`)
- [x] Document mixin (name formula switching for identified/unidentified)
- [x] Vue sheet components: `IdentifiableDocumentSheet`, `IsIdentifiedToggle`

### 🔶 Remaining Work Items

> **Execution Note**: Items are grouped into execution cycles for build feasibility. Order: 1.A+B+C → 1.M → 1.G → 1.H+I → 1.L → 1.N → 1.O–1.V. Items 1.W–1.X are tracked separately in POC Phase 11.

#### Data Model Gaps

- [x] **1.A — `isBaseWeaponType` + Dynamic Base Type Registry**: ✅ Complete. Added `isBaseWeaponType` boolean field to `WeaponSystemModel`.
- [x] **1.B — `noAmmoRequired` Flag**: ✅ Complete. Added `noAmmoRequired` boolean field to `WeaponSystemModel`.
- [x] **1.C — Weapon Subtypes Match SRD Table**: ✅ Verified. Subtypes already correct (`unarmed | light | oneHanded | twoHanded | ranged`).
- [ ] ~~**1.D — `splash` Weapon Type**~~: **REMOVED.** Splash items (alchemist's fire, holy water, acid, tanglefoot bags) are not weapons in the SRD — they appear under "Special Substances and Items" and use the Throw Splash Weapon special attack rules. They will be modeled as consumable items with their own action (separate item type, future phase). D35E used `misc → splash` as a workaround; we don't replicate that.

#### Vue Sheet Gaps

- [x] ~~**1.E — `WeaponCombatFields.vue` Component**~~: **DEFERRED to Phase 10 (Action System).** Combat-oriented fields (damage, crit, formulas, attack/damage notes) belong in the action system, not the item sheet. Will be implemented when actions land.
- [x] ~~**1.F — `WeaponBaseTypeInfo.vue` Component**~~: **WISHLIST** ([Post-Release Wishlist](../post-release/WISHLIST.md#weapons--combat)). Base weapon flags, selection, name caching, compendium records, and editable action-level properties exist. Showing the selected base weapon's properties as read-only information is an optional UI enhancement; the action editor is not a substitute.
- [x] **1.G — Header Status Components**: ✅ Complete. Created `PhysicalItemHeaderStatus.vue` (carried badge) and `EquippableHeaderStatus.vue` (equipped/carried badge). Components placed in their respective component layer folders.
- [x] **1.H — Effects Tab Audit**: ✅ Verified. Item-level AEs work correctly, Effects tab displays/creates/edits/deletes AEs.
- [x] **1.I — `WeaponStore` Completeness**: ✅ Verified. All schema fields reactive, nested `weaponDamage` sub-fields properly reactive via dot-path mutations.

#### `prepareDerivedData()` Logic

- [ ] ~~**1.J — Derived Weapon Data**~~: **REMOVED.** No weapon-specific derived data needed in Phase 1.
    - **`effectiveSize`**: Not needed — `size` is the physical object size, `designedForSize` is the creature size for chart lookups. AEs modify these directly; no wrapper field required.
    - **`effectiveDamageRoll`**: Ephemeral — calculated by the combat system at roll time using `designedForSize` against the size-damage chart. Not a stored derived property. → Phase 10 (Basic Combat), see `docs/migration-plan/poc/phase-10-basic-combat.md` §10.4 "Weapon damage scaling by size" (this doc's original "Phase 8" pointer predates a phase renumbering — poc phase 8 is now Pipeline & Branching, unrelated).
    - **`isProficient`**: Determined by the combat engine at runtime based on class/feat proficiency grants. Display value deferred until proficiency feats exist. → alpha.4 (Feat system); poc.10 covers only a manual "Not Proficient" toggle in the Attack Roll Dialog (`docs/migration-plan/poc/phase-10-basic-combat.md` §10.7) with no real proficiency check behind it. (Same stale "Phase 8" pointer correction as above.)
    - **`isDouble`**: Double weapons require two damage entries, two crit profiles, and special TWF rules. → Deferred to late Beta or post-release bonus content.
    - **`threatRange`**: Redundant — `critRange` IS the threat range. The SRD uses "critical threat range" and "threat range" interchangeably. A weapon with `critRange: 19` threatens on 19–20. Nothing to derive.

#### Test Designs (for Phase 4 Framework)

- [x] ~~**1.K — Test Case Designs**~~: **COMPLETED in POC Phase 4.** Weapon schema and FormulaFamiliar coverage were added with the testing framework.

#### Cleanup

- [x] **1.L — Clean Up Commented-Out Code**: ✅ Complete. Updated comments in `Weapon.mts` to reference 1.G implementation.
- [x] **1.M — Damage Type Constants**: ✅ Complete. Expanded `damageTypes.mts` with energy types (Fire, Cold, Electricity, Acid, Sonic, Force, Positive, Negative). Updated localization to use `dnd35e.DAMAGE_TYPES.*` prefix structure.
- [x] **1.N — Remove `derivedName` (redundant with `nameFormula.resolvedValue`)**: ✅ Complete. Removed field from schema, types, prepareDerivedData, formula registrations, and localization. Updated fallbacks to use `parent.name` / `document.name`.

  **Schema & types** (task 1):
  - `Dnd35eDocumentSystemModel.mts` — delete `derivedName: requiredStringField()` from `defineSchema()`
  - `BaseDnd35eSystemData.mts` — remove `derivedName: string` from Source & Data types
  - `EvaluationDocument` in `types.mts` — remove `derivedName: string`

  **prepareDerivedData** (task 2):
  - `Dnd35eDocumentSystemModel.mts` — delete the `this.derivedName = ...` write; change the `resolve()` fallback from `this.derivedName` to `this.parent.name`

  **Formula registrations — base** (task 3):
  - `Dnd35eDocument.mts` `defaultDerivedNameRegistration`: change `impactedField` from `'system.derivedName'` to `'system.nameFormula.value.resolvedValue'`; change evaluate fallback from `document.system.derivedName` to `document.name`
  - `Dnd35eDocument.mts` `defaultNameRegistration`: read `document.system.nameFormula?.value?.resolvedValue || document.name` instead of `document.system.derivedName`

  **Formula registrations — identifiable** (task 4):
  - `IdentifiableItem.mts` `identifiableNameRegistration`: identified path returns `nameFormula?.value?.resolvedValue || document.name`; unidentified path returns `nameFormula?.unidentifiedValue?.resolvedValue || nameFormula?.value?.resolvedValue || document.name`

  **Cleanup** (task 5):
  - `ensureNameFormula.mts` — remove commented-out `derivedName` line
  - `IdentifiableDocumentStore.mts` — remove commented-out `derivedName` computed
  - `common.json` — remove derivedName label/hint

  **No DB migration needed** — Foundry drops unknown source fields automatically; `resolvedValue` is already populated.

#### Dnd35eField Replacement → `useDnd35eField()` 

> **COMPLETED in POC Phase 2** (§2.7 Secret AE Redesign): the coordinated refactor replaced the `Dnd35eField` compound wrapper with `useDnd35eField()` and migrated its consumers.

- [x] ~~**1.O — Extend Foundry field typings with `Dnd35eFieldOptions`**~~: **COMPLETED in POC Phase 2 §2.7**
- [x] ~~**1.P — Create `useDnd35eField()` helper**~~: **COMPLETED in POC Phase 2 §2.7**
- [x] ~~**1.Q — Root-level field familiar registries**~~: **COMPLETED in POC Phase 2 §2.7**
- [x] ~~**1.R — Update schema walker**~~: **COMPLETED in POC Phase 2 §2.7**
- [x] ~~**1.S — Migrate all `new Dnd35eField(...)` calls**~~: **COMPLETED in POC Phase 2 §2.7**
- [x] ~~**1.T — Remove `Dnd35eSectionField`**~~: **COMPLETED in POC Phase 2 §2.7**
- [x] ~~**1.U — Update consumers**~~: **COMPLETED in POC Phase 2 §2.7**
- [x] ~~**1.V — Remove `Dnd35eField` class**~~: **COMPLETED in POC Phase 2 §2.7**

#### License Review

- [x] ~~**1.W — Review and update project license**~~: **DEFERRED to POC Phase 11, Task 11.25.** The current license review remains open; see the task for project-license metadata and attribution alignment.

  Original scope: the current CC BY-NC-ND 4.0 license may not support the intended third-party integrations. Goals:
  - Allow third-party modules to extend/integrate with this system
  - Prevent wholesale forks that rebrand the system without meaningful contribution
  - Evaluate alternatives: GPL family (copyleft forces forks to stay open), LGPL (allows proprietary modules linking to it), custom clause on a permissive base, or a more permissive CC variant (CC BY-NC-SA allows derivatives if shared alike)
  - Update LICENSE, README attribution section, and NOTICE file
  - Ensure the new license is compatible with any dependencies (Vue MIT, Foundry API terms)

  > **Not a dev blocker.** Current license does not impede development. This is a community/ecosystem concern to resolve before public release. **Must be resolved before 1.X** — the license outcome may determine whether the `types/` folder needs a full rewrite or can be retained under compatible terms.

#### Foundry Type Definitions Rebuild

- [x] ~~**1.X — Rebuild `types/` folder from scratch**~~: **DEFERRED to POC Phase 11, Task 11.25.** The task will determine whether a rewrite is required after reviewing the upstream type definitions' provenance and license compatibility. If required, scope:
  - Delete all existing files in `types/foundry/`
  - Author new Foundry VTT v14 type declarations from scratch, covering only the API surface this system actually uses
  - Use `verbatimModuleSyntax`-compliant imports from the start
  - Ensure `@common/`, `@client/` path aliases resolve correctly
  - Prioritize types for: `Document`, `DataModel`, `DataField` hierarchy, `ApplicationV2`, `HandlebarsApplicationMixin`, `ChatMessage`, `Actor`, `Item`, `ActiveEffect`, `TokenDocument`, `Canvas`, `Game`, `Hooks`, `Collection`
  - Secondary: `Roll`, `Dialog`, `ContextMenu`, `DragDrop`, `Settings`, `Compendium`
  - Stub or `any`-type the rest until needed
  - Document the authoring approach so future Foundry version bumps have a clear update path

  > **Not a dev blocker.** The existing types work at build time. All other Phase 1 work items proceed independently and the phase will still complete on schedule.

---

### ⏳ Deferred Work: Delivery and Targets

| Item | Target Phase | Rationale |
|------|-------------|-----------|
| Enhancement bonus (`enh`) | Beta Phase 8 (Enhancements) | Weapon/armor enhancement effects and attack/damage integration |
| Alignment property (`alignment`) | Beta Phase 8 (Enhancements) | Weapon alignment and DR bypass are handled as enhancement effects |
| `contextNotes` array | Alpha Phase 3 (Action System) | Decide whether action-level contextual notes supersede this legacy shape; respect the existing player-display setting |
| `enhancements` sub-items | Beta Phase 8 (Enhancements) | Full enhancement/special ability system |
| `light` properties | Deferred; code TODO in [`DisplaySettingsConfig.mts`](../../../src/settings/display/sheet/DisplaySettingsConfig.mts) | Item light emission depends on an item light-emission schema |
| `linkedItems` | Beta Phase 8 (Enhancements) | Cross-item references for upgrade paths |
| Attack rolls | POC Phase 10 / Alpha Phase 3 | Basic attacks are in the combat PoC; the full action system owns further attack workflows |
| Inventory display | POC Phase 6 — completed | Requires actor inventory system |
| Drag-and-drop to inventory | POC Phase 6 — completed | Requires actor inventory management |
| Drag-and-drop to equipment slots | POC Phase 6 — completed | Requires equipment slot system |
| Drag-and-drop to action bar | Alpha Phase 3 (Action System) | Requires action-bar integration for item actions |
| Proficiency (real) | Alpha Phase 2 (Classes) / Alpha Phase 4 (Feats) — delivered | Class grants and attack proficiency checks are implemented |
| Double weapons | Beta Phase 1 §10.5 | Multiple attack actions and special TWF rules; may remain post-release |

---

## 1.1 Data Model

```
WeaponSystemModel extends EquippableItemSystemModel
├── isBaseWeaponType: boolean (false)                            ← NEW (1.A)
├── isMasterwork: boolean (false)
├── weaponType: 'simple' | 'martial' | 'exotic' | 'misc'
├── weaponSubtype: 'unarmed' | 'light' | 'oneHanded' | 'twoHanded' | 'ranged'  ← unchanged (1.C)
├── weaponBaseType: string (free text, UUID for alpha/beta)      ← 1.A
├── weaponDamage: SchemaField
│   ├── damageRoll: string ('1d4')
│   ├── damageType: string ('bludgeoning')           ← expand damageTypes (1.M)
│   ├── critRange: number (20)
│   ├── critMultiplier: number (2)
│   ├── rangeIncrement: number | null
│   ├── attackFormula: string ('')
│   └── damageFormula: string ('')
├── attackNotes: string ('')
├── damageNotes: string ('')
└── noAmmoRequired: boolean (false)                   ← NEW (1.B)

No derived weapon data in Phase 1 — see 1.J (removed).
Future: weaponBaseType migrates from string → { name: string, uuid: string } with compendium picker.
```

## 1.2 Document & Component Chain

```
Document Chain                          Data Model Chain
──────────────                          ────────────────
ItemDnd35e                              Dnd35eDocumentSystemModel
  └── Dnd35eDocumentMixin                 └── ItemSystemModelBase
        └── IdentifiableDocumentMixin         └── IdentifiableSchemaMixin
              └── PhysicalItem                      └── PhysicalItemSystemModel
                    └── EquippableItem                    └── EquippableItemSystemModel
                          └── Weapon                            └── WeaponSystemModel
```

## 1.3 Vue Sheet

```
WeaponSheet (AppV2 + VueDocumentSheetMixin)
├── Header
│   ├── Name + portrait/icon
│   ├── WeaponSummary.vue (weaponType, weaponSubtype selects)
│   └── EquippableHeaderStatus.vue ← NEW (1.G): carried/equipped badges
├── Tabs: Details | Effects | Description
├── Details Tab
│   ├── PhysicalItemFields.vue (weight, price, hp, hardness — EXISTS)
│   ├── EquippableFields.vue (equip slots, size — EXISTS)
│   ├── WeaponCombatFields.vue ← NEW (1.E): damage, crit, range, notes
│   └── (WeaponBaseTypeInfo.vue — WISHLIST, see 1.F)
├── Effects Tab
│   └── DocumentEffects.vue (verify item-level AEs — 1.H)
└── Description Tab
    └── ProseMirror editor (EXISTS)
```

## 1.4 Files

| Action | Path | Work Item |
|--------|------|-----------|
| Edit | `src/entities/items/weapon/data/WeaponSystemModel.mts` | 1.A (`isBaseWeaponType`), 1.B (`noAmmoRequired`) |
| Create | `src/vue/apps/item/weapon/WeaponCombatFields.vue` | 1.E |
| Create | `src/vue/components/PhysicalItemHeaderStatus.vue` | 1.G (carried badge) |
| Create | `src/vue/components/EquippableHeaderStatus.vue` | 1.G (equipped badge, overrides physical) |
| Edit | `src/entities/items/weapon/sheet/tabs/WeaponDetails.vue` | 1.E (import new component) |
| Edit | `src/entities/items/weapon/sheet/WeaponSheet.vue` | 1.G (slot placeholder), 1.L (update comment) |
| Edit | `src/entities/items/weapon/Weapon.mts` | 1.L (update comment to reference 1.G) |
| Edit | `src/constants/attacks/damageTypes.mts` | 1.M |
| Verify | `src/entities/items/weapon/sheet/WeaponStore.mts` | 1.I |
| Verify | `src/entities/items/weapon/sheet/WeaponSheet.mts` | 1.H |
