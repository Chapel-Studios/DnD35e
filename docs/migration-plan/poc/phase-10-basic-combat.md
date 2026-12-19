# POC Phase 10: Basic Combat

**Status**: 🔶 In Progress

> **Milestone**: POC  
> **Dependencies**: poc.6, poc.7, poc.9  
> **Goal**: The combat tracker is functional. A character can take moves, 5-foot steps, withdraws, charges, melee attacks (including manual full attacks and two-weapon fighting), projectile attacks with ammo, and thrown weapon attacks — proving the full manual action-economy loop. Charge is in scope; trip, other combat maneuvers and automated/progressive full-attack UX are deferred to alpha.3.

---

## Table of Contents

1. [Overview & Scope](#overview--scope)
2. [CombatantSrd35e & Action Economy](#combatantsrd35e--action-economy)
3. [Initiative & Combat Tracker](#initiative--combat-tracker)
4. [ActionDataModel — First Cut](#actiondatamodel--first-cut)
5. [Default Weapon Actions](#default-weapon-actions)
6. [SIZE_REACH & Target Validation](#size_reach--target-validation)
7. [Movement Integration & Provoking Actions](#movement-integration--provoking-actions)
8. [Action Execution Engine](#action-execution-engine)
9. [Chat Card](#chat-card)
10. [Ranged Attacks & Ammo](#ranged-attacks--ammo)
11. [Attacks of Opportunity](#attacks-of-opportunity)
12. [Sheet & Canvas (HUD) Triggers](#sheet--canvas-hud-triggers)
13. [Open Decisions](#open-decisions)
14. [Files to Create / Modify](#files-to-create--modify)
15. [Stories & Completion Checklist](#stories--completion-checklist)

---

## Overview & Scope

Phase 10 is the proof that a full manual combat exchange works end-to-end. It sits between the actor/roll foundation (poc.6/poc.7) and the full Action System (alpha.3). Charge and reusable bonus-round sequencing are implemented here. Trip, other combat maneuvers and fully-automated/progressive full-attack UX are deferred to alpha.3.

### What Phase 6 already provides
- Actor HP, `DocumentEventEmitter`, `takeDamage`/`dying`/`death` event cascade
- `wellKnownEvents` registry and `registerEventType()` infrastructure
- `destroyed` cascade on item HP

### What Phase 7 already provides
- `D20Roll` custom roll class (already carries a `confirmCritical(targetAC)` method explicitly reserved for Phase 10's attack rolls — see §10.7)
- `FormulaFamiliar` resolve pipeline (`#context.property` syntax, via `FormulaData.resolve()`/`FormulaResolver.resolveFormula()` — **no** `@attr`/`getRollData()` bridge exists or is planned; see `docs/migration-plan/post-release/WISHLIST.md`). Foundry's own `Actor#getRollData()`/`Item#getRollData()` exist only as a narrow AE change-value fallback (`resolveChangeValue.mts`) and are never used to build roll formulas — FormulaFamiliar resolves everything our roll formulas need before a `Roll` is ever constructed
- The `Creature.rollSave()` → `D20RollDialogConfig` → `D20Roll` → `buildSaveCard()` roll+chat-card pipeline (`src/dice/rollMessages.mts`), which initiative and attack rolls both mirror

### What Phase 9 already provides
- `TokenDocumentSrd35e` real class with `_preCreate()` size defaults
- `SIZE_TOKEN_DIMENSIONS` constant
- 5-mode movement speed fields on the actor sheet (`walk`, `fly`, `swim`, `burrow`, `climb`)
- `_getAnimationMovementSpeed()` override on `TokenSrd35e`
- Full Foundry v13+ Movement Action system already implemented: `movementBudget.mts` (`getMovementBudget()`/`isOverBudget()`), `movementActionGating.mts` (custom `run`/`dropProne`/`standUp` actions + gating functions), `TokenDocumentSrd35e._onUpdateMovement()` (fires after a completed drag), `TokenRulerSrd35e` (live budget visualization)
- Flat-footed condition fully implemented: `FLAT_FOOTED_CONDITION_ID` in `src/constants/conditions.mts`, `denyDexToAC()` AE change, `CreatureAC.vue` toggle UI — only the combat-start auto-apply hook is missing
- `aooCount` derived field already on `CreatureSystemModel`/`CreatureSystemData` (aliased `attacksOfOpportunity`), displayed via `AooPerRound.vue`, plus a `THREATENED_SHOW_SQUARES` GM setting already registered
- Equip-slot infrastructure already exists: `MAIN_HAND_EQUIP_SLOT`/`OFF_HAND_EQUIP_SLOT` (`@constants/equipmentSlots.mjs`), `equippedSlotIds`/`isEquipped`/`isCarried` on `EquippableItemSystemData`/`PhysicalItemSystemData`, weapon `weaponSubtype` (including `LIGHT_WEAPON`) and the `weaponDamage` group (`damageRoll`, `damageType`, `critRange`, `critMultiplier`, `rangeIncrement`, `attackFormula`, `damageFormula`) plus `attackNotes`/`damageNotes` on `WeaponSystemModel` (`src/documents/items/physical/weapon/data/WeaponSystemModel.mts`) — audited against the legacy D35E weapon sheet's Details tab (§10.4 below)

### What Phase 10 adds
- `DamageRoll` custom roll class (sibling of `D20Roll`; was pushed back from Phase 7 — not implemented yet)
- `CombatantSrd35e` with per-round action economy tracked in `flags.srd35e.actionEconomy` (Combatant has no `system`/TypeDataModel support in this Foundry version — verified against the bundled v14 type defs)
- Custom `rollInitiative()` mirroring `rollSave()`'s dialog → roll → chat-card pipeline (no `CONFIG.Combat.initiative.formula`, since there's no roll-data bridge to feed it)
- Combat tracker rows show action pips (standard/move/AoO) sourced from combatant flags; pips reset on turn start
- `ActionDataModel` first cut: attack actions (melee, ranged/thrown) with `check`/`damage`/`chain`/`requiresEquipped`/`provokes`/`canBeUsedAsAoO`/`maxTargets` — no stored `hand`/`defaultSlotId` fields; both are derived live at execution time (§10.3)
- Weapons get real, stored attack actions; the current leaves are `MeleeWeaponAttack` and `ProjectileAttack`, with shared ranged behavior on abstract `RangedWeaponAttack`. A separate thrown leaf is Story T work and is not registered yet. System-created actions are auto-created/deleted as weapon classification changes; user-edited actions remain permanent
- Actions tab/interface on the weapon sheet for authoring/editing actions
- `SIZE_REACH` constant: size → reach in grid squares
- Movement-provokes integration folded into the *existing* `_onUpdateMovement()` — no new Token hooks
- Three new movement actions: `fiveFootStep`, `withdraw`, and `charge` (§10.6) — `charge` is provoking like `walk`/`run`, combat-only, straight-line-only (same drag-waypoint restriction as `run`), normally spends the full turn (move + standard), and mandates a single melee attack, auto-checking the Attack Roll Dialog's Charge toggle on that attack. The restricted-turn `partialCharge` exception is specified in §10.6 and remains pending. Charge is a movement action, not a combat maneuver — implementing it fully here is an early proof-of-concept for the movement+attack linkage alpha.3's actual combat maneuvers will need
- `UseActionContext`, `preUseAction` / `postUseAction` / `dealDamage` domain events
- `useAction()` execution engine on `ActorSrd35e`, supporting manual full attack (repeated attacks spending a per-hand BAB pool) and two-weapon fighting (per-hand BAB, SRD off-hand penalty using existing `weaponSubtype`)
- D20Roll vs target AC → hit/miss attack card; a **chained** Resolution card is posted once the target's row is applied. The defender's Roll Defense Dialog finalizes hit/miss and rolls damage on a hit; the card separately offers Apply Damage and delta-based Undo (see §10.8).
- `buildAttackCard()` chat card, mirroring `buildSaveCard()`'s precompiled-Handlebars pattern
- Story J: typed damage components via a new `$typed(damageType, formula)` formula function — a weapon/AE can express multiple typed damage components (e.g. a flaming longsword's slashing base + fire bonus), displayed consistently across the weapon sheet, attack action editor, and damage roll. No DR/resistance mechanic attached yet — that lands in alpha alongside the Black Dragon's build (see Story J below for the rescope).
- New `Ammo` item type + equippable Quiver support; projectile actions consume Ammo, while thrown attacks consume the thrown item itself (Story T)
- Stories O/G/Q/R: reusable bonus rounds, AoO detection and public opt-in, threat geometry and highlighting, and flanking (§10.10)
- Token HUD bottom row (new, alongside Foundry's existing left/right HUD columns): **Weapon Attacks**, **Combat Maneuvers**, and **AoO Attacks** controls, each expanding a list on click the same way the existing Movement Action control does. AoO Attacks lists actions whose `canBeUsedAsAoO` flag is true. Trip and other maneuvers remain alpha.3 work.

### Scope boundaries — deliberately excluded
| Feature | Deferred to |
|---------|-------------|
| Automated/progressive full-attack UX (auto-suggested iterative sequence, stop/continue flow) | alpha.3 |
| Trip and other combat maneuvers (including grapple and bull rush) | alpha.3 |
| Surprise-round rules and marshal abilities | Future phases; Story O designs bonus-round sequencing for reuse, but does not implement these features |
| Feats/abilities that grant generic attack overrides (e.g. Cleave-style free attacks) — `useAction()` reserves a `free: true` bypass for this, but no trigger-scanning system is built since no Feat item type exists yet | alpha.3 |
| Author-added custom weapon actions (`CustomWeaponAction`, weapon sheet "New Action" button) | alpha.3 |
| GM manual AoO override UX (veto/force controls) — explore-at-phase-start once real play surfaces what's needed | alpha.3 |
| Precision damage (Sneak Attack/Skirmish/Sudden Strike) eligibility system, and any GM override for it | alpha.3 |
| Spell attacks | alpha.11 |

---

## §10.1 CombatantSrd35e & Action Economy

### Why flags, not a system model

Verified against the bundled Foundry v14 type defs (`types/foundry/common/documents/combatant.d.mts`): `CombatantSchema` has only `actorId`/`tokenId`/`sceneId`/`name`/`img`/`initiative`/`hidden`/`defeated`/`flags` — no `type`, no `system` `TypeDataField`. Combatant cannot host a `TypeDataModel` in this Foundry version. Per-round action economy lives in `flags.srd35e.actionEconomy`, read/written through a plain-function module — matching the convention already established by `movementBudget.mts`/`movementActionGating.mts` (exported functions operating on a passed-in document), not a stateful wrapper class.

### Action economy shape

```typescript
// src/documents/combat/combatant/combatantActionEconomy.mts
interface CombatantActionEconomy {
  actions: { standard: boolean; move: boolean; aoo: number };
  bab: { main: number; off: number };
  used: { standard: boolean; move: boolean; standardAttackUsed: boolean; movedAfterAttack: boolean; chargedThisTurn: boolean };
}

function getActionEconomy(combatant: CombatantSrd35e): CombatantActionEconomy { /* reads flags.srd35e.actionEconomy, applies defaults */ }
async function resetActionEconomy(combatant: CombatantSrd35e, actor: ActorSrd35e): Promise<void> {
  // Refill both hands to actor.system.attributes.bab.total, aoo to actor.system.aooCount,
  // reset actions.standard/move to true, clear all `used` flags
}
async function spendStandardAction(combatant: CombatantSrd35e): Promise<void> { /* actions.standard = false, used.standard = true */ }
async function spendMoveAction(combatant: CombatantSrd35e): Promise<void> { /* actions.move = false, used.move = true */ }
async function spendHandBab(combatant: CombatantSrd35e, hand: 'main' | 'off' | 'both', amount: number): Promise<void> { /* hand === 'both': subtract amount from both bab.main and bab.off (each floored at 0); else bab[hand] -= amount, floor 0 */ }
async function spendAoO(combatant: CombatantSrd35e): Promise<void> { /* actions.aoo -= 1, floor 0 */ }
async function markMovedAfterAttack(combatant: CombatantSrd35e): Promise<void> { /* used.movedAfterAttack = true */ }
// Set by `_onUpdateMovement()` (§10.6) once a `charge` movement action completes. Read directly by
// `executeAction()` to auto-check the Charge toggle; consumed by `useAction()` right after that
// attack resolves (calls `markMovedAfterAttack()` to enforce SRD's "only a single melee attack" charge
// restriction) — never cleared independently, since `resetActionEconomy()` wipes all `used` flags at
// the combatant's next turn anyway.
async function markChargedThisTurn(combatant: CombatantSrd35e): Promise<void> { /* used.chargedThisTurn = true */ }
// Inverse of spendMoveAction/spendStandardAction — powers the Move Action card's Undo button (§10.6). Does not
// touch `used.movedAfterAttack`; refunding a move doesn't retroactively un-provoke or re-enable spent attacks.
async function refundMoveAction(combatant: CombatantSrd35e): Promise<void> { /* actions.move = true, used.move = false */ }
async function refundStandardAction(combatant: CombatantSrd35e): Promise<void> { /* actions.standard = true, used.standard = false */ }
// Inverse of spendHandBab — powers the Resolution card's Undo button (§10.7): undoing a hit refunds the
// attacker's standard action *and* the BAB spent from the acting hand(s) in the same click as the damage reversal.
async function refundHandBab(combatant: CombatantSrd35e, hand: 'main' | 'off' | 'both', amount: number): Promise<void> { /* hand === 'both': refund amount to both bab.main and bab.off; else bab[hand] += amount — capped at actor.system.attributes.bab.total */ }
function canUseHandAttack(combatant: CombatantSrd35e, hand: 'main' | 'off' | 'both'): boolean {
  const econ = getActionEconomy(combatant);
  if (econ.used.movedAfterAttack) return false;
  if (econ.actions.standard) return true;
  // Two-handed wielding needs BAB remaining in *both* pools — spendHandBab()'s 'both' case draws from both at once.
  return hand === 'both'
    ? (econ.bab.main > 0 && econ.bab.off > 0)
    : econ.bab[hand] > 0;
}
```

### CombatantSrd35e class

```typescript
// src/documents/combat/combatant/CombatantSrd35e.mts
class CombatantSrd35e extends foundry.documents.BaseCombatant {
  /** Convenience accessor — delegates to combatantActionEconomy.mts, does not own the state. */
  get actionEconomy(): CombatantActionEconomy {
    return getActionEconomy(this);
  }
}
```

Register: `CONFIG.Combatant.documentClass = CombatantSrd35e`

### CombatSrd35e — `_onStartRound()`/`_onStartTurn()` overrides, not `_onUpdate()`

Foundry v14's actual client-side `Combat` class (`client/documents/combat.mjs`, verified against the bundled game install — **not** `types/foundry/client/documents/combat.d.mts`, which is stale here: it declares `_onEndTurn(combatant)`/`_onEndRound()`/`_onStartRound()`/`_onStartTurn(combatant)` with **no `context` parameter at all**, even though the sibling `_clearMovementHistoryOnStartTurn(combatant, context)` two members later in the same file *does* type it — the runtime source unambiguously calls all four with a `context: CombatRoundEventContext | CombatTurnEventContext` argument) already ships dedicated, granular lifecycle hooks for exactly this need: `_onEnter`/`_onExit` (combatant added/removed from the encounter), and — driven by an internal `_manageTurnEvents()` → `#triggerTurnEvents()` interval-walk that runs once the triggering Combat update completes — `_onEndTurn(combatant, context)`, `_onEndRound(context)`, `_onStartRound(context)`, `_onStartTurn(combatant, context)`, invoked in that exact order for **every round/turn boundary actually crossed**, even when a single `.update()` jumps several rounds/turns at once (a GM manually reordering combatants, or skipping several defeated combatants in one step). All four already execute GM-gated internally (`if (game.user.isActiveGM)`, inside `#triggerTurnEvents()`'s caller) — no manual `userId`/`game.user.isActiveGM` check needed in the override. This is strictly more precise than a global `Hooks.on('updateCombat', ...)` or a blunt `_onUpdate()` diff of round/turn fields, and it's also more *correct*: an `_onUpdate()` diff only ever sees the update's final round/turn values, so it silently skips every intermediate boundary crossed during a multi-step jump — `_onStartRound`/`_onStartTurn` fire once per boundary regardless.

```typescript
// src/documents/combat/CombatSrd35e.mts
class CombatSrd35e extends foundry.documents.Combat {
  protected override async _onStartRound(context: CombatRoundEventContext): Promise<void> {
    await super._onStartRound(context);
    if (context.round !== 1) return; // only combat's actual first round applies Flat-Footed (Story A)
    for (const combatant of this.combatants) {
      void (combatant.actor as ActorSrd35e | undefined)?.toggleStatusEffect(FLAT_FOOTED_CONDITION_ID, { active: true });
    }
  }

  protected override async _onStartTurn(combatant: Combatant, context: CombatTurnEventContext): Promise<void> {
    await super._onStartTurn(combatant, context);
    const actor = combatant.actor as ActorSrd35e | undefined;
    if (actor) await resetActionEconomy(combatant as CombatantSrd35e, actor);
  }
}
```

Register: `CONFIG.Combat.documentClass = CombatSrd35e`. Since the repo's bundled `.d.mts` doesn't declare the `context` parameter on `_onStartRound`/`_onStartTurn`, implementing this needs a small local type augmentation first (patch `types/foundry/client/documents/combat.d.mts` or add an ambient override) — a Story A prep note, not a separate story.

### Action consumption

The execution engine and the movement integration (§10.6) both consume actions through the module functions above (`spendStandardAction()`, `spendHandBab()`, etc.) rather than raw `.update()` calls — keeps the flag shape encapsulated in one place.

---

## §10.2 Initiative & Combat Tracker

### system.init schema cleanup: drop the `.total` wrapper

`system.init` is currently a `SchemaField` with a single `total` child (`CreatureSystemModel.mts`) purely because it was modeled after saves/AC before anyone needed anything else on it. Since initiative has no other subfields (no separate base/modifiers breakdown stored on the actor — situational bonuses are transient dialog input, not persisted), flatten it to a plain derived number field: `system.init` directly, dropping `.total`. Touches `CreatureSystemModel.mts`/`CreatureSystemData.mts` (schema), `CombatAttributes.vue` (`field-path="system.init.total"` → `"system.init"`), and this section's own `rollInitiative()` below.

### Situational modifier becomes a formula input (retroactive to rollSave)

The D20 roll dialog's situational-modifier field (`D20RollDialogConfig.mts`/`D20RollDialogApp.vue`) is currently a plain `<input type="number">`. Since `rollInitiative()` reuses this same dialog, and initiative situational bonuses (e.g. a feat granting `+2 initiative`) are exactly the kind of thing FormulaFamiliar should express, the dialog is upgraded to accept a formula instead of a raw number — **and this upgrade is retroactive**: `rollSave()` (already shipped, Phase 7) gets it for free since it shares the same dialog component.

Only the **Self** context (the rolling actor) is available for poc.10 — no `#target`/`#item`, since a save/initiative roll has neither. Once attack-triggered saves exist (later phases), those dialogs will extend the context list.

- `D20RollDialogData.situationalModifier` changes from `number` to a formula string (raw, unresolved)
- The dialog isn't a document sheet and doesn't need to fake one — following the same convention as the death-threshold formula setting (`FormulaSettingsGroup.vue` / `resolveDeathThresholdValue()`), it calls `buildDocumentFamiliar(actor)` directly to build the `FamiliarSchema` fed straight into `FamiliarOverlayInput.vue`. No document-sheet store, `buildRowContext()`-style faking, or `registerGlobally: false` trick — those solve a different problem (a full sheet's mask/permission/view-mode-aware editing surface) that this standalone dialog doesn't need
- On roll, the formula resolves via `FormulaData.resolveSource()`/`FormulaResolver.resolveFormula()` against `{ self: actor }` into a literal number before being handed to `buildD20Formula()`
- `D20RollDialogResult.situationalModifier` stays a resolved `number` — only the dialog's *input* becomes formula-capable; the roll formula assembly (`buildD20Formula()`) is unaffected

### Custom rollInitiative()

There is no `getRollData()`/`@attr` bridge in this codebase (a deliberate, permanent design choice — see `docs/migration-plan/post-release/WISHLIST.md`), so `CONFIG.Combat.initiative.formula = '1d20 + @attributes.init.total'` cannot work. Initiative instead gets its own roll method mirroring `Creature.rollSave()`'s pipeline:

```typescript
// Creature.mts (outline; the combat tracker passes combatant.token)
async rollInitiativeCheck(options: { token?: TokenDocumentSrd35e | null } = {}): Promise<void> {
  const token = options.token ?? this.token;
  const combatant = game.combat?.combatants.find(candidate => token
    ? candidate.token?.uuid === token.uuid
    : candidate.actor?.uuid === this.uuid);
  const total = this.system.init; // already a derived field (system.init, no .total wrapper)
  const roll = await D20RollDialogConfig.roll(/* formula built from total, situational modifiers */);
  await buildInitiativeCard(this, roll); // sibling of buildSaveCard(), see §10.8
  await combatant?.update({ initiative: roll.total });
}
```

This bypasses Foundry's built-in formula evaluation entirely — `combatant.update({ initiative })` sets the value directly once the dialog+roll+card pipeline completes.

Resolve the original combatant before opening the dialog, using the acting token's UUID. Only tokenless sheet rolls fall back to the exact actor UUID: linked and unlinked copies share an actor ID, so actor-ID matching can update the wrong tracker row.

### Combat tracker action pips

The default `CombatTracker` template is extended to show action state for each combatant row, read from `combatant.actionEconomy` (flags, §10.1) rather than `system.actions`:

- **S** (swords icon) — standard action remaining; greyed when `actionEconomy.actions.standard === false`
- **M** (boot icon) — move action remaining; greyed when `actionEconomy.actions.move === false`
- **AoO count** — numeric badge showing `actionEconomy.actions.aoo`

Implementation (confirmed — Spike 2, §10.14): Subclass `CombatTracker` cleanly, no DOM-injection fallback needed. `CombatTracker` is a real `HandlebarsApplicationMixin`/ApplicationV2 class (verified against the bundled v14.365 client source) with dedicated per-row and per-part extension points: override `_prepareTurnContext(combat, combatant, index)` (call `super._prepareTurnContext()`, then merge `getActionEconomy(combatant)`'s pip/AoO data onto the returned `turn` object) and override `static PARTS` to point `tracker.template` at a system-owned copy of `templates/sidebar/tabs/combat/tracker.hbs` (core's actual per-row markup, confirmed against the bundled template) with pip markup added, reading the merged `turn.actionEconomy`. Register: `CONFIG.ui.combat = CombatTrackerSrd35e` (`CONFIG.ui.combat: ConstructorOf<CombatTracker>` is a real, documented registration point).

> The "provokes" caution badge (§10.10) is a **separate** UI element on the movement-action HUD selector, not the combat tracker — don't conflate the two.

---

## §10.3 ActionDataModel — First Cut

Actions are **embedded DataModel instances** within an item's system data — not separate Foundry Documents.

> **Weapon-only, by design.** D35E's `attack`/`full-attack` item types are dropped entirely (`docs/migration-plan/release/phase-06-content-migration.md` line 126; `docs/architecture/property-maps/PropertyMap-Metaphysical.md` §"No attack/full-attack item types"). `ActionDataModel` is **only** embeddable on `Weapon.system.actions[]` for poc.10 — it cannot be created as a standalone item or attached to any other item type. This is the direct replacement for D35E's weapon-sheet "create an attack for this weapon" workflow: instead of authoring a separate `attack` item linked back to the weapon, the action lives embedded on the weapon itself (see "Embedding actions in WeaponSystemModel" and §10.4 below). Non-weapon attacks (natural attacks/bite/claw, unarmed strike, grapple) are a **separate, actor-level** concern intentionally out of scope here — tracked in `docs/migration-plan/alpha/phase-05-natural-attacks.md` (natural attacks) and alpha.3's combat-maneuver work (unarmed strike/grapple defaults); `phase-05-natural-attacks.md`'s own `AttackSystemModel` sketch predates the "drop attack item type" decision and should be reconciled to reuse `ActionDataModel` (embedded on the actor or a natural-attack-only item) rather than inventing a parallel attack-item type when that phase is next revised.

### ActionDataModel schema

```typescript
// src/documents/items/physical/weapon/data/ActionDataModel.mts — co-located with Weapon for now;
// promote to a shared location if/when alpha.3+ needs actions on non-weapon items
class ActionDataModel extends foundry.abstract.DataModel {
  static defineSchema() {
    return {
      id: new foundry.data.fields.StringField({ required: true, blank: false }),
      name: new foundry.data.fields.StringField({ required: true, blank: false }),
      type: new foundry.data.fields.StringField({
        // poc.10: attack only (melee and ranged/thrown both use 'attack', distinguished by the `range` block, §10.9)
        choices: ['attack'],
        initial: 'attack',
      }),
      activation: new foundry.data.fields.StringField({
        // poc.10: standard/move. Manual full attack repeats the same standard action's hand-BAB pool — no new activation value needed.
        choices: ['standard', 'move'],
        initial: 'standard',
      }),
      // No `hand` field, no `defaultSlotId` field — both were considered and dropped. Which BAB pool
      // an attack draws from, and which hand a `requiresEquipped: false` action uses when unequipped,
      // are both determined live at execution time rather than authored per-action (see below).
      requiresEquipped: new foundry.data.fields.BooleanField({ initial: true }),
      // Ranged/thrown actions default true when used while within an enemy's reach — see §10.10.
      provokes: new foundry.data.fields.BooleanField({ initial: false }),
      // Hard cap on simultaneous targets. Every poc.10 action (melee, ranged, thrown) is a single-target
      // weapon attack, so this always defaults to (and stays) 1 — a single attack action only ever
      // targets one creature per SRD. Not yet raised by anything, but exists so a future AOE/spell-style
      // action type (alpha.11+) can opt into more than one without a schema migration.
      maxTargets: new foundry.data.fields.NumberField({ initial: 1, integer: true, min: 1 }),

      // Attack check (used when type === 'attack')
      check: new foundry.data.fields.SchemaField({
        formula: new FormulaField({
          label: 'SRD35E.ACTION.checkFormula',
          // Default: "1d20 + #self.attributes.bab.total + #self.abilities.str.mod"
        }),
        against: new foundry.data.fields.StringField({
          choices: ['armorClass', 'touchAc', 'flatFootedAc'],
          initial: 'armorClass',
        }),
      }, { required: false, nullable: true, initial: null }),

      // Damage roll (triggered on hit via chain)
      damage: new foundry.data.fields.SchemaField({
        formula: new FormulaField({
          label: 'SRD35E.ACTION.damageFormula',
          // Default filled from weapon's damage die + #self.abilities.str.mod
        }),
        type: new foundry.data.fields.StringField({
          label: 'SRD35E.ACTION.damageType',
        }),
        critRange: new foundry.data.fields.NumberField({ initial: 20, integer: true }),
        critMultiplier: new foundry.data.fields.NumberField({ initial: 2, integer: true }),
      }, { required: false, nullable: true, initial: null }),

      // Range/ammo block — present only on ranged/thrown actions, see §10.9
      range: new foundry.data.fields.SchemaField({
        increment: new foundry.data.fields.NumberField({ integer: true }),
        ammoType: new foundry.data.fields.StringField(), // matches an Ammo item's ammoType, or null for self-consuming thrown weapons
      }, { required: false, nullable: true, initial: null }),

      // Execution chain: what to trigger after this action resolves
      chain: new foundry.data.fields.ArrayField(
        new foundry.data.fields.EmbeddedDataField(ActionChainLinkModel)
      ),
    };
  }
}

class ActionChainLinkModel extends foundry.abstract.DataModel {
  static defineSchema() {
    return {
      trigger: new foundry.data.fields.StringField({
        choices: ['onSuccess', 'onFailure', 'onCrit', 'onFumble', 'always'],
      }),
      actionId: new foundry.data.fields.StringField(),
      description: new foundry.data.fields.StringField(),
    };
  }
}
```

**Public interface: `executeAction()`.** `ActionDataModel` also declares a public instance method, `executeAction(context: UseActionContext, targetIds: string[]): Promise<ActionResult>` — the *only* entry point the execution engine (`useAction()`, §10.7) calls to run an action; it never invokes attack-specific logic directly. See "ActionDataModel#executeAction()" in §10.7 for the poc.10 implementation, shared unchanged by all four weapon-attack subtypes below — this is also the hook alpha.3+ action types (skill checks, spells, combat maneuvers) are expected to override.

`requiresEquipped` lives on the **action**, not the weapon — a dagger has a melee "Attack" action (`requiresEquipped: true`) and a "Throw" action that may independently be flagged `requiresEquipped: false`, since a thrown dagger can be attacked with straight from a harness/sheath without ever occupying a hand slot.

**No stored `defaultSlotId`.** Which hand an attack action draws from is a **dialog-time choice for every action**, not authored per-action and not gated on `requiresEquipped`: the Attack Roll Dialog (§10.7) always shows a Hand select (Main / Off), pre-filled by auto-detection (the main hand, unless the weapon is already expressly equipped in the off-hand slot, in which case that becomes the default) but always user-overridable — the same "auto-detect, always shown as an override" shape as Wield Mode (§10.7). One additional constraint, enforced in `executeAction()`:
- **A free hand is required to throw a `requiresEquipped: false` action** — the selected hand's equip slot must be empty (or already occupied by the weapon actually being thrown) at the moment of the attack; a hand with a different weapon already equipped can't also throw something.

**Using a `requiresEquipped: false` action never costs an equip action.** That's the entire point of the flag — attacking with it doesn't touch `equippedSlotIds` at all, so there's no equip/unequip event for the existing mid-combat equip-cost listener (`itemEquipped`/`itemUnequipped`, `src/documents/items/physical/equippableItem/events/equipped.mts` → `spendMoveAction()` while `game.combat?.started`, unchanged from today) to react to. That listener still spends a move action for a genuine equip-state change — explicitly equipping/unequipping a weapon via the sheet or HUD mid-combat — it just never fires as a side effect of using a `requiresEquipped: false` action, since using one is not an equip-state change.

### Two-weapon fighting penalty (computed, not stored)

Not a schema field — computed at execution time by inspecting whatever weapon currently occupies the actor's **off-hand** slot, regardless of which hand is actually attacking. Baseline SRD penalty (no feat awareness yet): **-6 primary-hand / -10 off-hand**, reduced to **-4/-8** on **both** hands' attacks when the off-hand's equipped weapon has `weaponSubtype === LIGHT_WEAPON` — a Light main-hand weapon paired with a non-Light off-hand weapon gets *no additional* reduction, matching the SRD rule that only the *off-hand* weapon's lightness matters, not the attacking hand's. Feat-driven refinements (Two-Weapon Fighting, Improved/Greater TWF) land later, once a Feat item type exists to configure them.

### Wield mode & STR bonus scaling (computed, not stored)

Also not a schema field — like the TWF penalty above, a weapon's STR damage contribution depends on *how it's currently wielded*, which can change attack-to-attack as equip slots are swapped mid-combat, so it's derived at execution time rather than baked into the action's stored `damage.formula`. Three wield modes, mirroring D35E's own Attack dialog dropdown:

| Wield mode | STR bonus | Detection |
|---|---|---|
| Primary Hand | Full `#self.abilities.str.mod` | Weapon's `equippedSlotIds` occupies only the main-hand slot (or only the off-hand slot with nothing wielded in the other hand, or is the hand selected in the Attack Roll Dialog for a `requiresEquipped: false` action) |
| Off-Hand | Half, rounded down: `$floor(#self.abilities.str.mod / 2)` | Weapon's `equippedSlotIds` occupies only the off-hand slot **and** a different weapon currently occupies the main-hand slot (a genuine two-weapon-fighting pair) |
| Two-Handed | 1.5×, rounded down: `$floor(#self.abilities.str.mod * 1.5)` | Weapon's `equippedSlotIds` occupies **both** the main-hand and off-hand slots simultaneously |

`detectWieldMode(actor, item)` (`src/documents/actors/baseActor/ActorSrd35e.mts`, called from `ActionDataModel#executeAction()`) computes this fresh from the weapon's **current** `equippedSlotIds` at attack time. This same detection also decides which per-hand BAB pool(s) the attack draws from (§10.1) — there is no separately-stored `hand` field on the action at all: Primary Hand and Off-Hand each map straight to that slot's own pool (`main`/`off`), and Two-Handed (occupying both slots) spends from **both** pools simultaneously via `spendHandBab(combatant, 'both', amount)`, which already supports a `'both'` hand value.

**`$floor`/`$ceiling`/`$round`/`$absolute` — new FormulaFamiliar aliases, evaluated locally whenever possible; `$`-stripped Math-proxy syntax kept only as a fallback.** Foundry's `Roll` grammar does accept arbitrary `name(args)` function-call syntax generically — `parser.mjs`'s `_onFunctionTerm()` records whatever function name was matched, with no allowlist — and resolves the callee at evaluation time via `FunctionTerm.function` (`client/dice/terms/function.mjs`): `CONFIG.Dice.functions[this.fn] ?? Math[this.fn]`. So bare `floor(x)`/`ceil(x)`/`round(x)`/`abs(x)` genuinely work today, confirmed against the bundled v14.365 client source (not the possibly-stale `.d.mts`). But this exact class was previously named `MathTerm` and later renamed to `FunctionTerm` — `Roll.fromData()` still remaps a serialized `class: "MathTerm"` to `"FunctionTerm"` for backwards compatibility — real precedent for Foundry reshuffling this mechanism release to release. Leaning on it as the *only* evaluation path is a bet on API stability this system doesn't need to make.

So these four aliases evaluate their own argument locally whenever they safely can, and only fall back to emitting Foundry's Math-proxy call when they truly can't:

- Resolve the inner argument the same way as before (`#self.x` tokens become literals; dice-term syntax like `1d6` passes through unresolved, since it can't be evaluated without actually rolling)
- If the resolved argument is already a plain finite number — no dice-term syntax left in it — compute the result immediately with plain JS (`Math.floor`/`Math.ceil`/`Math.round`/`Math.abs`) and emit that literal number, exactly like `$fromFeet`/`$fromKg` already do. This is the path every current use in this doc takes: `#self.abilities.str.mod` always resolves to a plain number, so `$floor(#self.abilities.str.mod / 2)` resolves straight to a literal (e.g. `1`) and never touches Foundry's Math proxy at all
- Only when the resolved argument still contains real dice-term syntax that can't be evaluated without rolling (e.g. `$ceiling(1d6 / 2)`) does it fall back to re-emitting the bare, `$`-stripped call (`ceil(1d6 / 2)`) for Foundry's `Roll`/`FunctionTerm` to evaluate once the dice exist — the same mechanism above, now demoted to a hedge for the one case that genuinely can't be precomputed, not the primary path
- `$ceiling` strips to `ceil` and `$absolute` strips to `abs` (Foundry's actual `Math.ceil`/`Math.abs` method names); `$floor`/`$round` pass straight through unchanged since those names already match
- New `FunctionName` entries (`floor`, `ceiling`, `round`, `absolute`), single-argument, same tier/file as the existing array and unit-conversion functions
- Only meaningful for `string`-typed `FormulaField`s destined for a `Roll` (`check.formula`/`damage.formula`) — the system's own hand-rolled `evaluateBooleanExpression()` grammar (used for `boolean`-typed formula fields) has no function-call syntax at all, so a `$floor`/`$ceiling`/`$round`/`$absolute` inside a boolean-typed field would strip down to a bare `floor(...)`/`abs(...)` call that grammar can't parse — not a concern for STR scaling (a `string`-typed damage formula), but worth flagging as a boundary if these aliases get reused elsewhere later

`getWieldModeStrTerm(wieldMode)` builds the appropriate fragment (` + #self.abilities.str.mod`, ` + $floor(#self.abilities.str.mod / 2)`, or ` + $floor(#self.abilities.str.mod * 1.5)`) and is appended to the resolved damage formula the same way the TWF penalty and `damageBonus` are already appended — see `ActionDataModel#executeAction()` in §10.7. Because the STR term is always computed fresh from the current wield mode, the seeded `damage.formula` (§10.4) never bakes a flat STR mod into the stored weapon action.

### Actions are real, stored, system-managed entries — `WeaponSystemModel.actions`

Default actions are **not** computed fresh every prep cycle and never baked into a `getContributedActorChanges()` value literal — an earlier draft of this section explored that and was reverted. Instead `WeaponSystemModel.actions` is a genuine `ArrayField` of `TypedSchemaField`-discriminated `ActionDataModel` subtypes, seeded automatically and kept in sync with the weapon's classification fields, mirroring the existing `isMasterwork`/`syncMasterworkAeState()` pattern (`src/documents/activeEffects/material/logic/masterworkAe.mts`) that already does exactly this shape of "derived boolean + auto-create/auto-delete a real child entity" for Masterwork material.

**Melee vs. projectile is driven by `weaponSubtype`, not `rangeIncrement`.** `weaponSubtype` (`WEAPON_SUBTYPES`, `src/documents/items/physical/weapon/data/constants.mts`) includes `twoHandedRanged` alongside `unarmed`/`light`/`oneHanded`/`twoHanded`/`ranged` — a deliberate non-RAW addition purely to distinguish weapons that require both hands to use at range (longbow, heavy crossbow) from one-handed ranged weapons (hand crossbow, sling). `weaponSubtype === 'ranged' || weaponSubtype === 'twoHandedRanged'` currently seeds a `ProjectileAttack`; other subtypes seed a `MeleeWeaponAttack`. Sync creates each missing desired top-level action with its own scalar `type`, preserving the desired-types list so future ranged classifications can request multiple distinct actions.

**Projectile and thrown attacks are separate ranged leaves.** Story F supersedes the earlier implementation's thrown-property-on-ranged approach. `RangedWeaponAttack` is now the shared abstract parent; `ProjectileAttack` is the current concrete ranged implementation. Story F owns projectile and shared/generic ranged behavior; Story T owns the dedicated thrown subtype, its seeding rules, and the generic Throw action. Thrown registration, authoring choices, and the HUD icon are disabled/commented out until Story T implements them; mapping `thrown_attack` to `ProjectileAttack` is invalid because the registered key must match the leaf schema's accepted `type`.

**Auto-create/auto-delete mechanics** (new module, sibling of `masterworkAe.mts`: `src/documents/items/physical/weapon/logic/weaponActionSync.mts`):

- Every `ActionDataModel` entry carries `isSystemCreated: boolean` (initial `true` on auto-created entries). The moment a user edits any field on a system-created entry, it flips to `false` and becomes permanent — never auto-deleted, never auto-merged (see §10.4), mirroring how a custom Masterwork AE is never deleted, only disabled.
- Switching `weaponSubtype` between the ranged-group and everything else: create the now-applicable subtype's entry if none exists; delete the now-inapplicable subtype's entry **only if `isSystemCreated === true`** (a user-edited one is left in place, orphaned but intact, same as a custom Masterwork AE surviving `isMasterwork` toggling off).
- Thrown action creation/deletion is not active in the current implementation; its independent sync behavior belongs to the thrown follow-up.
- This sync runs from the same lifecycle point `syncMasterworkAeState()` does today (an item update hook reacting to the relevant field's change), not from `prepareDerivedData()` — it performs real array-mutating updates, which prep-time derivation must never do.

**No Actor-Proxy-style dispatch needed.** `ActorProxySrd35e`'s `Proxy`/`construct` trap exists because `Actor`/`Item` are full `foundry.abstract.Document` subclasses registered via `CONFIG.srd35e.actor.documentClasses` — Foundry's core constructor has no built-in way to pick a system-specific subclass per `type`, hence the manual trick. `ActionDataModel` subtypes are not separate embedded Documents (no independent collection, no `system.json` type registration) — they're entries in a `TypedSchemaField`, which **already** dispatches to the correct `DataModel` subclass per entry based on its own `type` key, natively, the same way Foundry core's own `Region.shapes: ArrayField<TypedSchemaField<typeof BaseShapeData.TYPES>>` gives every shape entry (`rectangle`/`circle`/`polygon`/`ellipse`) its own subclass with type-specific behavior. The current registration is `TypedSchemaField({ melee_weapon_attack: MeleeWeaponAttack, projectile_attack: ProjectileAttack })`; neither the abstract ranged parent nor an unimplemented thrown leaf is registered. (`custom: CustomWeaponAction` is deferred to alpha.3 — see Scope boundaries above.)

**Scope for poc.10.** Only `Weapon` gets a native `actions` collection with `*WeaponAttack` subtypes. The general "any item/actor can grant actions" architecture (already sketched, unimplemented, in `PropertyMap-Physical.md`'s `ConsumableSystemModel.actionSnapshot`) arrives later via the Enhancements system, which will deliver actions through AE contributions rather than giving every item type its own native `actions` collection — a different mechanism, out of scope here. `*WeaponAttack` subtypes remain weapon-exclusive by design.

### Actions tab on the weapon sheet — system-managed actions only to start

`WeaponSystemModel.actions` currently holds auto-managed `MeleeWeaponAttack`/`ProjectileAttack` entries — each a normal editable row, distinguished only by a small badge/icon while `isSystemCreated === true` (informational — editing it is exactly how it becomes permanent). Follows the existing `FormGroupSection`/`FormGroup` patterns for field permissions and view-mode awareness. Projectile/ranged action-editor completion belongs to Story F; the separate thrown implementation belongs to Story T. No custom-action authoring this phase (`CustomWeaponAction`, alpha.3).

**Action-array mutation safety**: the weapon sheet store serializes additions, deletions, field edits, and chain mutations, reading current source actions when each queued authoring operation starts. Whole-array saves are built from authored source data, never prepared action values, so unrelated ActiveEffect adjustments cannot be baked into source and applied again after a save. Field-update callbacks receive the current source action by stable ID rather than a prepared model or pre-save snapshot. Queued trigger edits reject links that no longer exist, so deleting a child cannot be undone by a stale edit. Deleting an action branch removes item-targeted literal ActiveEffect change keys for deleted numeric indices and remaps surviving `system.actions.<index>.*` keys. Effect-change updates and array compaction persist in one weapon update; unrelated changes and effects are retained, including effects whose changes become empty. Failed saves do not block subsequent queued operations. This queue coordinates mutations within one store, not across clients.

**Ammunition authoring**: the requirement checkbox, conditional selector, and selected ammunition options use view-aware reads at the action's current numeric data path. Edit mode requests authored source values while retaining player masks; Play/True use the shared view-aware display behavior. Only the resolved visible selection is added to the ammunition-name options. Both fields queue writes by stable action ID: masked non-GM writes use the shared view-aware updater at the numeric path resolved when the queued operation starts, preserving real action data and updating the player mask. Normal edits retain stable-ID source updates. Field permission controls retain stable action-ID paths.

### FormulaFamiliar contexts

The `check.formula` and `damage.formula` fields declare the following FormulaFamiliar contexts:

```typescript
const actionFormulaContexts: FormulaContext[] = [
  {
    contextName: 'Actor',
    resolvePath: 'parent.parent',   // ActionDataModel → Item → Actor
    documentType: 'Actor',
    aliases: ['self'],
    // Exposes: #self.abilities.str.mod, #self.attributes.bab.total, etc.
  },
  {
    contextName: 'Item',
    resolvePath: 'parent',
    documentType: 'Item',
    aliases: ['item', 'weapon'],
    // Exposes: #item.enhancement, #item.damage, etc.
  },
  {
    contextName: 'Target',
    resolvePath: 'runtime',         // Resolved at execution time
    documentType: 'Actor',
    aliases: [],
    // Exposes: #target.defense.armorClass, #target.defense.touchAC, etc.
  },
];
```

### Embedding actions in WeaponSystemModel

```typescript
// In WeaponSystemModel.defineSchema()
actions: new foundry.data.fields.ArrayField(
  new foundry.data.fields.TypedSchemaField({
    melee: MeleeWeaponAttack,
    ranged: RangedWeaponAttack,
    thrown: ThrownWeaponAttack,
  }),
  { label: 'SRD35E.ITEM.actions' }
),
```

`TypedSchemaField` is a real, already-used-by-core primitive (`Region.shapes: ArrayField<TypedSchemaField<typeof BaseShapeData.TYPES>>`, `types/foundry/common/documents/region.d.mts`) — a discriminated union where each entry's own `type` key selects which subtype schema validates/casts it, auto-inserting the `type` field itself. Changing an existing entry's `type` after creation requires `ForcedReplacement`; the sync logic in §10.3 never needs this since it always deletes-and-recreates rather than mutating `type` in place.

---

## §10.4 Weapon Actions — Seeding, Sync, and Live Merge

### Seeding & sync are real mutations, not prep-cycle derivation

Unlike an earlier reverted draft ("computed fresh every prep cycle, never stored"), `MeleeWeaponAttack`/`RangedWeaponAttack`/`ThrownWeaponAttack` entries are real, persisted `actions` array entries — auto-created/auto-deleted by `weaponActionSync.mts` (§10.3) in response to `weaponSubtype`/`properties` changes, not rebuilt on every `prepareDerivedData()` pass. This runs from an item-update hook (the same lifecycle point `syncMasterworkAeState()` reacts from today), since it performs a genuine array mutation — prep-time derivation must stay read-only.

A freshly auto-created entry seeds only what's structurally required to exist as a valid, visible row: `type`, `systemCreated: true`, a name-formula default (`#item.name (Melee)` / `#item.name (Thrown - #item.weaponDamage.rangeIncrement)`), `activation: 'standard'`, `requiresEquipped: true`. It does **not** snapshot `damageRoll`/`critRange`/etc. as literal values — those stay live-merged every prep cycle (below), the same anti-staleness goal the earlier "computed, never stored" draft was chasing, just achieved by merging onto a real stored entry instead of never storing one at all.

### Live merge happens during `applyActiveEffects`, via `getContributedActorChanges()` — not a separate collection-time step

**Current action index**: `creature.system.actions` is the authoritative discovery index. `ActionDataModel.createActionChange()` contributes item/action IDs, type, resolved name, image, top-level and AoO flags through the action-kind-agnostic `IAction` interface. Weapon actions extend it as `IWeaponAction` with their currently derived wielded hand; spell/skill actions do not need weapon-only metadata. Weapon projection excludes critically invalid actions, uncarried weapons, and unequipped weapons whose action requires equipping. HUD palettes and GM AoO eligibility checks read this index without resolving source items. Combat budgets still determine whether an indexed action can be spent now. Source items retain execution formulas and are resolved when the selected action executes.

`Weapon.getContributedActorChanges()` (the same no-backing-document contribution channel `EquippableItem`/`PhysicalItem` already use for equipped-status/carried-weight) stays the single mechanism for layering the weapon's live shared data onto its own stored actions, rather than introducing a second, parallel "merge at collection time" step. Reasoning: `system.attacks.actions` can be targeted by real AEs too (a future Keen/enhancement AE changing `critRange`/`damageType` on a specific action) — running the weapon's own contribution through the *same* stacking pipeline (`applyStackedActiveEffectChanges`) as any other AE-sourced change means both sources resolve through one consistent bonus-type-stacking pass, with `effectOverrides` history recorded for both, rather than a bespoke merge-order-dependent step that has to know how to interact with the stacking engine's results after the fact.

Concretely: the actor's prep step first does a **structural collection pass** — walk each weapon's `system.actions` entries and seed one corresponding stub per entry onto `system.attacks.actions` (`{ id, itemUuid, type, systemCreated }`, sourced 1:1 from the stored entry's own `_id`/`type`/`systemCreated`, nothing else). Then `Weapon.getContributedActorChanges()` contributes the live-computed fields (`check.formula`, `damage.formula`, `damage.critRange`, etc.) as targeted changes keyed to that specific action's path (`system.attacks.actions.<id>.damage.formula`, etc.), which flow through normal OVERRIDE-mode stacking resolution alongside anything else targeting that same path. **The merge only applies while `systemCreated === true`** — the moment a user edits the entry (flipping `systemCreated` to `false`), it exits the merge entirely and becomes fully author-owned from then on — never auto-overwritten again, matching the "editing it is how it becomes permanent" semantics from §10.3:

```typescript
// Weapon.mts — src/documents/items/physical/weapon/Weapon.mts
override getContributedActorChanges(phase: string): EffectChangeDataSrd35e[] {
  const changes = super.getContributedActorChanges(phase);
  if (phase !== FINAL_EFFECT_CHANGE_PHASE) return changes;

  const { damageRoll, damageType, critRange, critMultiplier, rangeIncrement, attackFormula, damageFormula, autoScaleDamage } = this.system.weaponDamage;
  const attackBonusTerm = attackFormula ? ` + ${attackFormula}` : '';
  const damageBonusTerm = damageFormula ? ` + ${damageFormula}` : '';
  const attackAbility = this.system.properties.has(WEAPON_PROPERTY_FINESSE) ? 'dex' : 'str';
  const damageRollTerm = autoScaleDamage
    ? scaleDamageDie(damageRoll || '1d4', this.system.designedForSize)
    : (damageRoll || '1d4');

  const actionChanges: EffectChangeDataSrd35e[] = [];
  // Only system-created, still-unedited entries get the live merge — a user-edited entry
  // has already detached itself (systemCreated flipped to false) and is read verbatim below.
  for (const action of this.system.actions.filter((a) => a.systemCreated)) {
    const base = `system.attacks.actions.${action._id}`;
    const isRangedOrThrown = action.type === 'ranged' || action.type === 'thrown';
    actionChanges.push(
      {
        key: `${base}.check.formula`,
        target: EFFECT_CHANGE_TARGET.ACTOR,
        type: SYSTEM_CHANGE_TYPE.OVERRIDE,
        phase,
        value: `1d20 + #self.attributes.bab.total + #self.abilities.${isRangedOrThrown ? 'dex' : attackAbility}.mod${attackBonusTerm}`,
      },
      {
        key: `${base}.damage.formula`,
        target: EFFECT_CHANGE_TARGET.ACTOR,
        type: SYSTEM_CHANGE_TYPE.OVERRIDE,
        phase,
        value: `${damageRollTerm}${damageBonusTerm}`,
      },
      {
        key: `${base}.damage.type`,
        target: EFFECT_CHANGE_TARGET.ACTOR,
        type: SYSTEM_CHANGE_TYPE.OVERRIDE,
        phase,
        value: damageType || 'bludgeoning',
      },
      {
        key: `${base}.damage.critRange`,
        target: EFFECT_CHANGE_TARGET.ACTOR,
        type: SYSTEM_CHANGE_TYPE.OVERRIDE,
        phase,
        value: critRange,
      },
      {
        key: `${base}.damage.critMultiplier`,
        target: EFFECT_CHANGE_TARGET.ACTOR,
        type: SYSTEM_CHANGE_TYPE.OVERRIDE,
        phase,
        value: critMultiplier || 2,
      },
    );
    if (isRangedOrThrown) {
      actionChanges.push({
        key: `${base}.range.increment`,
        target: EFFECT_CHANGE_TARGET.ACTOR,
        type: SYSTEM_CHANGE_TYPE.OVERRIDE,
        phase,
        value: rangeIncrement,
      });
    }
  }

  return [...changes, ...actionChanges];
}
```

`chain`/`activation`/`requiresEquipped`/`provokes` are **not** contributed here — those are authored, real fields living directly on the stored `ActionDataModel` entry (system-created entries seed sane defaults once at creation, per §10.4's seeding note above; editing any of them flips `systemCreated` to `false` just like editing a mechanical field would).

Any system-created entry that's already detached via a user edit is **not** looped over above — `system.attacks.actions.<id>` reads straight from `this.system.actions` verbatim for it, with no contributed-change layer at all (its own formula fields already reference the weapon's live data via FormulaFamiliar, e.g. `#item.weaponDamage.damageRoll`, so there's nothing mechanical left to merge).

> `chain` is read, not decorative — poc.10 only ever honors the **first** matching link (`chain[0]` whose `trigger` matches the outcome, e.g. `onSuccess`). `actionId: 'damage'` is a **sentinel**, not a real cross-action lookup: it tells the execution engine "resolve this same action's own embedded `.damage` block," since no second action is ever created for it to reference. Multi-link chains, non-`damage` sentinel values, and real ID-based hops to a different action are unsupported this phase — that's the alpha.3 upgrade this field is future-proofed for.

### Weapon Property flags (`system.properties`)

The legacy weapon sheet's "Weapon Properties" checkboxes (`srd35e.WEAPON.Property.*` localization keys already exist in `src/lang/en/weapons.json`) have no schema field on `WeaponSystemModel` itself. The current action-level properties cover the mechanics implemented so far. Weapon-based `trip` and the other listed properties (`blocking`, `brace`, `double`, `disarm`, `fragile`, `grapple`, `improvised`, `monk`, `performance`, `sunder`) remain future work, including alpha.3 combat maneuvers where applicable.

```typescript
// src/constants/weapons/weaponProperties.mts
const WEAPON_PROPERTY_FINESSE = 'finesse' as const;
const WEAPON_PROPERTY_REACH = 'reach' as const;
// Spiked chain (SRD) and homebrew weapons emulating it: still doubles SIZE_REACH like any other
// reach weapon, but also threatens adjacent squares instead of leaving the usual dead zone (below).
// Only meaningful in combination with WEAPON_PROPERTY_REACH — a no-op on a non-reach weapon.
const WEAPON_PROPERTY_THREATENS_ADJACENT = 'threatensAdjacent' as const;
const WEAPON_PROPERTY_THROWN = 'thrown' as const;
const WEAPON_PROPERTY_NON_LETHAL = 'nonLethal' as const;
const WEAPON_PROPERTY_NON_LETHAL_NO_PENALTY = 'nonLethalNoPenalty' as const;

// alpha.3 extends this array with the remaining 11 `srd35e.WEAPON.Property.*` keys once
// combat maneuvers need them — the SetField below just widens its `choices` at that point.
const WEAPON_PROPERTIES = [
  WEAPON_PROPERTY_FINESSE,
  WEAPON_PROPERTY_REACH,
  WEAPON_PROPERTY_THREATENS_ADJACENT,
  WEAPON_PROPERTY_THROWN,
  WEAPON_PROPERTY_NON_LETHAL,
  WEAPON_PROPERTY_NON_LETHAL_NO_PENALTY,
];
type WeaponProperty = (typeof WEAPON_PROPERTIES)[number];
```

`WeaponSystemModel` gets `properties: new foundry.data.fields.SetField(new foundry.data.fields.StringField({ choices: WEAPON_PROPERTIES }))`, exposed on the weapon sheet as a plain checkbox list (label per property from `srd35e.WEAPON.Property.<key>`). `item.system.properties` is a JS `Set<WeaponProperty>`, so `.has(WEAPON_PROPERTY_FINESSE)` etc. is how every mechanic below reads it.

**`finesse`** — read live every time `getContributedActorChanges()` builds the default melee action's `check.formula` ability term (`#self.abilities.dex.mod` instead of `#self.abilities.str.mod` when the property is set), the same way `damageType`/`critRange` are read live from `weaponDamage` above. Damage still uses STR (finesse only changes the attack-roll ability, never damage) and there's still no Feat-gating (Weapon Finesse doesn't exist as a real prerequisite check until a Feat item type exists) — same simplification already accepted for TWF feat refinements above. Because the default action is rebuilt fresh every prep cycle rather than seeded once, toggling `finesse` (or `damageType`, or anything else in `weaponDamage`) takes effect on the very next attack — no stale-formula gap to work around.

**`reach`** — read live in `executeAction()` (§10.7): when the acting weapon has this property, the attacker's `SIZE_REACH` entry is doubled for that attack's reach check, matching the SRD reach-weapon table's Medium-creature case (5 ft → 10 ft). **Matches SRD's adjacent-foe exclusion too**: a reach weapon can't be used against an adjacent foe, so `executeAction()` also rejects a target at the attacker's un-doubled `SIZE_REACH` distance — a "dead zone" at ordinary melee range, not just a floor-less "anything up to double reach" check.

**`threatensAdjacent`** — the SRD's spiked chain is the sole reach weapon exempt from that dead zone ("unlike most other weapons with reach, you can use a spiked chain to make attacks against adjacent foes"). Rather than hardcode a spiked-chain special case, this is a standalone weapon-property checkbox: any weapon with both `reach` and `threatensAdjacent` skips the adjacent-foe rejection entirely, so a homebrew weapon can emulate the spiked chain just by checking both boxes. It's a no-op without `reach` also set — there's no adjacent-foe dead zone to exempt from on an ordinary weapon. This doesn't model the SRD's "tall" vs. "long" creature reach-table split (`SIZE_REACH` itself doesn't track that distinction — same simplification boundary, not a new one).

**`nonLethal` / `nonLethalNoPenalty`** — per SRD nonlethal-damage rules: a weapon that normally deals nonlethal damage (a sap, etc.) can be used for lethal damage instead, and a normally-lethal weapon can be used to deal nonlethal damage instead, but switching either direction costs a −4 attack penalty unless the weapon is specifically exempt. `nonLethal` marks the weapon's *natural* damage type as nonlethal (pre-checks the Attack Roll Dialog's Non-lethal toggle — see §10.7's Attack Type table); `nonLethalNoPenalty` waives the −4 switch penalty for this weapon regardless of which direction the toggle ends up in. The dialog's Non-lethal toggle itself is unchanged (still a manual, user-overridable checkbox) — only its pre-checked default and the penalty math behind it become weapon-aware, computed in `executeAction()` the same way the two-weapon-fighting penalty already is (see below).

> **Deliberate deviation from D35E**: D35E's actual implementation (`module/item/extensions/use.js`) only penalizes switching *into* nonlethal (`nonLethal && nonLethal !== itemNonLethal`) — a naturally-nonlethal weapon (sap) dealing lethal damage costs nothing in D35E, which is a one-directional simplification of the RAW rule. srd35e goes full RAW here: the penalty is symmetric (`isNonLethal !== weaponNonLethalDefault`), still waived by `nonLethalNoPenalty`. Don't "fix" this to match D35E — the asymmetry there is the bug, not a spec to replicate.

**`thrown`** — checking this box auto-creates a `ThrownWeaponAttack` entry (§10.3's sync mechanism), independent of `weaponSubtype`; unchecking it deletes that entry if still `systemCreated`. It also gates whether the wield-mode STR term (`getWieldModeStrTerm()`) is appended to the thrown action's damage formula in `executeAction()`. Per SRD, STR-to-damage only applies to weapons thrown by hand (daggers, javelins, handaxes), not true ranged weapons (bows, crossbows) — composite-bow STR ratings are a separate, unmodeled mechanic. Concretely: melee actions always get the STR term; a `ThrownWeaponAttack` always gets it (that's what makes it "thrown" rather than "ranged"); a `RangedWeaponAttack` never does.

**Generic ad hoc "Throw" HUD action.** Per SRD, any weapon (or improvised item) can be thrown even if it wasn't designed for it, at a flat −4 attack penalty, 10-foot range increment, and threatening a critical only on a natural 20 (×2 damage) regardless of the weapon's own crit range/multiplier. Rather than modeling this as another stored `ActionDataModel` entry, poc.10 adds a single always-available Token HUD / Actions-tab "Throw" action that throws whatever's currently held in a free (or freeable) hand, applying that ad hoc math directly in `executeAction()` — no `properties.has(WEAPON_PROPERTY_THROWN)` entry required. Once a weapon *does* have a real `ThrownWeaponAttack` (property checked), that's used instead for that weapon specifically (no −4 penalty, the weapon's own range increment/crit range/multiplier) — the generic Throw action remains the fallback for anything else being thrown.

The legacy sheet's Weapon Damage Alignment checkboxes (Good/Evil/Chaotic/Lawful, for DR bypass) are likewise **not** part of `ActionDataModel` or `system.properties` — that's resolved as an enhancement-AE concern (`docs/architecture/property-maps/PropertyMap-ActiveEffects.md`: "Weapon alignment = enhancement AE with conditional damage + DR bypass changes"), not a weapon-schema or action field.

### Threat range (`weaponDamage.critRange`) becomes a number, not a range string

`critRange` changes from a `StringField` (`'20'`, `'19-20'`, ...) to a plain `NumberField` (`integer: true`, `min: 2`, `max: 20`, `initial: 20`) representing only the **low end** of the threat range — natural 20 always threatens, so there's nothing to store for the high end. This removes any `Number(critRange.split('-')[0]) || 20` string-parsing entirely — `getContributedActorChanges()` (§10.4 above) and `ActionDataModel.damage.critRange` (already a `NumberField`, unchanged) both assign the number straight through.

**Display convention — matches SRD equipment-table notation** (e.g. how a longsword's "19-20/×2" is written):

| `critRange` value | Displayed as |
|---|---|
| `20` (default) | `20` |
| `19` | `19 / 20` |
| `< 19` (e.g. `17`) | `17-20` |

A small `formatThreatRange(critRange: number): string` helper implements this table — used wherever a threat range renders as text (weapon sheet read-only display, Actions tab action row).

**Keen becomes a pure AE — no bespoke "isKeen"/"threatRangeExtended" flag anywhere.** Per design decision, Keen (and Improved Critical, and any future threat-range-widening effect) is *just* an Active Effect that changes `system.weaponDamage.critRange`. The SRD's "doubles the threat range" doubles the *count* of threatening values, not a flat subtraction, so the AE's change value is a formula (not a flat number) — confirmed against D35E's own doubling math (`module/actor/entity.js`: `21 - 2*(21-baseCrit)`), applied with `OVERRIDE` mode using the formula `21 - 2 * (21 - #self.weaponDamage.critRange)`. A weapon with `critRange: 20` (threatens on 20 only) becomes `19` (19-20); a weapon already at `critRange: 19` (rapier/scimitar) becomes `17` (17-20). This is still a **beta.8** deliverable (the enhancement/AE-authoring system doesn't exist until then) — poc.10's job is only to make sure `executeAction()` reads the **live, AE-processed** `item.system.weaponDamage.critRange` at attack time, so Keen works automatically the day it lands in beta.8 with zero further poc.10 code changes. Because the default action is now rebuilt every prep cycle by `getContributedActorChanges()` (§10.4 above) rather than seeded once, `action.damage.critRange` is *already* refreshed with the live, AE-processed value on every cycle — `executeAction()` reading `item.system.weaponDamage.critRange` directly instead of trusting that snapshot is a defensive/explicit choice, not a workaround for staleness the way it was under the old `_onCreate()` design.

`D20Roll.isCriticalThreat` (`src/dice/D20Roll.mts`, shipped in Phase 7) changes from a no-arg getter hardcoded to natural-20 (`r.result === die.faces`) to a method accepting an optional threshold: `isCriticalThreat(threshold: number = 20): boolean`, testing `r.result >= threshold`. The default preserves today's behavior for saves/ability checks (which have no threat range); `executeAction()` is the only caller that passes a non-default value, reading it from the weapon's live `critRange`.

### Weapon damage scaling by size (`designedForSize`)

`designedForSize` already exists on `EquippableItemSystemModel` (`src/documents/items/physical/equippableItem/data/EquippableItemSystemModel.mts`, default `'medium'`), inherited by `WeaponSystemModel` — no schema change needed for the field itself. What's new is making it actually drive damage:

- **The entered `weaponDamage.damageRoll` is always the Medium-creature baseline.** A weapon's damage die as typed on the sheet (`1d8` for a longsword, etc.) represents what that weapon deals when sized for a Medium wielder — exactly the convention the SRD's own equipment tables use.
- **New field**: `weaponDamage.autoScaleDamage` (`BooleanField`, `initial: true`). Label/hint text makes the Medium-baseline convention explicit, e.g. *"Damage above is for a Medium-sized weapon. Automatically scale for this weapon's Designed For Size."* Unchecking it freezes the entered damage roll regardless of `designedForSize` — an escape hatch for homebrew weapons that don't follow the standard size-damage progression.
- **`Weapon._preCreate()` (new)**: when the weapon is created directly embedded on an Actor (`this.parent instanceof Actor` — the case that fires when a weapon is dragged from a compendium onto a character) and the creating data didn't already explicitly set a size, default `designedForSize` to the actor's own `system.size` (`src/documents/actors/baseActor/data/ActorSystemModel.mts`). A Small character's dragged-on shortsword defaults to `designedForSize: 'small'` instead of sitting at the schema's generic `'medium'` default; an author-authored compendium item that already specifies a size (e.g. a purpose-built "Large Longsword") is left alone.

```typescript
// Weapon.mts — new, alongside the existing getContributedActorChanges() override (§10.4)
protected override async _preCreate(data: object, options: object, user: User): Promise<void> {
  await super._preCreate(data, options, user);
  if (this.parent instanceof ActorSrd35e && !foundry.utils.hasProperty(data, 'system.designedForSize')) {
    this.updateSource({ 'system.designedForSize': this.parent.system.size });
  }
}
```

**Size-based damage scaling is a plain TypeScript helper, not a FormulaFamiliar function.** `scaleDamageDie(dieFormula: string, size: Size): string` (`src/documents/items/physical/weapon/logic/weaponDamageScaling.mts`, sibling of `weaponActionSync.mts`) is a plain function, not a `$`-prefixed FormulaFamiliar alias — the size→die step table it implements has nothing to do with formula resolution or `Roll` grammar, so there's no reason to route it through FormulaFamiliar at all. It mirrors D35E's own `sizeRoll()` helper (`module/actor/entity.js`) — **the exact table is transcribed from that source as its own implementation task, not reproduced from memory in this doc** (same "verify against source, don't assume" standard applied everywhere else in this phase).

`Weapon.getContributedActorChanges()`'s built `damage.formula` (§10.4) calls `scaleDamageDie()` directly, in plain TypeScript, when `autoScaleDamage` is checked: `` `${autoScaleDamage ? scaleDamageDie(damageRoll || '1d4', this.system.designedForSize) : (damageRoll || '1d4')}${damageBonusTerm}` ``. Because `getContributedActorChanges()` itself reruns every prep cycle, `designedForSize`/`damageRoll` are read live at that point and the already-scaled literal die string (e.g. `"2d6"`) is what lands in the contributed `damage.formula` change directly — there's no separate formula-resolution-time step for this part, and no `$sizeScale(...)` marker to strip or translate.

---

## §10.5 SIZE_REACH & Target Validation

### Constant

```typescript
// src/constants/sizes.mts — alongside SIZE_TOKEN_DIMENSIONS
export const SIZE_REACH: Record<Size, number> = {
  fine:       0,   // no reach, can't threaten
  diminutive: 0,
  tiny:       0,
  small:      1,
  medium:     1,
  large:      2,
  huge:       3,
  gargantuan: 3,
  colossal:   4,
};
```

Values are in **grid squares** — the system's canonical storage unit for every distance-bearing field (`speed.*`, `senses[].distance`, `rangeIncrement`, etc.; 1 square = 5 ft = 1.5 m, per phase 07 §7.2d's `$fromFeet`/`$fromMeters` architecture change), not feet. Based on 3.5e SRD Table 8-4 (5 ft reach = 1 square for Small/Medium, 10 ft = 2 squares for Large, etc.).

### Target validation

Before executing a melee attack, the action validates the target's reach. On square grids, `meleeThreat.mts` compares occupied grid-square footprints using the 5-10 diagonal rule, including the Small/Medium reach-weapon second-diagonal exception and the weapon's dead zone. A target occupying multiple squares is in reach if any of them can be attacked. The same geometry is available to Story Q's overlay and Story G's later opportunity detection.

On other grid types, melee attacks retain the existing center-to-center `isWithinReach()` measurement. Charge's existing target check also continues to use that helper. It converts stored square counts into the scene's localized distance units before comparing them to `canvas.grid.measurePath().distance`.

---

## §10.6 Movement Integration & Provoking Actions

No new Token hooks. This folds into the **existing** `TokenDocumentSrd35e._onUpdateMovement()` (already shipped in poc.9) and the **existing** `getMovementBudget()`/`isOverBudget()` machinery (`movementBudget.mts`) — there is no distance math left to reinvent.

### Action-economy consumption

**Current runtime behavior:** ordinary `walk` movement totaling at most one 5-foot square is automatically classified as `fiveFootStep` for the movement card. It provisionally spends the move action, but does not provoke. Continuing to walk beyond 5 feet upgrades the session to ordinary movement at no additional cost; exceeding a single move's budget still upgrades to Double Move. The card tracks `provokes` and `stepProtectionLost`, explicitly recording that the initial 5 feet loses its protection when the whole path becomes ordinary movement. This is bookkeeping only; automatic AoO detection/resolution remains a separate story. The explicit `fiveFootStep` mode remains capped and cannot be extended into ordinary movement.

**Full-attack interaction:** a legal step can occur before or after a full attack. Promoting the second weapon attack reassigns a step's reserved move action to the full attack, rather than charging twice. Movement after a full attack is limited to a single 5-foot step; Charge/Withdraw/Double Move do not permit an additional step. Native movement Undo recomputes step classification, and neither native nor card Undo refunds a move action owned by the full attack.

The following original sketch illustrates the movement-hook integration; the cumulative session logic above is implemented in `TokenDocumentSrd35e`.

```typescript
// TokenDocumentSrd35e._onUpdateMovement() — appended alongside the existing Prone-toggle logic
const combat = game.combat;
if (combat?.started) {
  const combatant = combat.getCombatantByToken(this.id) as CombatantSrd35e | undefined;
  const actor = this.actor as ActorSrd35e | null;
  if (combatant && actor) {
    const budget = getMovementBudget(actor, movementAction);
    const cost = /* sum of movement.passed.waypoints costs, in feet */;
    if (movementAction === CHARGE_MOVEMENT_ACTION) {
      // Charge always spends the full turn, regardless of how far the token actually moved —
      // unlike walk/run's budget-tiered spend below, there's no partial/over-budget branch here.
      await spendMoveAction(combatant);
      await spendStandardAction(combatant);
      await buildMoveActionCard(combatant, actor, { spent: ['move', 'standard'], cost, budget, overBudget: false });
      // Only auto-links to the next attack when the charge actually reaches melee range of a hostile
      // token — no warning/blocking otherwise (§10.6's "Charge" subsection); a charge that comes up
      // short just behaves like an ordinary (costly) move.
      const reachedTarget = canvas.tokens?.placeables.some(t =>
        t.actor && t.document.disposition !== this.disposition && isWithinReach(this.object as TokenSrd35e, t, SIZE_REACH[actor.system.details.size as Size] ?? 1),
      );
      if (reachedTarget) await markChargedThisTurn(combatant);
    } else if (cost > 0 && cost <= budget) {
      await spendMoveAction(combatant);
      await buildMoveActionCard(combatant, actor, { spent: ['move'], cost, budget, overBudget: false });
    } else if (cost > budget && cost <= budget * 2) {
      await spendMoveAction(combatant);
      await spendStandardAction(combatant);
      await buildMoveActionCard(combatant, actor, { spent: ['move', 'standard'], cost, budget, overBudget: false });
    } else if (cost > budget * 2) {
      await buildMoveActionCard(combatant, actor, { spent: [], cost, budget, overBudget: true });
    }
  }
}
```

### Move Action Spent chat card (undoable)

Every action-economy consumption from movement now posts a small chat card instead of silently updating flags — the GM/player gets a visible, permanent log entry, and a way to back out of it:

- `buildMoveActionCard()` (sibling of `buildAttackCard()`/`buildResolutionCard()`, `src/dice/rollMessages.mts`) posts a compact message: combatant name, movement action used, feet moved, and which action(s) were consumed (Move, or Move + Standard)
- Stores `message.flags.srd35e.moveActionCard = { combatantId, spent: ('move' | 'standard')[], cost, budget, overBudget: boolean, priorPosition: { x, y, elevation } | null, undone: false }` — `priorPosition` is read straight off `movement.passed.waypoints[0]` (the first waypoint of the passed path is always the pre-move origin, already available in this hook — no new pre-update hook needed) and stored only when something was actually spent (`null` in the `overBudget` branch, where the token never actually committed the move)
- When `overBudget` is true (moved further than two move actions' worth), the card renders a warning banner ("Moved further than allowed for a single action") **in addition to** the existing `ui.notifications.warn` toast — the toast is easy to miss mid-session; the chat card is a permanent log entry. Nothing is consumed in this branch, so there's nothing to refund and no Undo button
- An **Undo** button (`data-action="undo-move-action"`), visible/enabled only for the GM or the combatant's owner, appears whenever a prior position is stored. Session cards retain that position even for a free step after a full attack; they refund only the current movement session's own `spentTiers`, not a reservation reassigned to the full attack.
- On click: calls `refundMoveAction(combatant)` and/or `refundStandardAction(combatant)` for each entry in `spent`, **and** — since the token physically moved — updates the token document back to `priorPosition` (teleporting it back to where it stood before the move committed), then sets `undone: true` and re-renders the card ("Undone — action(s) refunded, token returned to its prior position")
- **Scope**: Undo reverses both halves of the move together — the action-economy flags *and* the physical repositioning — since a refunded move action that leaves the token standing in its new square would be a lie about what state the character is actually in. There's no partial-undo option (refund flags only, keep the new position, or vice versa); if a GM wants a different combination, they use Foundry's native token-update tools directly instead of this button

Template: `src/dice/templates/move-action-card.hbs`.

### provokes on movement actions

Each movement action config (`movementActionGating.mts`) currently carries `provokes: boolean`: `walk`/`run`/`charge` → `true`; `standUp` → `true`; `dropProne`/`fiveFootStep`/`withdraw` → `false`. Story G must treat Withdraw specially: its starting square is protected, but leaving a later threatened square can provoke. The current blanket `false` is not sufficient for detection.

### Three new movement actions

Following the same custom-action pattern as `RUN_MOVEMENT_ACTION`/`DROP_PRONE_MOVEMENT_ACTION`:

- **`fiveFootStep`** — single square, `provokes: false`. Gated by a new `canSelectFiveFootStepMovementAction()`: only selectable if no other movement has been taken yet this turn; using it consumes the rest of the turn's movement.
- **`withdraw`** — full-round action, doubles move speed. Its current config says `provokes: false`; Story G must implement the first-square-only protection described above. Gated by `canSelectWithdrawMovementAction()`: combat-only, consumes the standard action.
- **`charge`** — full-round action, doubles move speed (`ACTION_TO_SPEED_KEY`/`ACTION_SPEED_MULTIPLIER` in `movementBudget.mts` extended with `charge: 'land'` / `charge: 2`, identical shape to `withdraw`'s existing 2x entry), `provokes: true`. Gated by a new `canSelectChargeMovementAction()`: combat-only, same shape as `canSelectWithdrawMovementAction()`. Registered as `const CHARGE_MOVEMENT_ACTION = 'charge'` in `movementActionGating.mts`, same declaration pattern as `RUN_MOVEMENT_ACTION`. See below.

All three new gating functions are `combat?.started`-only, matching the existing pattern for `run`/`dropProne`/`standUp`.

### Charge

Charge (a movement action, not a combat maneuver — SRD lists it under "Special Attacks" alongside the maneuvers, but mechanically it's just movement plus a mandatory melee attack, not an opposed check) is pulled forward in full this phase (not just its attack-roll half, which already existed — see §10.7's Charge toggle) as an early proof-of-concept for the movement+attack linkage alpha.3's combat maneuvers will build on: the movement half and the attack half are wired together end-to-end.

- **Straight-line only**, enforced exactly like `run`: `TokenSrd35e#_addDragWaypoint` refuses to add intermediate waypoints while `charge` is the active movement action — no new geometry/obstruction validation is added. A player who wants to charge around a corner simply can't drag that path; nothing more sophisticated (line-of-sight, terrain checks) is attempted this phase.
- **Ordinary charge is a full-round action**: unlike `walk`/`run`'s budget-tiered spend (move-only vs. move+standard depending on distance), a completed ordinary `charge` waypoint spends move **and** standard unconditionally, regardless of distance (§10.6's action-economy code sample above). The restricted-turn exception below requires separate handling.
- **No reach/legality validation**: SRD requires a charge to end within reach of the target with a clear path, but poc.10 doesn't enforce or block an "illegal" charge — the move always completes once dragged. Whether it reaches a target only affects the one thing described next.
- **Auto-links to the next attack, doesn't block anything**: once the completed charge waypoint places the token within melee reach (`isWithinReach()`, §10.5) of at least one hostile token, `markChargedThisTurn(combatant)` sets `used.chargedThisTurn` (§10.1). This is read once by `executeAction()` (§10.7) to pre-check the Charge toggle on that combatant's very next attack this turn — still fully user-overridable, same as every other auto-detected toggle. A charge that doesn't end in reach of anyone simply doesn't set the flag; nothing warns or blocks (mirrors the "trust the player" philosophy already used for straight-line dragging).
- **Enforces SRD's "single melee attack" restriction**: charging grants one prepaid attack at the actor's top BAB, including BAB +0. After that attack resolves, `WeaponAttackDataModel._postExecute()` exhausts **both** hand BAB pools and marks `movedAfterAttack`, so every weapon attack in the HUD shows BAB 0 and is unavailable. It does not spend a second standard action. Cancelled dialogs and free attacks do not consume the charge attack; resolution Undo restores both pools and reopens the single attack.
- **Applies the charged condition on movement completion**: reaching a hostile token also applies `CHARGED_CONDITION_ID` immediately, imposing -2 AC until the actor's next turn, even before the attack dialog is confirmed. The melee dialog detects this condition and pre-checks the +2 Charge modifier. Both native movement Undo and the movement card's Undo clear the charge flag and condition.

**Restricted-turn charge (`partialCharge`; required follow-up, not yet implemented)**: When the creature is genuinely restricted to taking only a standard action or a move action on its turn, it may still charge, but movement is capped at **one speed**, not double speed ([SRD: Charge](https://www.d20srd.org/srd/combat/specialAttacks.htm#charge)). Use `partialCharge` internally; all public labels, controls and cards still say **Charge**, without a second player-facing action. This applies to restricted bonus turns (including future surprise-round use) and creature/condition restrictions such as a zombie's single-action turn.

Eligibility must come from the authoritative turn/grant restriction, **not** from observing that the creature has already spent an action or currently has only one action left. A normal creature cannot move first and then claim a reduced-cost charge. Spend the restricted turn's permitted action once in its own budget, retaining the existing prepaid single melee attack at full BAB, charge modifiers/AC penalty, straight-line requirements, provoking behavior and Undo semantics. Do not spend a second action for the attack, charge the normal budget during a bonus turn, or grant an extra attack because the movement cap changed. Ordinary unrestricted charges retain their full-round cost and double-speed cap. The restriction representation and runtime integration remain to be implemented; this requirement does not introduce surprise-round sequencing itself.

### Restricted Withdraw

**Required follow-up, not yet implemented**: A creature limited to taking only a standard action each round may Withdraw as a **standard action**, moving up to **one speed** instead of double speed ([SRD: Restricted Withdraw](https://www.d20srd.org/srd/combat/actionsInCombat.htm#withdraw)). Keep the public label **Withdraw**. Reuse the authoritative restriction/budget handling planned for `partialCharge`, but preserve separate eligibility: this exception requires the permitted standard action; do not extend it to a move-only grant merely because partial charge permits that case. Having already spent an action on an otherwise unrestricted turn does not qualify.

Retain Withdraw's starting-square protection and normal AoO exposure when leaving later threatened squares. Spend/refund only the standard action in the originating normal or bonus budget, preserve movement history and Undo, and retain the prohibition on a same-round 5-foot step. Ordinary Withdraw remains full-round with a double-speed cap. The restriction representation and runtime integration remain pending alongside `partialCharge`.

### Where AoO detection hooks in

Story G connects completed movement and non-spatial provoking actions to the detection flow in §10.10, using Story Q's threat geometry. Movement needs path-aware checks, including Withdraw's first-square exception; standing up is a non-spatial action and cannot rely solely on `_onUpdateMovement()`.

---

## §10.7 Action Execution Engine

The attack correction follow-up below supersedes the older auto-apply and retargeting examples in this section and §10.8. Those code sketches describe the original design, not the current implementation.

### UseActionContext & events

These were deferred from poc.6 §5.9. They are registered here.

```typescript
// Register at system init
registerEventType('preUseAction');
registerEventType('postUseAction');
registerEventType('dealDamage');
registerEventType('undoDealDamage');
```

Event payloads:

| Event | Payload | Emitted when | Example use case |
|-------|---------|-------------|----------------|
| `preUseAction` | `UseActionContext & { cancel: () => void }` | Before action executes | Silence, exhaustion, curse gates |
| `postUseAction` | `UseActionContext & { result: ActionResult }` | After action completes | Resource tracking, backlash effects |
| `dealDamage` | `{ amount: number; damageType: string; target: ActorSrd35e; context?: UseActionContext }` | Damage is applied to the target's HP as part of posting the Resolution card (**not** when the damage is rolled) | Cleave trigger, life-drain |
| `undoDealDamage` | `{ amount: number; damageType: string; target: ActorSrd35e; context?: UseActionContext }` | The Resolution card's Undo button is clicked, reversing a prior `dealDamage` | Subscribers to `dealDamage` (e.g. a future life-drain effect) reverse their own reaction too |

```typescript
interface UseActionContext {
  actor: ActorSrd35e;
  item: ItemSrd35e;
  action: ActionDataModel;
  itemId: string;
  actionId: string;
  hand?: 'main' | 'off' | 'both';
  /** Bypasses the normal action-economy gate entirely. Reserved for future AoO/Cleave-style
   *  free-attack grants (§10.10) — no caller sets this in poc.10 except the
   *  AoO flow itself. */
  free?: boolean;
  params: unknown[];
}

interface ActionResult {
  hit: boolean;
  criticalHit: boolean;
  attackTotal?: number;
  targetAc?: number;
  damageDealt?: number;
  /** Set from the dialog's Non-lethal toggle — routes damage application to the `hp.nonlethal` bucket instead of `hp.current` (§10.7). */
  nonLethal?: boolean;
  /** The posted attack card, once one exists — lets `useAction()` update its `actionEconomySpent`
   *  flag after spending (see `buildAttackCard()`, §10.8), without changing the spend-after-execute
   *  ordering that keeps a cancelled dialog from spending an action it shouldn't. */
  attackMessage?: ChatMessage;
  cancelled: boolean;
}
```

### preUseAction Cancellation Pattern

`preUseAction` merges `cancel: () => void` into the context. Any subscriber calling `cancel()` aborts execution before the action budget is consumed. Multiple calls are idempotent.

```typescript
const cancelled = { value: false };
await this.events.emit('preUseAction', { ...context, cancel: () => { cancelled.value = true; } });
if (cancelled.value) return { hit: false, criticalHit: false, cancelled: true };
```

### useAction() on ActorSrd35e — manual full attack + TWF

**Current runtime ownership:** `WeaponAttackDataModel._postExecute()` performs spending after a successful, non-free attack; cancelled dialogs do not spend anything. The first attack, with either hand, spends one standard action at that hand's top BAB. A second attack (the other weapon or an iterative) must promote the sequence to a full attack by spending the remaining move action, or claiming the move action provisionally reserved by a legal 5-foot step. Normal movement or a move action spent elsewhere prevents promotion. Subsequent iterative attacks consume only the selected hand's BAB pool.

`used.standardAttackUsed`, `used.fullAttackUsed`, and `used.attackCount` track the sequence. Attack/resolution cards retain the spend metadata for Undo; undoing down to one attack releases the full-attack move cost (or returns it to an existing step reservation), while undoing the last attack refunds the standard action. Charge retains its separate prepaid single-attack behavior and exhausts both BAB pools.

The following original actor-level sketch is historical; the action model and `spendAttackAction()`/`refundAttackAction()` now own the sequence accounting described above.

```typescript
async useAction(itemId: string, actionId: string, targetId?: string, options?: { free?: boolean }): Promise<ActionResult | null> {
  const item = this.items.get(itemId);
  // Default melee/thrown actions AND custom actions both live on the actor's derived
  // system.attacks.actions array (§10.3/§10.4's getContributedActorChanges() redesign) —
  // never item.system.actions, which only ever holds authored custom actions on the weapon itself.
  const action = this.system.attacks.actions?.find((a: ActionDataModel) => a.id === actionId && a.itemUuid === item.uuid);
  // No stored action.hand field — derived live from the weapon's current equip state (§10.3).
  const wieldMode = detectWieldMode(this, item);
  const hand = wieldModeToBabHand(wieldMode); // 'main' | 'off' | 'both'
  const context: UseActionContext = { actor: this, item, action, itemId, actionId, hand, free: options?.free, params: [targetId] };

  // preUseAction — allow cancellation
  let cancelled = false;
  await this.events.emit('preUseAction', { ...context, cancel: () => { cancelled = true; } });
  if (cancelled) return { hit: false, criticalHit: false, cancelled: true };

  // Validate action economy (during active combat only) — bypassed entirely when options.free
  const combat = game.combat;
  const combatant = combat?.getCombatantByActor(this.id) as CombatantSrd35e | undefined;
  if (combat?.started && combatant && !options?.free) {
    if (!canUseHandAttack(combatant, hand)) {
      ui.notifications.warn(game.i18n.localize('SRD35E.COMBAT.noActionAvailable'));
      return null;
    }
  }

  // Calls the action's own public interface — useAction() never reaches into attack-specific
  // internals directly; a future skill/spell action type resolves through this same call.
  const result = await action.executeAction(context, targetId ? [targetId] : []);

  // Consume action slot — first attack this turn on this hand also spends the standard action;
  // repeat manual attacks (dual-wielding or otherwise) just spend the hand's BAB pool. A two-handed
  // weapon's `hand === 'both'` spends from both pools at once (spendHandBab()'s 'both' case). Spend
  // happens AFTER execution (not before) so a cancelled dialog never costs an action — but that means the
  // spend details aren't known yet when buildAttackCard() posted the card inside executeAction(),
  // so the card's actionEconomySpent flag is patched in right here, once the spend actually happens.
  const babSpent = 5;
  if (combat?.started && combatant && !result.cancelled && !options?.free) {
    await spendStandardAction(combatant);
    await spendHandBab(combatant, hand, babSpent);
    await result.attackMessage?.update({
      'flags.srd35e.attackCard.actionEconomySpent': { standardActionSpent: true, hand, babSpent },
    });
    // SRD: a charge permits only this one melee attack. Reuses the existing "moved after attack" gate
    // rather than a second bespoke flag — canUseHandAttack() already treats it as a hard stop.
    if (getActionEconomy(combatant).used.chargedThisTurn) await markMovedAfterAttack(combatant);
  }

  await this.events.emit('postUseAction', { ...context, result });
  return result;
}
```

`wieldModeToBabHand(wieldMode)` is the small mapping helper behind this: Primary Hand → `'main'`, Off-Hand → `'off'`, Two-Handed → `'both'` — the same three-way detection `detectWieldMode()` already does for the STR-scaling table (§10.3), now reused for BAB-pool consumption too instead of a separately-authored `hand` field.

### DamageRoll (new)

Sibling of `D20Roll` — same minimal-wrapper shape, same rule (formula arrives **already fully resolved** through FormulaFamiliar, no `data` substitution). Its only added behavior is critical-hit multiplication, done via Foundry's built-in `Roll.alter()` (pure dice/numeric-term math, unrelated to the `@attr`/`getRollData()` roll-data bridge):

```typescript
// src/dice/DamageRoll.mts — sibling of D20Roll.mts
class DamageRoll extends Roll {
  constructor(formula: string, options: Record<string, unknown> & { critMultiplier?: number } = {}) {
    super(formula, {}, options); // data is always {} — formula already resolved, see D20Roll's doc comment
  }

  /** Multiplies dice + flat numeric terms in place before evaluation — SRD's "roll all damage, then ×multiplier" simplified to a single multiplied roll. */
  async evaluateCritical(critMultiplier: number): Promise<this> {
    this.alter(critMultiplier, 0, { multiplyNumeric: true });
    return this.evaluate();
  }
}

export { DamageRoll };
```

### Attack Roll Dialog — auto-detected combat modifiers

Attacking opens a confirmation dialog before rolling — mirroring D35E's "Use: Claw" dialog (attack roll bonus/damage bonus formula fields, a Combat Status checklist of situational modifiers, Weapon Wield Mode, Roll Mode). `D20RollDialogConfig`/`D20RollDialogApp.vue` (Phase 7, already reused by `rollSave()`/`rollInitiative()`) is documented as generic to "any d20 check (saves, ability checks, **attack rolls**)" — poc.10 reuses it here rather than rolling immediately on HUD/sheet click.

`D20RollDialogData`/`D20RollDialogResult` (§10.2) gain an optional `combatModifiers` array, rendered by `D20RollDialogApp.vue` as **two separate checklists** — "Attack Type" and "Combat Status" — alongside the existing freeform `situationalModifier`/`damageBonus` formula fields (the dialog's "Situational Bonuses" section):

```typescript
type CombatModifierGroup = 'attackType' | 'combatStatus';

interface CombatModifierToggle {
  id: string;                  // 'flanking' | 'prone' | 'nonLethal' | ...
  group: CombatModifierGroup;  // which dialog section this toggle renders under
  label: string;                // localized, e.g. "Flanking (+2)"
  tooltip: string;               // localized help text behind a help icon — explains how this affects the roll
  value: number;                 // signed modifier, e.g. +2, -4
  checked: boolean;              // pre-set by auto-detection; always user-togglable
  autoDetected: boolean;         // true = system computed this value; false = user opted in manually
}
```

Every toggle renders with a small help icon (`fa-circle-question`) next to its label; the icon's title/tooltip is `tooltip`, so users can see *why* a box affects their roll (e.g. "subtracts from your attack roll" vs. "reduces your AC until your next turn") without leaving the dialog.

**Attack Type** — player-declared choices that change the shape of the attack itself, not passive circumstances:

| Toggle | poc.10 handling | Tooltip |
|---|---|---|
| Non-lethal | **Auto-detected**, pre-checked when the acting weapon has the `nonLethal` property (§10.3) — e.g. a sap defaults checked, a longsword defaults unchecked. Always user-overridable. When checked: flags the resulting hit's damage as nonlethal, routed to `hp.nonlethal` via the existing `handleNonLethalDamageUpdate()` bucket instead of `hp.current` (see "GM-gated attack resolution" below). The −4 switch penalty is **not** a flat toggle value — it only applies when the final checked state differs from the weapon's `nonLethal` default (either direction — full RAW, not D35E's one-directional version), and is waived entirely when the weapon has `nonLethalNoPenalty` (§10.3); computed alongside the two-weapon-fighting penalty in `executeAction()`, not folded into the generic `situationalModifier` sum | "Deals nonlethal damage. Switching this weapon's normal damage type (lethal ↔ nonlethal) costs −4 to attack unless the weapon is exempt." |
| Defensive Fighting (−4) | Manual-only, always unchecked — a player-declared stance, not something geometry can detect. When checked: applies −4 to the attack roll and a short-duration self-targeted AE (+2 AC until the attacker's next turn — see "Charged / Defensive Fighting AE application" below) | "Subtracts 4 from this attack roll. In exchange you fight defensively, gaining +2 AC until your next turn — applied automatically as a short buff." |
| Charge (+2) | **Auto-detected**, pre-checked when `used.chargedThisTurn` is set on the combatant (§10.1/§10.6) — i.e. this combatant completed a `charge` movement action this turn that ended within melee reach of a hostile token. Still fully user-overridable. When checked: applies +2 to the attack roll and a short-duration self-targeted AE (−2 AC until the attacker's next turn), read back by the Roll Defense Dialog's "Charged" toggle when someone attacks this creature before its next turn. Per SRD, a charge permits only this one melee attack — enforced by `useAction()` calling `markMovedAfterAttack()` right after this attack resolves (§10.1/§10.6), not a second toggle-driven gate | "Adds 2 to this attack roll. Charging leaves you with −2 AC until your next turn — applied automatically as a short debuff, and limits you to this single attack." |

> **Self-effects, not target effects**: per SRD, Charging grants +2 attack / −2 AC to the *charger*, and Fighting Defensively grants −4 attack / +2 AC to the *fighter* — both self-effects on the attacker, lasting until that creature's own next turn, unrelated to whoever they're attacking (d20srd.org → Combat → Special Attacks → Charge). The short-duration self-AE just automates that bookkeeping so a later attacker's Roll Defense Dialog can auto-detect it; the Roll Defense Dialog's own Charged/Defensive Fighting toggles remain fully manual-overridable regardless.

**Combat Status** — situational circumstances the system tries to auto-detect; the user can still override any of them:

| Toggle | poc.10 handling | Tooltip |
|---|---|---|
| Flanking (+2) | **Auto-detected** for live attacks via `isTokenFlanking()` (Story R, §10.10 geometry) — requires an ally already in position and threatening the target, never a speculative position. Delayed AoOs can't reconstruct historical ally positions and are reset to manual (unchecked, not auto-detected) by `WeaponAttackDataModel`'s `context.aoo` override | "You and an ally are on opposite sides of the target, denying it the ability to fully defend against both of you." |
| High Ground (+1) | **Auto-detected**, pre-checked via `isOnHigherGround(attackerToken, targetToken)` (new helper, alongside `isFlanking()`) — compares `attackerToken.document.elevation` against `targetToken.document.elevation`. Both are already expressed in the scene's grid distance units (Foundry's own `TokenDocument#elevation`, confirmed against the bundled v14.365 client source — same units `canvas.grid.measurePath()` returns), so no square-to-distance conversion is needed here the way `isWithinReach()`/`SIZE_REACH` require. "Significantly" lower is a flat threshold, `HIGH_GROUND_ELEVATION_SQUARES` (2 squares / 10 ft), converted via the same `convertToLocalizedDistance()` helper `isWithinReach()` already uses | "Attacking a foe on significantly lower ground grants a bonus on melee attack rolls." |
| Squeezing (−4) | **Auto-detected**, pre-checked via `actor.statuses.has(SQUEEZING_CONDITION_ID)` — a new persistent condition, same pattern as Prone: an icon-only status the GM/player toggles manually via the Token HUD (`conditions.mts`, Story A), not derived from corridor-width geometry. The dialog just reads whatever's already applied | "Squeezing through a space narrower than your own imposes a penalty on attack rolls (and to AC, not yet applied automatically)." |
| Prone (−4) | **Auto-detected**, pre-checked via `actor.statuses.has('prone')` (already implemented, poc.9's Drop Prone/Stand Up movement actions). SRD also disallows ranged attacks while prone except crossbows — not enforced yet, noted as a minor follow-up, not a blocker | "Attacking in melee while lying prone imposes a penalty on the attack roll." |
| Proficient | Manual-only, **unchecked by default** — inverted from a "Not Proficient" penalty toggle to a "Proficient" toggle so the field reads the way the rule is actually worded (proficiency is what avoids the penalty, not the other way around). Unlike every other Combat Status toggle (where `checked` applies the toggle's `value`), this one inverts: the −4 applies only while **unchecked** — `executeAction()` reads it directly the same way it already special-cases the Non-lethal switch penalty and TWF penalty, rather than folding it into the generic `situationalModifier` sum. Defaults unchecked since there's no feat/class proficiency data to auto-detect from yet — alpha's Feat/proficiency system flips this to auto-detected once it lands; until then a GM/player checks it manually to flag proficient weapon use | "Attacking with a weapon you're proficient with avoids a −4 penalty. Leave unchecked to apply the non-proficiency penalty." |

**Omitted from both sections**: Feats / Conditional Modifiers — empty until the Feat system exists (alpha.4); unrelated to the flat penalties above, which aren't feat-driven.

**Not dialog fields at all**:
- Attack Roll Bonus / Damage Bonus (formula) — these are the "Situational Bonuses" section's two freeform formula inputs (`situationalModifier`/`damageBonus`), not checkboxes; `damageBonus` is carried through untouched and only folded into the resolved damage formula once damage is actually rolled, post-hit ("we don't act on it until we roll damage")
- Primary Attack — removed entirely; `hand` (`main`/`off`/`both`) is derived live from `detectWieldMode()` (§10.3), not a stored per-action field — nothing left to ask for a `requiresEquipped: true` action
- Roll Mode — already supported, `D20RollDialogApp.vue` already exposes `CONFIG.ChatMessage.modes`

**Hand select — new dialog field, always shown.** A Main/Off select present for every attack action, not gated on `requiresEquipped` — pre-filled by auto-detection (the main hand, unless the weapon is already expressly equipped in the off-hand slot) and always user-overridable, the same auto-detect-plus-override shape as Wield Mode below. For a `requiresEquipped: false` action specifically, `executeAction()` additionally enforces that the selected hand is actually free (or already holds the weapon being thrown) before allowing the attack — see §10.3's "No stored `defaultSlotId`" section.

**Wield Mode — a real dialog field, auto-filled.** Unlike the list above, Wield Mode (Primary Hand / Off-Hand / Two-Handed — §10.3's STR-scaling table) mirrors D35E's own dropdown directly: it's a `MultiOptionToggle` (same component as the Roll Defense Dialog's Covered/check-mode toggles) shown in the dialog and always user-overridable, but pre-selected by `detectWieldMode(actor, item)` from the weapon's current `equippedSlotIds` (and, for the Off-Hand case, whether a different weapon currently occupies the other hand) — the player never has to manually configure it for the common case, only override it for an edge case the auto-detection guesses wrong.

`executeAction()` builds the `combatModifiers` array right before opening the dialog (evaluating `isFlanking()`, `isOnHigherGround()`, `actor.statuses.has(PRONE_CONDITION_ID)`, `actor.statuses.has(SQUEEZING_CONDITION_ID)`, and — during active combat — the combatant's `used.chargedThisTurn` flag for the Charge toggle, §10.1/§10.6), and folds the dialog's returned `situationalModifier` (freeform formula sum + checked toggle values across both groups) into the resolved attack formula. The separate `damageBonus` field is passed through untouched and only folded into the resolved damage formula later, once damage is actually rolled. The dialog's returned Wield Mode selection feeds `getWieldModeStrTerm()` (§10.3), appended to the resolved damage formula the same way.

### ActionDataModel#executeAction()

This is the standard **public** interface every `ActionDataModel` subtype exposes to the outside world — `useAction()` (below) calls `action.executeAction(context, targetIds)` and nothing else; it never reaches into attack-specific internals directly. For poc.10, `MeleeWeaponAttack`/`RangedWeaponAttack`/`ThrownWeaponAttack` all share one identical implementation (branching internally on `this.range`/weapon properties, never on subtype), so it's implemented once directly on the `ActionDataModel` base class and inherited unchanged by all four — no per-subtype override needed yet. This is also the hook alpha.3+ non-weapon action types (skill checks, spells, combat maneuvers) are expected to override with their own resolution logic; `useAction()`'s call site doesn't change when they do.

Both `this.check.formula` and `this.damage.formula` are `FormulaField`s (§10.3) — resolved via `FormulaData.resolve()` against a `documentDataMap` (built the same way `FormulaData`/`FormulaResolver` already do it elsewhere in the codebase) into a plain string with every `#self.x`/`#target.x` token replaced by its literal value. The resulting string is what gets handed to `D20Roll`/`DamageRoll` — never a Foundry `data` object, never `getRollData()`.

Hit/miss and damage are **not** decided here — mirroring D35E's two-sided attack/defense flow, the defender's own Roll Defense step (below) supplies Concealment, Cover, Total Defense, Charged, and the rest before a hit is final. This method's job is: validate reach, run the Attack Roll Dialog, roll the attack die, and post the attack card with a raw total and a **not-yet-rolled** damage formula snapshot per target — see "GM-gated attack resolution" below.

```typescript
// ActionDataModel.mts — a public instance method on the DataModel itself, not a private
// Actor method; `this` is the action instance being executed (§10.3)
async executeAction(context: UseActionContext, targetIds: string[] = []): Promise<ActionResult> {
  const { actor, item, hand } = context;
  // Every poc.10 action defaults maxTargets to 1 (§10.3) — no melee or ranged/thrown weapon attack
  // can legitimately have more than one target this phase. Extra ids beyond the cap are dropped with
  // a warning rather than silently attacking only the first N — the caller (HUD/sheet trigger, or a
  // GM's Change Target(s) click) should never have offered more than the action allows in the first place.
  if (targetIds.length > this.maxTargets) {
    ui.notifications.warn(game.i18n.format('SRD35E.COMBAT.tooManyTargets', { max: this.maxTargets }));
    targetIds = targetIds.slice(0, this.maxTargets);
  }
  const targets = targetIds.map(id => game.actors?.get(id)).filter((a): a is ActorSrd35e => !!a);
  const attackerToken = canvas.tokens?.placeables.find(t => t.actor?.id === actor.id) ?? null;
  // Only needed to read the Charge auto-detection flag (§10.1/§10.6) and, later, to enforce the
  // post-charge single-attack restriction back in useAction() — undefined outside active combat.
  const combatant = game.combat?.getCombatantByActor(actor.id) as CombatantSrd35e | undefined;


  // Reach validation against every target (melee only — ranged/thrown reach handling is §10.9).
  // A weapon with the `reach` property (§10.3) doubles the attacker's SIZE_REACH for this attack —
  // but per SRD, a reach weapon can't be used against an adjacent foe, unless it also has the
  // `threatensAdjacent` property (spiked chain and homebrew equivalents), so the valid target band
  // is (baseReach, doubledReach] for an ordinary reach weapon, or [0, doubledReach] when
  // `threatensAdjacent` is set too — checked both ways below.
  if (attackerToken && !this.range) {
    const baseReach = SIZE_REACH[actor.system.details.size as Size] ?? 1;
    const hasReachProperty = item.system.properties.has(WEAPON_PROPERTY_REACH);
    const hasDeadZone = hasReachProperty && !item.system.properties.has(WEAPON_PROPERTY_THREATENS_ADJACENT);
    const reach = hasReachProperty ? baseReach * 2 : baseReach;
    for (const target of targets) {
      const targetToken = canvas.tokens?.placeables.find(t => t.actor?.id === target.id) ?? null;
      if (!targetToken) continue;
      if (hasDeadZone && isWithinReach(attackerToken, targetToken, baseReach)) {
        ui.notifications.warn(game.i18n.format('SRD35E.COMBAT.targetTooCloseForReach', { target: target.name }));
        return { hit: false, criticalHit: false, cancelled: false };
      }
      if (!isWithinReach(attackerToken, targetToken, reach)) {
        ui.notifications.warn(game.i18n.format('SRD35E.COMBAT.targetOutOfReach', { target: target.name }));
        return { hit: false, criticalHit: false, cancelled: false };
      }
    }
  }

  // Two-weapon fighting penalty — computed here, not stored on the action (§10.3)
  const twfPenalty = getTwoWeaponFightingPenalty(item, hand);
  // Non-lethal switch penalty — see §10.3's `nonLethal`/`nonLethalNoPenalty` properties
  const weaponNonLethalDefault = item.system.properties.has(WEAPON_PROPERTY_NON_LETHAL);

  // Attack Roll Dialog — auto-detected combat modifiers, user-overridable (see above).
  // Every poc.10 action caps at maxTargets: 1 (§10.3, enforced above), so targets[0] is always the
  // entire target list for a weapon attack — flanking geometry genuinely only ever needs one target
  // here, not a stand-in simplification for a broader multi-target case that doesn't exist yet.
  const primaryTargetToken = targets[0] ? (canvas.tokens?.placeables.find(t => t.actor?.id === targets[0].id) ?? null) : null;
  const combatModifiers: CombatModifierToggle[] = [
    { id: 'flanking', group: 'combatStatus', label: game.i18n.localize('SRD35E.COMBAT.MODIFIER.flanking'), tooltip: game.i18n.localize('SRD35E.COMBAT.MODIFIER.flanking.tooltip'), value: 2, checked: isFlanking(attackerToken, primaryTargetToken), autoDetected: true },
    { id: 'prone', group: 'combatStatus', label: game.i18n.localize('SRD35E.COMBAT.MODIFIER.prone'), tooltip: game.i18n.localize('SRD35E.COMBAT.MODIFIER.prone.tooltip'), value: -4, checked: actor.statuses.has(PRONE_CONDITION_ID) && !action.range, autoDetected: true },
    { id: 'squeezing', group: 'combatStatus', label: game.i18n.localize('SRD35E.COMBAT.MODIFIER.squeezing'), tooltip: game.i18n.localize('SRD35E.COMBAT.MODIFIER.squeezing.tooltip'), value: -4, checked: actor.statuses.has(SQUEEZING_CONDITION_ID), autoDetected: true },
    { id: 'highGround', group: 'combatStatus', label: game.i18n.localize('SRD35E.COMBAT.MODIFIER.highGround'), tooltip: game.i18n.localize('SRD35E.COMBAT.MODIFIER.highGround.tooltip'), value: 1, checked: isOnHigherGround(attackerToken, primaryTargetToken), autoDetected: true },
    // value: 0 here on purpose — inverted from the other toggles: the −4 applies only while this
    // stays *unchecked* (see §10.7's Proficient row), so it's kept out of this flat sum and applied
    // next to twfPenalty/nonLethalPenalty below instead, once the dialog's final checked state is known.
    { id: 'proficient', group: 'combatStatus', label: game.i18n.localize('SRD35E.COMBAT.MODIFIER.proficient'), tooltip: game.i18n.localize('SRD35E.COMBAT.MODIFIER.proficient.tooltip'), value: 0, checked: false, autoDetected: false },
    { id: 'charge', group: 'attackType', label: game.i18n.localize('SRD35E.COMBAT.MODIFIER.charge'), tooltip: game.i18n.localize('SRD35E.COMBAT.MODIFIER.charge.tooltip'), value: 2, checked: combatant ? getActionEconomy(combatant).used.chargedThisTurn : false, autoDetected: true },
    { id: 'defensiveFighting', group: 'attackType', label: game.i18n.localize('SRD35E.COMBAT.MODIFIER.defensiveFighting'), tooltip: game.i18n.localize('SRD35E.COMBAT.MODIFIER.defensiveFighting.tooltip'), value: -4, checked: false, autoDetected: false },
    // value: 0 here on purpose — the real −4 switch penalty is conditional (only when the final
    // checked state differs from `weaponNonLethalDefault`, waived by nonLethalNoPenalty) and is
    // computed after the dialog closes, alongside twfPenalty, rather than folded into this flat sum.
    { id: 'nonLethal', group: 'attackType', label: game.i18n.localize('SRD35E.COMBAT.MODIFIER.nonLethal'), tooltip: game.i18n.localize('SRD35E.COMBAT.MODIFIER.nonLethal.tooltip'), value: 0, checked: weaponNonLethalDefault, autoDetected: true },
  ];
  const dialogResult = await D20RollDialogConfig.roll({
    title: game.i18n.format('SRD35E.COMBAT.attackRollTitle', { weapon: item.name }),
    baseLabel: this.name,
    baseTotal: 0, // preview only — the real formula (incl. #self/#item tokens) resolves below
    situationalModifier: 0,
    damageBonus: '', // separate formula field — folded into damage only, never the attack roll (see below)
    combatModifiers,
    rollMode: game.settings.get('core', 'rollMode'),
    actorName: actor.name,
    actorImage: actor.img,
  });
  if (!dialogResult) return { hit: false, criticalHit: false, cancelled: false }; // user cancelled

  // `combatModifiers` round-trips with final checked state — the numeric sum already folds into
  // `situationalModifier` below, but Non-lethal/Charge/Defensive Fighting also need their own booleans.
  const isNonLethal = dialogResult.combatModifiers.find(m => m.id === 'nonLethal')?.checked ?? false;
  // §10.3: penalty only applies when the final state deviates from the weapon's natural type, and
  // is waived entirely by `nonLethalNoPenalty` — never a flat -4, so it's kept out of the toggle's
  // own `value`/`situationalModifier` sum and applied here next to twfPenalty instead.
  const nonLethalPenalty = isNonLethal !== weaponNonLethalDefault && !item.system.properties.has(WEAPON_PROPERTY_NON_LETHAL_NO_PENALTY)
    ? -4
    : 0;
  // §10.7: Proficient inverts the usual checked-applies-value shape — unchecked is what applies
  // the −4, so it's computed here rather than folded into the toggle's own `value`.
  const isProficient = dialogResult.combatModifiers.find(m => m.id === 'proficient')?.checked ?? false;
  const proficiencyPenalty = isProficient ? 0 : -4;
  // Applies the short-duration self-AE (see "Charged / Defensive Fighting AE application" below) —
  // read back later by the Roll Defense Dialog's own Charged/Defensive Fighting auto-detection.
  if (dialogResult.combatModifiers.find(m => m.id === 'charge')?.checked) await applyChargedAE(actor);
  if (dialogResult.combatModifiers.find(m => m.id === 'defensiveFighting')?.checked) await applyDefensiveFightingAE(actor);

  // FormulaFamiliar resolution — #self/#item/#target tokens become literal numbers here, before any Roll exists
  const documentDataMap = { self: actor, item, target: targets[0] ?? null };
  const resolvedCheckFormula = this.check?.formula.resolve(documentDataMap, '1d20') ?? '1d20';
  const modifierTerm = dialogResult.situationalModifier ? ` + ${dialogResult.situationalModifier}` : '';
  const flatPenalty = twfPenalty + nonLethalPenalty + proficiencyPenalty;
  const attackFormula = flatPenalty !== 0
    ? `${resolvedCheckFormula} - ${Math.abs(flatPenalty)}${modifierTerm}`
    : `${resolvedCheckFormula}${modifierTerm}`;

  const attackRoll = new D20Roll(attackFormula, {}, { rollMode: dialogResult.rollMode });
  await attackRoll.evaluate();

  // Wield-mode STR term (§10.3): melee always gets it; the ranged/thrown default action only gets
  // it when the weapon has the `thrown` property (true ranged weapons — bows, crossbows — don't
  // add STR to damage). `action.range` is non-null only for the ranged/thrown default action.
  const includeStrTerm = !this.range || item.system.properties.has(WEAPON_PROPERTY_THROWN);
  const strTerm = includeStrTerm ? getWieldModeStrTerm(dialogResult.wieldMode) : '';
  const resolvedDamageFormula = this.damage ? `${this.damage.formula.resolve(documentDataMap, '0') ?? '0'}${strTerm}` : null;

  // Live critRange (§10.4's "Threat range becomes a number" — post-AE, so a beta.8 Keen effect
  // applies automatically), not the seed-time `action.damage.critRange` snapshot.
  const effectiveCritRange = item.system.weaponDamage.critRange;

  // Hit/miss and damage are decided later, per target, once someone clicks that target's row on the
  // attack card (see "GM-gated attack resolution" below) — `result` here is a placeholder; anything
  // needing the real outcome should key off `dealDamage`/`undoDealDamage`, not this return value.
  const result: ActionResult = { hit: false, criticalHit: false, attackTotal: attackRoll.total, cancelled: false, nonLethal: isNonLethal };
  result.attackMessage = await buildAttackCard(context, attackRoll, result, targets, {
    resolvedDamageFormula,
    damageBonusTerm: dialogResult.damageBonus ? ` + ${dialogResult.damageBonus}` : '',
    critMultiplier: this.damage?.critMultiplier ?? 2,
    isCriticalThreat: attackRoll.isCriticalThreat(effectiveCritRange),
  });

  return result;
}
```

### Action Chain — resolving back to the same action instance

Every `*WeaponAttack` action is really a **default 2-step chain**: step 1 is the attack roll itself (`executeAction()`, above); step 2 is whatever this action's own `chain[0]` link says to do once the GM (or self-defending player) confirms a hit — for poc.10, always the `'damage'` sentinel (§10.4), meaning "resolve this action's own embedded `.damage` block." The attack card's Apply button doesn't hardcode "roll damage," and it doesn't look anything up in a step registry either — it resolves back to the **exact same action instance** that fired the attack, then calls that instance's own `continue(stepId, ...)`, the chain-continuation counterpart to `executeAction()`. This is what lets alpha.3 upgrade `chain[0].actionId` from a sentinel to a real cross-action hop (dealing ability damage, applying a debuff, or a combination) — the click handler and the resolution mechanism don't change; only what a given action's own `continue()` does with the stepId it's handed does.

Chat message flags are plain serialized JSON — there's no live object reference to store — so resolving back to "the exact same instance" means reaching through the actor: the attack card stores a composite id, the attacker's real Foundry UUID (works for linked and unlinked/synthetic token actors alike, unlike `game.actors.get()`) plus the action's own `id` (§10.3, already unique per action), and `advanceActionChain()` splits it back apart:

```typescript
// src/dice/actionChainSteps.mts (new)
const ACTION_CHAIN_ID_SEPARATOR = '.Action.'; // never collides with a real Foundry UUID segment (Actor/Item/Scene/Token/etc.)

function buildActionChainId(actor: ActorSrd35e, action: ActionDataModel): string {
  return `${actor.uuid}${ACTION_CHAIN_ID_SEPARATOR}${action.id}`;
}

// src/dice/rollMessages.mts — triggered by the attack card's data-action="apply-attack" click handler.
// Resolves back to the concrete action instance rather than a step registry, then hands off to it
// entirely — this function's own body never changes when a future action type's continue() differs.
async function advanceActionChain(message: ChatMessage, targetId: string): Promise<void> {
  const attackCard = message.flags.srd35e.attackCard;
  const row = attackCard.targets.find(t => t.targetId === targetId);
  if (!row || row.resolved) return; // already resolved — one-shot per target

  const [actorUuid, actionId] = attackCard.actionUuid.split(ACTION_CHAIN_ID_SEPARATOR);
  const actor = (await fromUuid(actorUuid)) as ActorSrd35e | null;
  // Same derived collection useAction() already searches (§10.7) — every system-created and custom
  // action across all of the actor's items, flattened by getContributedActorChanges() (§10.4).
  const action = actor?.system.attacks.actions?.find((a: ActionDataModel) => a.id === actionId);
  if (!action) return; // the acting item/action no longer exists (deleted since the card posted)

  await action.continue(attackCard.stepId, message, targetId);
}
```

`ActionDataModel#continue()` is implemented once on the base class (same "one shared implementation" shape as `executeAction()`) and handles poc.10's only sentinel:

```typescript
// ActionDataModel.mts — the chain-continuation counterpart to executeAction(). `stepId` is always
// this action's own chain[0].actionId value (§10.4) — 'damage' is the only sentinel poc.10 ever
// produces. alpha.3 overriding this method (or branching on a real, non-sentinel stepId) is how a
// different action type resolves a different step 2.
async continue(stepId: string, message: ChatMessage, targetId: string): Promise<void> {
  if (stepId !== 'damage') return; // no other sentinel exists yet (alpha.3 upgrades this to real cross-action hops)

  const attackCard = message.flags.srd35e.attackCard;
  const row = attackCard.targets.find(t => t.targetId === targetId)!;

  const actor = game.actors?.get(attackCard.actorId);
  const target = game.actors?.get(targetId);
  if (!actor || !target) return;

  const dialogResult = await RollDefenseDialogConfig.roll(buildRollDefenseDialogData(target, actor));
  if (!dialogResult) return; // cancelled — row stays unresolved, Apply button reappears

  const { hit, criticalHit, effectiveAc } = evaluateDefense(attackCard.attackTotal, attackCard.isCriticalThreat, dialogResult);

  let damageRoll: DamageRoll | null = null;
  if (hit && attackCard.resolvedDamageFormula) {
    damageRoll = new DamageRoll(`${attackCard.resolvedDamageFormula}${attackCard.damageBonusTerm}`);
    if (criticalHit) await damageRoll.evaluateCritical(attackCard.critMultiplier);
    else await damageRoll.evaluate();
    if (dialogResult.applyHalfDamage) damageRoll.total = Math.floor(damageRoll.total / 2);
  }

  row.resolved = true;
  row.hit = hit;
  await message.update({ 'flags.srd35e.attackCard': attackCard }); // re-render the attack card row (Apply → "Hit"/"Miss")

  // buildResolutionCard() applies the damage as part of posting — no separate GM click, no editable total
  await buildResolutionCard(actor, target, attackCard, dialogResult, { hit, criticalHit, effectiveAc }, damageRoll);
}
```

### GM-gated attack resolution (2-card chain: Attack → Resolution)

D35E never applies damage silently, and never lets the attack roll alone decide hit/miss either — the defender always gets their own dialog (`ACRollDefense`) to fold in Concealment, Cover, Total Defense, and the rest before a hit is final. Phase 10 adopts that same two-sided shape, chained across exactly two chat messages instead of D35E's single combined card:

1. **Attack card** (`buildAttackCard()`) — posted immediately from `executeAction()`. Shows the raw attack roll and one row per target, each with an **Apply** button (`data-action="apply-attack"`) that calls `advanceActionChain()` (above)
2. **Resolution card** (`buildResolutionCard()`) — posted once the action's own `continue()` resolves the `'damage'` step for a target's row. The GM or, if `PLAYER_SELF_DEFENSE` is enabled, the target's owner uses the Roll Defense Dialog to finalize hit/miss and critical confirmation. On a hit, damage is rolled and can be applied from the Resolution card; Undo becomes available once applied. A miss with spent resources can also be undone.


`evaluateDefense()` folds together: the target's static AC (or touch AC, or bypassed entirely in "No Check" mode), the checked Combat Status/Overrides toggles' modifiers, the Concealment formula's miss-chance roll (a d% against the resolved percentage — a miss here overrides an otherwise-successful hit total), and re-confirms the critical threat against the now-final AC (since Cover/Concealment/Total Defense can change what AC a natural-20 needs to beat) — see "Roll Defense Dialog" below for exactly what feeds in.

### Retargeting ("Change Target(s)")

The attack card's target list isn't fixed at cast time — the GM can re-sync it to whatever's currently selected on the canvas:

- A **Change Target(s)** button (`data-action="retarget"`) re-reads the user's live `game.user.targets`. The GM or attacker owner can change a normal attack's target; only the GM can override an AoO target. Resolved rows are retained until their resolution is undone.
- The active GM serializes retargeting with defense claims. A claim based on stale target rows is rejected, including when a different token represents the same actor.
- The attack card's `targets: [...]` array and one-row-per-target rendering are already general enough for a future action type with `maxTargets > 1` (an AOE/spell-style action, alpha.11+) — but every poc.10 weapon action caps at 1 (§10.3), so in practice a retarget click never produces more than a single row this phase
- Re-renders the attack card's target list; does **not** re-roll the attack die (the same `attackTotal` applies to whichever targets end up in the list)

### Roll Defense Dialog

The defender-side counterpart to the Attack Roll Dialog — same `D20RollDialogConfig`/Vue-app shape (`RollDefenseDialogConfig`/`RollDefenseDialogApp.vue`, sibling files), reusing the two-group `combatModifiers` pattern (Combat Status / Overrides) plus its own formula field, mode toggle, and submit button:

**Combat Status** — situational circumstances read from the *target* being attacked; auto-detected where possible, always user-overridable:

| Toggle | poc.10 handling | Tooltip |
|---|---|---|
| Concealment (0–100%) | **Single formula field**, replacing D35E's two checkboxes (20%/50%) + numeric override. Blank/0 by default; placeholder text hints "e.g. 20 or 50"; any formula or literal 0–100 accepted. A roll >0 triggers a d% miss-chance check during resolution (a failed roll overrides an otherwise-successful hit) | "Chance this attack misses regardless of AC, due to concealment. 20% for normal concealment, 50% for total concealment, or any custom value/formula." |
| Charged (−2) | **Auto-detected**, pre-checked via `actor.statuses.has(CHARGED_CONDITION_ID)` on the **target** — set by `applyChargedAE()` when *that creature* charged on its own last turn (see below); not related to whether the attacker charged. Remains manually toggleable — this is an automation convenience, not the sole way it gets set (see the "escape hatch" callout above) | "This creature charged on its last turn and is at −2 AC until its next turn." |
| Covered / Improved Cover | **3-way `MultiOptionToggle`** (None / Covered +4 / Improved Cover +8) — mutually exclusive by construction, replacing two independent (and previously co-checkable) checkboxes. Manual-only this phase; auto-detection from GM-authored cover regions is a forward-looking note, not built now | "Cover grants +4 AC, Improved Cover +8 AC, against attacks from the covered direction." |
| Flat-Footed | **Auto-detected**, pre-checked via `actor.statuses.has(FLAT_FOOTED_CONDITION_ID)` (existing condition, already auto-applied at combat start per Story A) — moved here from the bottom check-mode row since it's a condition, not a roll mode | "Flat-footed creatures lose their Dex bonus to AC and can't make AoOs." |
| Total Defense (+4) | **Auto-detected**, pre-checked via `actor.statuses.has(TOTAL_DEFENSE_CONDITION_ID)` — set by the new Total Defense special action (below), which the target must have spent its standard action on this round to gain | "This creature used its standard action for Total Defense this round: +4 AC until its next turn." |
| Defensive Fighting (+2) | **Auto-detected**, pre-checked via `actor.statuses.has(DEFENSIVE_FIGHTING_CONDITION_ID)` on the **target** — set by `applyDefensiveFightingAE()` when *that creature* chose Defensive Fighting on its own last attack (mirrors Charged, above) | "This creature fought defensively on its last attack and is at +2 AC until its next turn." |

**Overrides** — GM-discretion valves, all manual except where noted:

| Toggle | poc.10 handling | Tooltip |
|---|---|---|
| Apply Half Damage | Manual-only (existing D35E override). Applied to the rolled damage total *before* it's auto-applied (§10.7's "GM-gated attack resolution"), since there's no separate editable-total step to adjust it at | "Halves the final applied damage (e.g. Evasion-adjacent effects)." |
| Ignore Critical Hit | **Auto-detected**, pre-checked via the target's own `system.defense.criticalImmune` derived field (see "Critical immunity as a derived field" below) | "This creature is immune to critical hits (e.g. undead, constructs, oozes)." |

No Precision Damage override toggle this phase — deferred to alpha.3 (see Scope boundaries above).

**Situational Bonus** (formula field, own section below the toggles): contexts `defender` (preferred; `self` still resolves to the same context) and `attacker` — mirrors the Attack Roll Dialog's own `situationalModifier` field, which gains `attacker` as an alias of its existing `self` (already the default/preferred term there) alongside its existing `target` context. See "FormulaFamiliar context aliasing" below for how this is wired.

**Check mode** — the bottom button row:

- Flat-footed **removed** from this row (relocated to Combat Status above, since it's a condition, not a roll mode)
- Remaining three (**Normal** / **Touch** / **No Check**) become a `MultiOptionToggle` (single-select, matching the component already used for HP adjustment type)
- A new **Defend** button is the dialog's actual roll/submit trigger — performs the AC check using whichever mode is currently selected in the toggle (Normal compares against full AC, Touch against touch AC, No Check skips the roll/miss-chance entirely and reports whatever the toggled Combat Status/Overrides state alone implies)

### Critical immunity as a derived field

`system.defense.criticalImmune` — a new `boolean`, entirely derived (never stored in source, same family as `defense.denyDexToAC`), defaulted `false`. A Racial Trait's AE targets this field directly (`system.defense.criticalImmune`, `OVERRIDE` mode, value `true`) exactly the way `denyDexToAC` is already set by the Flat-Footed condition — this keeps critical-immunity detection inside the same derived-defense-field convention the rest of `CreatureSystemData.defense` already uses, rather than introducing a parallel flags-based mechanism for something that's really just another combat-relevant derived stat.

### Total Defense (special action)

Not a checkbox — Total Defense is its own action, spent on the defender's own turn, not something a defender can retroactively claim mid-attack. It's the one entry populating this phase's **Combat Maneuvers** HUD list (§10.11) — Total Defense isn't itself a maneuver, but it's the only action-shaped control that belongs on that row this phase; Charge already lives in the Movement Actions list instead (§10.6), not here:

- Token HUD **Combat Maneuvers** entry (list built by Story D, §10.11) that spends the creature's **standard action** (`spendStandardAction()`) and applies a self-targeted AE: `+4 AC (dodge)`, `duration: { turns: 1 }` (until the start of the creature's next turn — see Spike 3's AE-duration spike) tagged with a `TOTAL_DEFENSE_CONDITION_ID` status so the Roll Defense Dialog can auto-detect it
- Only selectable during `combat?.started`, gated the same way `run`/`dropProne` movement actions already are (§10.6)
- The Roll Defense Dialog reads this exactly like Charged/Defensive Fighting — no bespoke plumbing beyond the AE + status-id pattern already established

### Charged / Defensive Fighting AE application

Both are the same shape: a short self-targeted AE, applied from the Attack Roll Dialog's own resolution (`executeAction()`, above) onto the **attacker**, read back later — possibly several attacks later, by a different attacker entirely — by the Roll Defense Dialog when *that same creature* becomes a target:

```typescript
// src/documents/actors/creature/logic/combatConditionAEs.mts (new — shared by Charged/Defensive Fighting/Total Defense)
async function applyChargedAE(actor: ActorSrd35e): Promise<void> {
  await createShortDurationAE(actor, { statusId: CHARGED_CONDITION_ID, changes: [{ key: 'system.defense.armorClass.total', value: -2, mode: ADD }] });
}
async function applyDefensiveFightingAE(actor: ActorSrd35e): Promise<void> {
  await createShortDurationAE(actor, { statusId: DEFENSIVE_FIGHTING_CONDITION_ID, changes: [{ key: 'system.defense.armorClass.total', value: 2, mode: ADD }] });
}
```

`createShortDurationAE()` is the one shared helper all three (Charged, Defensive Fighting, Total Defense) go through — see the AE-duration decision immediately below for what `duration` shape it actually writes.

### AE duration review

Total Defense, Defensive Fighting, and Charged all need the same "until the start of your next turn" lifetime — see **Spike 3** in §10.14, **resolved: native mechanism, no custom expiry hook needed**. `createShortDurationAE()` creates the AE with `duration: { value: 1, units: 'turns' }` while combat is active; Foundry v14 core's `duration.expiry` schema default (`initial: d => typeof d?.duration?.value === 'number' ? 'turnStart' : null`) auto-selects `'turnStart'`, and core's own `ActiveEffect#isExpiryEvent('turnStart', ...)` matches specifically against `this.start.combatant` (auto-stamped on creation) — it only fires when it becomes *that* combatant's own turn, not any turn-advance. `Combat#startCombatantTurn()` already calls `ActiveEffect.registry.refresh('turnStart', ...)` on every turn change, so no hook into `CombatSrd35e._onStartTurn()` is required for expiry itself. Broader AE-duration consistency work across all effect types is out of scope here.

### Concealment auto-detection

Promoted to its own story — see **Spike 1** in §10.14. Spikes get their own story slot (not folded into another story's checklist) since they can block, or be blocked by, other work in ways an inline checklist item can't express. **Resolved: no-go** — the Concealment field ships fully manual this phase (see Spike 1's verdict, including its revision note: light-source-radius detection is feasible, but combining it with per-observer senses into full auto-concealment is out of scope here and logged on the wishlist instead).

### FormulaFamiliar context aliasing (self / attacker / target / defender)

Both dialogs' Situational Bonus fields resolve through the same `FormulaData.resolve(documentDataMap, ...)` used everywhere else — `documentDataMap`'s primary key is always literally `'self'` (`buildDocumentDataMap()`'s current contract). To let each dialog show its own preferred term (`self`/`attacker` on the Attack dialog, `defender`/`self` on the Roll Defense dialog, `attacker` unchanged either way) without duplicating context entries in the FormulaFamiliar autocomplete, `buildDocumentDataMap()`/`FormulaData._buildFamiliarFromDocumentMap()` need a small enhancement to accept a caller-supplied preferred alias for the `self` context (existing `aliases` support on `FamiliarContext` — confirmed in `FormulaResolver.aspectResolution.mts` — already does the resolution half; what's missing is a way to *label* the schema entry with the caller's preferred name instead of the hardcoded `'Self'`).

No stopgap — the schema-labeling enhancement above is built as a real Story E task (not a fallback-guarded "resolve or skip" item). `buildDocumentDataMap()`/`FormulaData._buildFamiliarFromDocumentMap()` gain the preferred-alias parameter directly, so the autocomplete shows exactly one preferred term per dialog (`self`/`attacker` on the Attack dialog, `defender`/`self` on the Roll Defense dialog) from day one, with no duplicate-entry period to design around.

### Undo (resolution card)

The GM or target owner can undo applied damage, or undo a missed attack with spent resources. Undo reverses the measured HP, temporary HP and nonlethal changes, emits `undoDealDamage`, and refunds the recorded attack expenditure only when the recorded combat turn still matches. After a later turn begins it reverses damage only. Both cards remain; replay spends again and creates another Resolution card without rerolling the attack or critical confirmation. The follow-up below records limitations and validation.

### Undo scope across combat chat cards

The Resolution card owns attack Undo; the Attack card retains the original roll for retargeting and replay. The Move Action Spent card has its own Undo operation (§10.6). Story U owns ammo recovery through the Combat Tracker (§10.9).

---

## §10.8 Chat Card

The two-card Attack → Resolution chain is described in §10.7's "GM-gated attack resolution" — mirroring `buildSaveCard()`'s precompiled-Handlebars pattern (**not** the old `renderTemplate()` server-fetch approach, removed by the Vue migration). This section covers each card's content and template.

### Attack card content
- Attacker name + weapon name
- Attack roll: formula + dice result + total (modifier breakdown via `appendModifierBreakdown()`)
- One row per target: name + status ("Pending" / "Hit" / "Miss" once resolved) + an **Apply** button (`data-action="apply-attack"`, disabled/hidden once that row is `resolved`)
- A **Change Target(s)** button (`data-action="retarget"`, GM-only) that re-syncs the unresolved rows to the GM's current canvas target selection (§10.7's "Retargeting")

```typescript
// src/dice/rollMessages.mts — sibling of buildSaveCard()
export async function buildAttackCard(
  context: UseActionContext,
  attackRoll: D20Roll,
  result: ActionResult,
  targets: ActorSrd35e[],
  pending: { resolvedDamageFormula: string | null; damageBonusTerm: string; critMultiplier: number; isCriticalThreat: boolean }
): Promise<ChatMessage> {
  const template = await getTemplate('attack-roll-card'); // precompiled .hbs?raw + Handlebars.compile({ preventIndent: true })
  const content = template({
    actorName: context.actor.name,
    weaponName: context.item.name,
    attackRoll,
    result,
    targets: targets.map(t => ({ targetId: t.id, targetName: t.name, resolved: false })),
  });
  const finalContent = appendModifierBreakdown(content, attackRoll);

  return attackRoll.toMessage({
    content: finalContent,
    speaker: ChatMessage.getSpeaker({ actor: context.actor }),
    flags: {
      srd35e: {
        attackCard: {
          actorId: context.actor.id,
          itemId: context.itemId,
          actionId: context.actionId,
          weaponName: context.item.name,
          damageType: context.action.damage?.type ?? null,
          attackTotal: attackRoll.total,
          nonLethal: result.nonLethal ?? false,
          hand: context.hand ?? null,
          // Filled in by useAction() right after this card posts, once the action economy has actually
          // been spent (§10.7 "Undo (resolution card)") — null for a `free: true` action, since there's
          // nothing to refund. Threaded onto the Resolution card so its Undo button can reverse both
          // the damage *and* the spend in one click.
          actionEconomySpent: null as { standardActionSpent: boolean; hand: 'main' | 'off'; babSpent: number } | null,
          targets: targets.map(t => ({ targetId: t.id, resolved: false, hit: null })),
          // Snapshotted from the action at post time (§10.7 "Action Chain") — advanceActionChain()
          // resolves the action instance back through actionUuid rather than a stored object reference,
          // and stepId is fixed to whatever chain[0].actionId was when the card posted.
          actionUuid: buildActionChainId(context.actor, context.action),
          stepId: context.action.chain[0]?.actionId ?? 'damage',
          ...pending,
        },
      },
    },
  });
}
```

Template: `src/dice/templates/attack-roll-card.hbs` (naming matches `save-roll-card.hbs`).

### Resolution card content
- Attacker name + target name + weapon name
- Final defended AC (or touch AC, or "No Check") the attack was resolved against, and the roll mode used
- Which Combat Status/Overrides toggles applied (e.g. "Flanking, Total Defense") — a compact summary, not the full dialog re-rendered
- Concealment miss-chance roll result, if a concealment percentage was set ("Concealment: rolled 62, needed >20 — hit stands")
- Hit/Miss verdict (and crit-confirmed indicator, if applicable)
- On a hit: the damage roll and an Apply Damage button, followed by Undo once applied.
- **Undo** (`data-action="undo-resolution"`) is available to the GM or target owner for applied damage or a miss with spent resources; see §10.7 for refund and replay behavior.

The following code sketch describes the original design and is superseded by the attack correction follow-up.

```typescript
// src/dice/rollMessages.mts — sibling of buildAttackCard()
export async function buildResolutionCard(
  actor: ActorSrd35e,
  target: ActorSrd35e,
  attackCard: AttackCardFlags,
  dialogResult: RollDefenseDialogResult,
  outcome: { hit: boolean; criticalHit: boolean; effectiveAc: number },
  damageRoll: DamageRoll | null
): Promise<void> {
  let appliedAmount: number | null = null;
  if (outcome.hit && damageRoll) {
    appliedAmount = damageRoll.total;
    await target.takeDamage(appliedAmount, { damageType: attackCard.damageType, nonlethal: attackCard.nonLethal, source: actor });
  }

  const template = await getTemplate('resolution-card');
  const content = template({
    actorName: actor.name,
    targetName: target.name,
    weaponName: attackCard.weaponName,
    attackTotal: attackCard.attackTotal,
    dialogResult,
    outcome,
    damageRoll,
    appliedAmount,
  });

  await ChatMessage.create({
    content,
    speaker: ChatMessage.getSpeaker({ actor: target }),
    flags: {
      srd35e: {
        resolutionCard: {
          actorId: actor.id,
          targetId: target.id,
          hit: outcome.hit,
          nonlethal: attackCard.nonLethal,
          appliedAmount,
          // Carried straight through from the attack card (§10.8) so Undo can refund the attacker's
          // spend without needing to re-look-up the original attack — null when the action was free
          // or the attack card's spend hadn't landed yet for some reason; either way, nothing to refund.
          actionEconomySpent: attackCard.actionEconomySpent,
          undone: false,
        },
      },
    },
  });
}
```

The current templates and handlers live under `src/dice/chatCards/attackRollCard/` and `src/dice/chatCards/resolutionCard/`.

---

## §10.9 Ranged Attacks & Ammo

### Delivery boundary: Story F projectile/ranged, Story T thrown

Story F owns projectile attacks and the generic/shared ranged behavior used across ranged attack types; Story T owns the thrown-specific leaf and behavior built on that shared infrastructure. Projectile authoring, preparation diagnostics, selected-ammo expenditure, ranged provocation and the shared attack/defense/resolution flow are implemented with focused regression tests and approved user-led Foundry testing. Ammunition recovery belongs to Story U.

Current runtime composition: `WeaponAttackDataModel` → abstract `RangedWeaponAttack` → concrete `ProjectileAttack` (`projectile_attack`). A dedicated thrown leaf is a later deliverable, not a property-based alias for projectile attacks. `thrown_attack` is deliberately not registered or offered for authoring until its own model exists.

Implemented through the roll-dialog boundary:
- `Creature.useAction()` dispatches `PrepareActionContext()` through the concrete attack constructor, so projectiles use DEX for attack rolls. Shared availability checks preserve free attacks, inactive-combat use, prepaid charge handling, and valid action-tier substitutions.
- Ranged range-increment penalties are included in per-hand attack modifiers when both placed tokens are available. Untargeted or actor-only attacks remain allowed with an explicit range-not-calculated warning; the user applies any needed penalty with the existing situational modifier. Unknown range is not treated as a measured zero.
- Maximum-range violations are advisory, not cancellation conditions. The roll-dialog banner recalculates the warning when target distance changes, and the final warning is snapshotted on the initial Attack card without duplication. Other precheck warnings remain intact, including the warning when token geometry cannot be measured. Warnings do not change existing resolution permissions or require acknowledgment; an otherwise-authorized player may still proceed, and the GM can see the warnings and intervene. The shared Roll Defense Dialog also receives the card's warnings.
- Melee-only modifiers are separated from shared/ranged modifiers; defensive fighting remains shared. Projectile fields include `isAmmoRequired`, `allowedAmmoBaseTypes`, and `strRating`, with ranged property/STR-damage hooks.
- Ammunition matching uses original, case-sensitive compendium base names (e.g. `Arrow`, `Bolt`, `Sling Bullet`), not lowercase enum literals. `allowedAmmoBaseTypes` accepts nonblank names independently of current cache membership. Ammo and base-weapon sheet selectors retain saved missing selections locally while loading/refreshing, without adding them to the shared cache or writing to the document.

### Ammo item type


`Ammo` is a stackable physical item type (extends `PhysicalItem` directly, not `EquippableItem` — ammo isn't worn/wielded) with `quantity`, `recoveryChance`, and `ammoType` (a base ammunition name, matched against a projectile action's `allowedAmmoBaseTypes`).

**Implemented schema/registration**: the Ammo document, schema, sheet, and manifest registration shipped in the preceding ammo branch. Story U replaced `system.isAlwaysRecoverable` with `system.recoveryChance` and added a tested d100 calculation. Actor ammo contributions, projectile selection validation and consumption are implemented; recovery integration remains in Story U.

**Ammo base types**: compendium ammunition marked `system.isBaseAmmoType` defines a type by its source name; other ammunition selects that name in `system.ammoType`. A separate cache supplies live sheet and container-filter options, refreshing on base ammo creation, rename, flag change, or deletion. Actor contributions and container acceptance use the same source-name-or-selection rule.

### Container item-type filtering, Quiver, and currency toggle

**Implemented on the quivers branch**: `ContainerSystemModel` exposes container classification, item-type/subtype allow-lists, and a currency toggle. These are reusable Container capabilities; Quiver is a preset, not a new item type.

**`containerType: 'bag' | 'quiver' | 'purse'`** (default `'bag'`) — selected in `ContainerSummary.vue`. Quiver classification is independent of the item allow-list; `ContainerStore.isQuiver` derives from `containerType === 'quiver'`. There is no persisted `system.isQuiver` boolean. Purses reject all item drops and always enable currency; their sheet hides item filters, the currency toggle, and the item inventory.

**`allowedItemTypes: string[] | null`** (nullable `SetField`, `choices: PHYSICAL_ITEM_TYPES`, `initial: null`; runtime `Set<ItemType> | null`) — a non-empty set restricts item drops to those types. `null` and an empty selection are unrestricted. `AllowedItems.vue` provides a multi-checkbox list; clearing every type writes `null`.

**`allowedItemSubtypes`** (`SchemaField` containing independent `weapon`, `ammo`, and `container` nullable `SetField`s, each defaulting to `null`; source values are arrays) — optional further restrictions by weapon base name, ammo type, or container type. Each item's acceptance check uses only its own type's set; a null/empty set is unrestricted for that type. Identical names across types do not share selections. `AllowedItems.vue` writes each subtype field independently and clears all selections belonging to an unchecked type, including weapon names no longer in the compendium cache. Clearing every allowed type writes `null` to the type allow-list and all three subtype sets. Each subtype list uses its own view-aware getter and updater, preserving masks and field overrides on the real nested paths. Weapon options come from compendium items marked `system.isBaseWeaponType`; an ordinary weapon is matched using `system.weaponBaseType`, while a base weapon uses its name. The base-name cache deduplicates index loads and is invalidated when a compendium base weapon is created, renamed, toggled, or deleted. Mounted weapon selectors and container weapon filters subscribe to invalidation and refresh without remounting; superseded loads cannot overwrite current options, and subscriptions are removed on disposal. Cache refresh preserves stored selections rather than silently widening restrictions. Refresh failures are reported without clearing valid options.

`Container.canAddItemToContents()` checks purse restrictions, item type/subtype restrictions, and the existing weight limit, with a UI warning on rejection. Capacity checks share the containment AE contribution calculation: nested containers contribute raw shell weight times quantity plus all contents, including coins and weightless contents. An existing contribution is replaced rather than counted twice. Both container-sheet and inventory-table drops use `addItemToContainer()` to validate before mutation. Equippable Items that will be moved or copied are validated using an ephemeral, prepared unequipped projection, preserving active-effect weight calculations without changing the source or creating a loose copy on rejection. Copies are projected in their destination parent context without reusing the source ID; linked originals retain their identity for contribution replacement. Successful insertion clears equipment slots, including inactive slots on uncarried Items, while reference-only compendium templates remain unchanged. World containers link world Items; actor-owned containers recursively copy external Items onto the owning actor before linking.

**Stocked templates and transfers**:
- World and compendium containers can reference compendium Items through containment AEs. These references never write the source Item's `containerUuid`, carried/equipped state, or other data; a locked source pack is permitted. Only the destination pack must be writable. Removing a reference removes that bag's AE, not the source Item; inventory rows do not offer template destruction. Drop and compendium-reference removal handlers refresh the hosting document store, keeping expanded contents current after cache eviction even when ancestor contributions do not change.
- Changes to referenced pack sources (quantity, weight, price, currency settings/stacks, or contribution effects) refresh loaded referencing bags and propagate through both pack-reference and backlink ancestors. UUID-scoped subscriptions survive cache eviction and are removed with their containment effects or containers. Newly GM-loaded bags catch up against their current sources. Only the initiating client performs update-triggered writes. Locked destination packs remain unchanged and are explicitly reported if their contributions are stale; writable destinations still refresh even if another target fails.
- Importing a stocked compendium container through the Items directory or an actor inventory creates independent contents recursively, preserving quantities and remapping containment AE references and child backlinks to the new world/actor UUIDs. Ordinary world-container composition retains pack references instead of instantiating them.
- Exporting world-only contents into a compendium, or dropping a stocked world Item onto a compendium container, prompts before any writes. Cancel aborts the entire operation; confirmation copies world-only contents into the destination pack and container folder, preserving world originals and existing cross-pack references. Replacing an existing exported container is supported; previously referenced Items are preserved rather than deleted.
- Creation plans resolve all contents and reject missing Items or cycles before persistence. Forward traversal of containment AE references catches template cycles even when there are no source backlinks.

**Authoring workflow**: create an ammunition Item with the desired quantity (e.g. 20 arrows), compose a quiver with that world Item or an existing pack template, and export the quiver. Confirm copying any world-only contents beside it. Import the stocked quiver into the world or an actor to obtain independently editable contents without changing the template.

**`allowsCurrency: boolean`** (default `true`) — controls visibility of `ContainerInventory.vue`'s coin field and whether held coins contribute to contents weight/value. Disabling it preserves the stored coin stacks; re-enabling restores their contribution. Purses force the effective value to `true`. Changing `allowsCurrency` or `containerType` on a nested container resynchronizes its parent containment AE and propagates weight/value rollups through all ancestors, keeping capacity checks current.

**View-aware layout**: container classification, its label, and inventory/filter visibility follow the view-aware `containerType`. A Bag masked as Purse hides item inventory and filters; a Purse masked as Bag shows them. Coin-field visibility follows view-aware `allowsCurrency`, except that a displayed Purse always shows currency. This supports hidden item or coin compartments without changing stored classification, containment acceptance, or contribution calculations.

**Base-weapon selector**: selector visibility follows view-aware `isBaseWeaponType`, matching its checkbox in Edit/Play/True modes. Both fields share a `FormGroupSection` whose permission controls target `system.isBaseWeaponType`; individual permission controls are hidden. The section governs shared visibility, and the selector inherits the flag's editability while retaining its own field restrictions. Masking and permission-driven layout changes do not modify the stored flag or base association.

**Contents refresh**: containment AEs are authoritative for membership as well as rollups, including world-item references. They are hidden bookkeeping effects, not editable effect rows. Inventory contents are loaded asynchronously with `getContents()` and published only as resolved Item documents; row stores must never receive compendium index entries. `getContentsSync()` is for already-loaded documents and rejects index entries. Async refreshes ignore superseded results. Explicit contents passed to `InventoryListTable.vue` must not be re-filtered by the source item's `containerUuid`: AE creation refreshes the bag before that source update finishes. Cycle prevention resolves the target and each ancestor asynchronously by UUID, not from the contents list, so a parent cannot be dropped into its descendant. Table drops refresh the hosting document store after insertion, including row-scoped compendium inventories whose cached document was evicted.

**Deviation / pending scope**: the original All/None/Specific `MultiOptionToggle`, independent persisted `isQuiver` flag, and empty-container advisory were not implemented. The current checkbox UI has no None state; clearing type selections remains unrestricted. The empty-container advisory is not part of Story F, and no None state is being added for ammo requirements (`isAmmoRequired` is the action-level control). These container foundations do not complete projectile/thrown execution, ammunition selection validation, consumption, or recovery.

### Ammo eligibility & the item-contribution route

`Ammo` items contribute themselves into a new derived array, `system.attacks.ammoOptions`, on the carrying actor — via the same no-backing-document "item contribution" route `PhysicalItem`/`EquippableItem` already use for carried-weight/equipped-status contributions (`ItemSrd35e.getContributedActorChanges()`; conceptually the same "item announces something about itself to its holder" shape as `Container`'s containment-AE pattern, just without a persisted AE document). `Ammo.getContributedActorChanges()` pushes a `system.attacks.ammoOptions` entry (`{ itemUuid, name, ammoType, quantity }`) for itself whenever it's eligible:

- **Eligible for the choice list**: unbroken ammo with `isCarried === true`, either loose (`containerUuid === null`) or in an unbroken, carried quiver on the same actor. Include zero-quantity stacks so the player can see they are out; only stacks with positive quantity are viable for consumption. An unresolved container produces a preparation warning and is not treated as loose ammo.
- **Not eligible**: carried but nested inside a non-quiver container (a locked chest, an unrestricted backpack) — not quick-access enough to draw from mid-combat. Must be moved out (or into a Quiver) first.

### Ammo selection in the Attack Roll Dialog

**Implemented**: when a projectile action has `isAmmoRequired === true`, `ProjectileAttack` filters `system.attacks.ammoOptions` by membership of `ammoType` in `allowedAmmoBaseTypes` and passes those options to `RangedAttackRollDialog`. The dialog shows the choice even when empty, includes zero-quantity stacks and their quantities, and returns the selected UUID; `isAmmoRequired === false` omits it.

**Expenditure**: after the attack card is posted, the active GM serializes expenditure per attacker and revalidates the selected stack against the current actor options and allowed types. Queued expenditure and refunds recheck active-GM authority before starting; this does not make an already-running operation transactional across GM failover. Unavailable, unselected, stale, or depleted ammunition adds an advisory to the Attack card without consuming a stack; a successful replay removes that advisory while preserving other warnings. The attack and resolution cards snapshot the selection and expenditure outcome.

### Range, attack modifiers & ammo consumption

- **Range penalty**: range-increment penalty is `-2` for each increment beyond the first, using the action's `rangeIncrement`. On square grids, range is measured between the closest squares of the attacker's and target's footprints; other grids retain center-to-center measurement. The first increment includes its exact endpoint, and the maximum range includes the endpoint of the last permitted increment. Add an editable target-distance field to the ranged Attack Roll Dialog, populate it from measured token distance when available, and default it to 10 ft when there is no target. Editing distance updates the range modifier immediately. If target geometry cannot be measured, retain a manual distance entry and surface the existing warning.
- **Firing into melee**: when a ranged attack's target is engaged in melee with a visible creature sharing the attacker's token disposition, apply the automatic −4 penalty. Engagement is detected when either participant's current top-level melee reach threatens the other, using footprint geometry on square grids and the existing localized-distance reach check on other grids. No automatic detection is made without placed tokens or opposed dispositions. Present it as an auto-detected combat-status toggle so it can be corrected in the dialog.
- **Ammo consumption**: on a projectile action requiring ammo, decrement 1 from the selected `Ammo` item's quantity per attack attempt (hit or miss). Carry the selected item reference through the Attack card and resolution. If ammo is unavailable, unselected, stale, or depleted, allow the attack but add the existing violation to the Attack card and do not consume a nonexistent/empty stack. Resolution Undo restores the recorded shot, including after the combat turn changes; replay revalidates and spends it again. The Attack card's `ammoSpend.status` is the single record of the shot (`pending` → `spent`/`unavailable`/`waived` → `refunded`), so repeated Undo refunds once. Only the active GM writes ammunition, so no per-stack lock or receipts are kept (see [Accepted edge cases](#accepted-edge-cases-story-fu-ammunition)). An unsettled expenditure blocks defense and reports that GM recovery is required.
- `isAmmoRequired` is the action-level flag: `false` omits the ammo choice and skips consumption. Thrown weapons consume their own item quantity under Story T.

### Ammo recovery — Story U

Ammo recovery is separate from Story F's projectile attack lifecycle and is implemented in Story U. `system.recoveryChance` is an integer percentage (0–100, initial 50). Ordinary ammunition that hits is destroyed; missed ammunition is eligible for recovery using its per-item chance. A 100% chance also makes hit ammunition recoverable.

The recovery queue is stored on the Combat document at `flags.srd35e.retrievableAmmo`, keyed by attack attempt ID; each entry keeps the owner, exact item, item name, and recovery chance. Keyed writes merge server-side, so concurrent shots need no lock, and grouping by owner and item happens only when recovery runs or a view needs a count. Tracking is limited to party-member attackers (`system.settings.isPartyMember === true`) and survives turn/round resets. A spent shot enters the queue as a presumed miss when the attack card is created; a later hit (reported by `ProjectileAttack#_continue`) removes exactly that shot unless its chance is 100%. If recovery has already consumed the shot before a late hit, nothing further is removed.

Add a world setting to disable ammunition tracking. When disabled, attacks neither require, select, nor consume ammunition and do not track recovery; shots queued before it was disabled are ignored (ending combat uses the normal flow, the tracker recovery button is disabled, and recovery does nothing). A separate GM world setting controls automatic recovery, default `true`. When enabled, resolve the queue at combat end; when disabled and the queue is nonempty, offer Recover and End, Ignore and End, or Cancel.

The GM-only Combat Tracker recovery button is disabled when the queue is empty or recovery is pending. A synchronous per-tracker reactive guard prevents rapid clicks from starting duplicate recoveries; Vue renders the disabled state, and completion refreshes availability from the current queue even after a failure. Manual recovery resolves and clears the current queue, so later shots can be recovered separately; shots whose stack no longer exists are discarded with a GM warning. Each recovery posts a detailed chat card with Undo: during combat, Undo reverses recovered quantities and re-queues the recovered shots; after combat ends, Undo reverses quantities while retaining the card's results for reference. If an attack is undone after its shot was recovered, the ammunition is refunded twice; the active GM receives a warning naming the stack and can correct the quantity manually.

For party-member attacks outside combat, automatically resolve per-shot recovery when the attack is spent if automatic recovery is enabled; otherwise, do not recover out-of-combat ammunition. As with the combat queue, assume a miss until defense resolves. If a later hit makes an automatically recovered shot ineligible, remove it from the original stack without taking the quantity below zero. Recovery and attack Undo update the original Ammo stack quantity.

#### Accepted edge cases (Story F/U ammunition)

Only the active GM writes ammunition, and these paths deliberately use no locks, receipts, or per-shot reconciliation. The rare outcomes this allows are tracked as [KI-001–KI-009 in the known-issues register](../../known-issues.md#ammunition-poc10-stories-f-and-u).

---

## §10.10 Attacks of Opportunity

### Bonus-round foundation and reaction flow

Story O provides reusable bonus-round sequencing in the combat tracker, designed for granted actions beyond AoOs and future surprise-round use. It does not implement surprise rounds or marshal abilities. Pending sequences have stable IDs and persist independently of the currently active normal turn. Custom sequences may repeat the participants' grants for several rounds, with a separate budget for each participant and round. Rewinding restores the earlier position without undoing spent resources or actions. After the last turn the sequence remains active until a GM explicitly ends it. Players may end their own bonus turns under the normal permission rules. A bonus sequence must not advance the normal turn, reset its action economy or movement session, or trigger normal turn-duration expiry. The tracker replaces the normal turn list with the ordered bonus participants and their available action pips; it transitions back to the normal list on completion.

Story G creates a **public** chat card for each provoking action, including the bonus-round ID and eligible combatants. An owner may opt in for their combatant, and the GM may act for them. The GM starts the round with whoever has opted in; others are treated as declining. Starting later, even turns later, is allowed, and the card still addresses its own round. Public names and eligibility can reveal information; this is accepted for the initial version.

**Nested reactions**: An action taken during a bonus sequence can provoke. For example, a granted move can leave a threatened square. Only one sequence may be **active**, so unrelated sequences cannot run concurrently. Starting a reaction sequence while another is active **suspends** the parent sequence on a stack. That includes provoked actions from AoO rounds, which can nest further. On ending the reaction sequence, the tracker resumes the parent at the same round, participant and budget, not the normal turn. Spent actions and movement in the parent budget remain spent. Future movement-ending results must also handle movement performed within a bonus budget. The parent cannot advance, end or be edited while suspended. Ending normal combat requires the whole stack to be resolved or explicitly ended. Story O's single-active rule applies only to the top of the stack. Story G owns this extension.

Check AoO availability at card creation, opt-in, round start, and before committing an attack. Movement out of multiple squares threatened by the same combatant in one combat round creates only one opportunity for that combatant, even across separate drags or movement budgets; other reactors and separate non-movement provoking actions remain eligible. The selected reaction is one eligible melee attack at full normal attack bonus without spending ordinary turn actions or iterative BAB. When the GM ends the bonus sequence, settle only committed AoOs against the original combatant's pool; cancellation or declining must not spend an AoO, and retry must not spend it twice. Exact authority, concurrent updates, stale eligibility, and recovery after reload require design and verification; the previous client-only prompt model is superseded.

### Detection and historical movement

Movement provokes when the creature **leaves** a threatened square, not merely when it enters one. A 5-foot step does not provoke; Withdraw protects the starting square, not later threatened squares. Standing up is a separate non-spatial provoking action. Projectile attack execution supplies the ranged-provocation signal in Story F; Story G consumes it to create opportunities. `provokes` is useful metadata, but the existing blanket Withdraw `false` and the non-spatial stand-up flow require explicit handling.

Committed projectile attacks signal the active GM after action and ammunition settlement, including attacks that do not require ammunition. Detection requires a combatant token on a square-grid combat scene; other cases remain manual. Each attack attempt has a distinct provocation, duplicate signals are ignored, Undo invalidates pending opportunities, and replay can create a new opportunity. Projectile attacks cannot be used as AoO responses.

AoO response eligibility is separate from provoking: `ActionDataModel.canBeUsedAsAoO` defaults to `false`; `MeleeWeaponAttack` defaults to `true`, while projectile attacks are explicitly `false`. Future thrown attacks are also `false` by default. Other action types may opt in through their own schema or authored action data.

Movement completes before reactions. Record provoking positions in path order, with each threatening combatant assigned to its **first** qualifying position for that movement. Resolve different positions in path order and combatants at the same position in initiative order. A later action that provokes creates its own bonus round. Attacks against a moved target use its recorded position for the opportunity; simply validating against its eventual position is insufficient.

**Detection implementation (cycle three; approved)**: `combat/aoo/detection.mts` observes the existing token movement lifecycle and committed standing chat cards. The active GM serializes writes to `flags.srd35e.aooProvocations` through Story O's per-combat queue. Records retain token identities, movement IDs, bonus-budget identity, historical footprints/positions and path/initiative ordering. An automatic 5-foot step retains a protected record: extending it into ordinary movement promotes the original opportunities rather than checking only the extension. Native movement Undo removes the affected segments and restores protection when only the protected prefix remains. Large tokens check vacated footprint squares; Withdraw excludes its starting footprint. Detection reads eligible melee reach only from `creature.system.actions`, never by searching Items; weapon-specific reach metadata stays off generic `IAction`. Visualization settings do not disable mechanical detection.

`requestRangedProvocation(messageId, attemptId)` is the Story F integration point after attack commitment. Its GM-side consumer validates the attack message, source token, ownership and currently indexed projectile action, then records a stationary opportunity idempotently per attempt. Story G creates public cards and pending bonus rounds from those opportunities.

**Cycle-three validation**: Isolated `build:dist` passed, including lint/typecheck; 124 focused unit tests passed. Real-Foundry coverage verifies a protected step extended across two opponents retains the original first opportunity, standing provokes without movement, display settings do not disable detection, detection does not spend AoO pools, and records persist after reload. The two existing equipment/index-refresh and token-specific availability E2E cases also passed. The standing test uses the instantaneous-action HUD helper rather than waiting for a staged movement action that immediately resets.

**Public opt-in cards (cycle four; approved)**: Opportunity records and their pending bonus rounds are saved together. Each public card stores its own combat/round identity; owners can opt in or withdraw for their combatants, and a GM can act for any eligible combatant. The active GM serializes authenticated responses and treats duplicate opt-ins idempotently. Creation, opt-in and start check the original token identities, current indexed eligible actions, effective AoO count, Total Defense and remaining shared pool. Starting filters to still-eligible opted-in participants in the recorded path/initiative order, grants one AoO each, and preserves normal turn resources. It neither reserves nor spends an AoO.

Pending AoO rounds are controlled through their cards rather than the generic editable bonus-round planner. Cards re-render from authoritative Combat state through native chat-message refresh, including on reload; changing an old card never acts on the newest pending round. Protected/cancelled movement records and started/completed rounds no longer accept responses. A ready-time recovery recreates missing pending cards without duplicating existing messages. Cycle six extends activation to reactions provoked by the current bonus turn; unrelated sequences remain blocked.

**Cycle-four validation**: Isolated `build:dist` passed, including lint/typecheck, alongside 149 focused unit tests. Two real-Foundry tests verify protected-step promotion creates one public card, standing creates a separate card, opt-in survives reload, an older card starts its own round while leaving the later one pending, normal turn position is unchanged, and an owning player's socket request updates the GM's card and starts only the selected participant. Unit tests cover concurrent owners, duplicate responses, unauthorized users, exhausted/ineffective pools, removed indexed actions, cancelled records and generic-planner bypass prevention.

**Historical attack execution (cycle five; approved)**: Detected AoO turns automatically bind attacks to their original provoker token, regardless of current canvas targeting. The chosen melee action must still exist in `creature.system.actions`, and its current reach must cover that reactor's recorded first opportunity, including reach-weapon dead zones. Reach and high-ground auto-detection use recorded positions without moving either live token. The active GM revalidates the original provocation, token identities, current eligibility/pool and exact target at reservation and commitment; a changed/cancelled opportunity cannot silently become a different attack. Receipts persist the authoritative historical snapshot and prevent another attack for the same provoking action even if shared capacity remains. Bound attack cards do not offer retargeting. Manually granted AoO turns without a detected source retain their explicit target-selection flow.

The existing commitment path spends one shared AoO once and no normal actions or iterative BAB; cancelled dialogs do not reserve or spend. Suspension/resumption is cycle six; final combined robustness verification remains cycle seven. This does not implement movement-ending attack results or rewind historical conditions.

**Cycle-five validation**: Isolated `build:dist` and the final typecheck pass. All 93 focused unit tests pass across AoO detection/history/cards, bonus-round authority/budgets/navigation, HUD discovery and melee reach. A real-Foundry integration test completes movement out of current reach, opts in/starts its reaction round, attacks from the AoO HUD without selecting a target, verifies full BAB and the persisted original position/elevation, confirms there is no retarget control, preserves normal-turn actions/BAB and the mover's destination, and disables a second attack even with shared AoO capacity remaining. Authority tests reject wrong targets/provocations and changed cancellation, index, reach, pool, effective count, Total Defense and historical-position state after reservation. Existing manual bonus attacks/AoO grants retain their unit coverage. The long HUD integration uses a supported viewport to avoid the native hotbar intercepting the palette, and a slow-test budget for its measured multi-stage software-rendered Foundry workflow; no forced click or fixed sleep is used.

**Nested reaction suspension (cycle six; approved)**: Bonus rounds persist a `suspended` status and child-to-parent `parentId` in the same Combat flag array. Starting an AoO during another sequence requires its original provocation to name the current participant and current parent budget; unrelated or stale-source rounds cannot interrupt. Pending parent operations block suspension. Child activation initializes only the child's budgets and atomically suspends the parent. Ending a child completes it and resumes its immediate parent in the same write, preserving the parent's round, participant, statuses, budget IDs, action spending and movement session. The same transition supports recursive LIFO nesting without normal-turn hooks.

Suspension and resumption each increment the parent revision so pre-interruption dialogs/requests cannot become valid again after resumption. End controls carry their displayed sequence ID and revision, preventing duplicate/stale requests from ending the newly resumed parent. Suspended parents cannot advance, rewind, end or be edited. The tracker displays only the stack top, with a reminder that ending a child resumes its parent. Encounter End and direct encounter deletion are blocked until all active/suspended sequences have been ended. Persisted orphaned/cyclic suspension state raises an explicit error rather than falling back to normal combat.

**Cycle-six validation**: Isolated `build:dist` passes lint, typecheck, pack validation and bundling. All 75 focused tests across nine files pass. State/store/tracker tests cover recursive LIFO resume, unchanged budget/movement and parent position, suspended-parent mutations, stale/duplicate End controls, unrelated sources, pending operations and invalid persisted stacks; neighboring attack/authority/HUD regressions also pass. A real-Foundry test creates a move-only grant through the planner, moves out of threat, opts into and starts its AoO card, reloads while the parent is suspended, and ends the child through the tracker. It verifies the original participant/budget resumes with the move still spent, the movement session is unchanged, and the normal turn/economy is unchanged. The participant toggle is operated through its visible slider, not its intentionally zero-size checkbox.

**Combined robustness (cycle seven; approved)**: Undo Stand Up now immediately invalidates its outstanding AoO opportunity at display, opt-in, start and attack commitment, even before queued cleanup runs. The active GM serializes durable cancellation and recovers interrupted cleanup on ready. Deleting an announcement alone is not action Undo; cancelling an outstanding opportunity does not refund or rewind already committed reactions. Other pending provoking actions remain independently usable.

**Movement and card refresh follow-up**: Retain later movement snapshots for Undo reconciliation while gating each reactor to the first qualifying movement opportunity against that token in the combat round. Undoing an uncommitted earlier movement can make a later opportunity available; undoing movement does not erase a committed reaction. Refresh only affected visible pending AoO cards, update them once when they close, and react to actor- and item-owned Active Effect changes. Closed cards can reopen if their source becomes pending again. Broader chat-card lifecycle design remains on the [wishlist](../post-release/WISHLIST.md#combat-chat-card-lifecycle-and-hydration).

**Cycle-seven validation**: All 257 combined regression tests across 24 suites pass, covering concurrent owners/start clicks, ownership changes while queued, stale rounds/revisions, removed or replaced tokens, changed target actors, scene/disposition changes and indexed-action removal. The unchanged `bonusRoundStandUp.test.mts` suite hangs during import; the same hang was reproduced on the approved cycle-six commit in a temporary worktree, so it was excluded from this run and left unchanged. Isolated `build:dist` passes lint, typecheck, pack validation and bundling. Five combined real-Foundry tests pass: protected-step promotion plus standing Undo and reload; a player sees both eligible reactors but can opt into only their own; nested movement suspension/reload/resumption; historical attack receipt, target and spending persistence across reload with duplicate use disabled; and token-specific pool/condition display refresh. The development bundle is deployed with all six existing packs preserved. At that validation point, ranged-provocation production remained Story F, restricted Charge/Withdraw remained Story B follow-ups, and movement-ending outcomes were planned for Story P; the latter are now deferred to alpha.3.

**Attack correction follow-up (implemented; limitations remain)**: Undo reverses applied damage and normally refunds the attack's expenditure in the same combat turn. Later-turn Undo reverses damage only. Both cards remain; replay spends again. Players can retarget their own normal attacks; only the GM can override a detected AoO target, using current positions. Attack and critical-confirmation rolls, including high ground, stay locked. An isolated build and four real-Foundry tests passed for normal correction, AoO correction during and after its reaction, and later-turn Undo/replay; 139 focused unit tests passed.

**Correction limitations**: Multi-target resolutions and interrupted operations with uncertain mutations require manual GM recovery. Non-AoO bonus-attack replay is restricted to its original active bonus turn. Turn snapshots identify round, turn index and combatant, but cannot distinguish a turn that was advanced and then rewound to the same position; concurrent turn advancement can also race a refund or spend. Avoid navigating combat during correction and check resources manually after rewinding until turn and economy mutations have authoritative fencing.

Story Q provides threat geometry for visualization and reuse; it does not detect provoking actions. Story G detects movement and non-spatial opportunities, records and orders them, and handles reactions. Initially, automated detection requires a square grid; on gridless or hex-grid scenes, the GM handles opportunities manually. [Support for both scene types is deferred](../post-release/WISHLIST.md#hex-grid-and-gridless-threat-geometry-and-visualization).

The SRD resolves an AoO as an interruption; post-movement resolution is an intentional approximation. Plan for action results that end movement: return the defender to the triggering position, cancel later-position opportunities, and retain other reactions at that same position. If subsequent movement or other later events make automatic correction unsafe, warn and leave correction to the GM rather than rewinding intervening play. [alpha.3 weapon-based trip](../alpha/phase-03-action-system.md#trip) is a planned consumer; until then this is a documented gap, not an assertion that ordinary hits stop movement. Reconciliation with movement history, action spending and Undo is part of the future design.

### GM manual override

The GM can start, skip and end the bonus sequence and opt in for combatants. Separate force/veto controls for overriding the detection itself remain deferred to alpha.3.

### Threatened-square highlighting

Story Q highlights threat relative to selected tokens, not just tokens with a globally hostile disposition: orange for threatened squares, with a GM-only red indication where the threatening combatant has an AoO available. When multiple tokens are selected, combine the threats against them. Initially only friendly and hostile tokens oppose each other; neutral tokens are not automatically treated as opponents. Threat geometry must account for eligible melee reach, including reach-weapon adjacent dead zones, rather than only `SIZE_REACH`. Do not reveal hidden or unseen tokens through the overlay. Where highlights overlap, red takes priority for GMs; players see orange.

The existing world-level `THREATENED_SHOW_SQUARES` setting gates the display. A **Display Emitted Threat** switch in token and prototype-token settings defaults on and suppresses that token's emitted visualization only; it must not disable actual threat or AoO detection. Neither display control conceals names or eligibility on Story G's public card. Story Q supports square grids; [hex-grid and gridless support are deferred](../post-release/WISHLIST.md#hex-grid-and-gridless-threat-geometry-and-visualization).

**Approved world-level display timing**: A game-level choice between **Only in combat** (default) and **Whenever a token is selected** limits full-square coloration to reduce visual clutter. Both modes still require a selected token and respect the existing world enable/disable and per-token emitted-threat controls. This controls visualization only, not Story G's threat/provocation mechanics. Changing the mode and starting/ending combat must redraw or clear the highlights without requiring reselection.

**Confirmed timing scope**: Timing applies to full-square highlights only. The occupied-space badge remains available on selection outside combat.

**Approved overlay implementation**: `threatHighlights.mts` resolves carried weapons' contributed, valid, top-level melee actions, requiring equipment unless the action explicitly opts out. Ordinary action/BAB exhaustion does not remove geometric threat. `threatenedSquares.mts` renders the combined result through `canvas.interface.grid`'s named `srd35e-threat` layer, filters source tokens through viewer-specific visibility, and checks active combatants by token for GM-only red availability. Coalesced hooks refresh selection, token/vision, document, combatant and world-setting changes; release clears the overlay and canvas teardown destroys its layer.

**Approved display controls**: Combat Settings > Automation contains the world-level timing choice, defaulting to **Only in combat**. Combat-only shading requires a started encounter for the viewed scene (or a scene-independent encounter); badges remain available outside combat. Token and prototype-token Identity settings contain the default-on **Display Emitted Threat** checkbox beside disposition. Native form submission saves `flags.srd35e.displayEmittedThreat`; prototype changes affect newly placed tokens without rewriting existing tokens. The flag filters visualization sources only and does not remove incoming warnings on that token or alter its weapon/action data.

**Occupied-space indicator**: Selected tokens whose current footprint intersects an opposing threat also show a crossed-swords badge just above their artwork. Players see orange and the generic localized tooltip "Your current space is threatened." GMs see red only when an available opposing source actually reaches that token. Availability requires both a positive effective `aooCount` and remaining uses in the stored combatant pool, and is suppressed by Total Defense. Applying Flat-Footed after pool refill therefore suppresses GM availability without spending or refilling the pool; removing it restores availability only if uses remain. These restrictions do not remove orange threat geometry or change player warnings. GM tooltips and accessible labels explicitly distinguish available/unavailable AoOs and refresh when availability changes, including an already-open tooltip; players never receive availability text. The user chose tooltip/accessible-label differentiation without an additional visual marker. Each token is checked against its own opponents, not the combined highlight union, so mixed selections cannot warn about their own allied threats. Badges keep a readable screen size through pan/zoom and follow the overlay's visibility, world-setting and cleanup rules. This above-token occupied-space badge is unchanged by Story R; it is distinct from the per-square icon badges described below.

**Threat-display follow-up validation**: 27 focused unit tests, two targeted real-Foundry GM/player E2E tests and isolated `build:dist` (including lint/typecheck) passed. Tests verify live updates to an open GM tooltip and accessible label as AoOs are exhausted, the absence of an extra text marker, and generic player labels even while the same threat is available to the GM. Total Defense application/removal suppresses/restores GM availability without changing threat geometry; player highlight and badge output remains unchanged. The Flat-Footed regression applies/removes the actual condition after pool refill, verifies the effective count suppresses/restores GM availability without changing geometry or remaining uses, and confirms that removing it after exhaustion does not refill the pool. AoO lookup is restricted to the viewed scene (or a scene-independent encounter); a regression test verifies that a matching token ID in another scene's active encounter cannot turn on-selection highlights or badges red.

**Validation**: The initial overlay passed 73 targeted unit tests and the isolated `build:dist`. The occupied-space badge follow-up passed 27 focused badge/melee unit tests, another isolated build and five real-Foundry E2E tests. The final controls passed 37 focused threat/geometry/range unit tests, isolated `build:dist` (including lint/typecheck) and all eight real-Foundry E2E tests from a clean private world. Coverage includes combined selection, equipment/disposition/world-setting refresh, Large reach-weapon footprints and dead zones, token-specific AoO pools, player visibility, badge color/cleanup/tooltip/pan/zoom, timing dropdown persistence and combat start/end refresh without reselection, native token flag save/reopen, incoming warnings with emitted display disabled, and prototype inheritance. Foundry's native placed-token configuration releases selection for its preview; those tests explicitly reselect after saving. An earlier dual-client navigation failure did not recur in the clean full run. All Story Q implementation and combined verification are user-approved.

> **Superseded by Story R**: The full-square colored overlay described above (`canvas.interface.grid`'s `srd35e-threat` highlight layer, `layer.highlightPosition()`) was replaced by per-square icon badges — see below. `buildThreatHighlights()`/`getThreatenedTokenState()`'s square/color *resolution* logic (which square, which color, red-vs-orange GM availability) is unchanged and still the single source of truth; only the *rendering* of that result changed from a solid PIXI fill to a DOM icon badge. The occupied-space indicator above is untouched.

### Per-square threat/flanking icon badges

Diagonal striping (an earlier proposal to combine two highlight colors per square) was dropped in favor of reusing the already-shipped occupied-space badge technique: small, non-interactive DOM icon badges positioned over the canvas via `canvas.stage.toGlobal()`, rather than any PIXI fill, texture, or line-stroke geometry. This sidesteps the problem the stripe proposal was solving (two colors sharing one square) by giving each role its own icon instead of a shared fill.

- **Threat**: any square `buildThreatHighlights()` resolves gets a `fa-swords` icon, colored orange (player-visible) or red (GM-only, when an opposing source has an AoO available right now) — the exact same color/availability resolution Story Q already shipped, just rendered as an icon instead of a fill.
- **Flanking**: in combat, when a token is selected, `fa-people-arrows-left-right` icons (green) mark squares where that selected token would complete a flank against an enemy with an ally **already in position and threatening that enemy**. Do not highlight positions that would require another creature to move into place. Evaluated per selected token, including its melee reach and token size; if its current position qualifies, it's included. This is geometric guidance, not a new pathfinding system. Flanking badges are unconditionally combat-only — independent of the `THREATENED_DISPLAY_MODE` timing choice, which governs threat only.
- **A square can carry multiple icons** (e.g. both threat and flanking at once), rendered side by side in the same badge. The icon-list design is intentionally open-ended — a future generic "hazard" icon (or others) can be added as another slot without reworking this mechanism. Nothing hazard-related is implemented this phase.

**Placement**: Icons sit inside the square, not as a color wash — upper-left corner by default. A world setting (`SQUARE_BADGE_CORNER`, exposed in Combat Settings) lets the GM choose any of the four corners or the center instead, applying to every per-square badge.

**The flanking bonus itself (+2 to melee attack rolls) is in scope for poc.10**. The attack roll dialog's existing Flanking checkbox is pre-checked when detection is reliable and remains manually overridable. For delayed AoOs, use historical positions where sufficient information is available; if flanking cannot be determined reliably, leave the checkbox for the player to set manually rather than guessing from current positions. Extended flanking abuse-prevention (e.g. Improved Uncanny Dodge negation) is out of scope, deferred alongside other flanking-sensitive feats/abilities.

Badges remain gated by the existing `THREATENED_SHOW_SQUARES` setting. Story R owns flanking geometry, the attack bonus and the per-square icon-badge visualization (including the now-shared rendering of threat squares).

---

## §10.11 Sheet & Canvas (HUD) Triggers

### Token HUD attack-trigger row

A new bottom row of controls on the token, alongside Foundry's existing left/right HUD columns — not reusing the right column's Movement Action control, but following the same interaction pattern: a single button that expands into a list on click, rather than one HUD-row button per weapon. Three controls in this row:

- **Weapon Attacks** — expands to top-level weapon actions from the prepared `creature.system.actions` index (§10.3/§10.4). Carry/equip eligibility is applied during projection, not repeated in the HUD. A dual-wielding character sees separate entries for the main-hand and off-hand actions. Entry enabled state follows `canUseHandAttack()` using the indexed wielded hand and active normal/bonus budget. Selecting an entry invokes its indexed item/action IDs through `actor.useAction()`. Generic Throw remains future Story T work.
- **Combat Maneuvers** — currently exposes **Total Defense** (§10.7). Trip and other maneuvers remain alpha.3 work.
- **AoO Attacks** — available on the reactor's bonus turn; lists only actions with `canBeUsedAsAoO === true`. The reactor chooses an action on their turn, not when opting in. AoO execution spends the shared AoO pool only when the attack is committed; it does not spend ordinary actions or iterative BAB.

### Sheet weapon-row trigger

```vue
<button v-if="weapon.system.isCarried" type="button" class="field-control-btn" @click="onAttack(weapon.id)">
  <i class="fas fa-sword" />
</button>
```

Unlike the HUD row, the sheet button shows for **every carried weapon action regardless of equip-slot state** — covers spare/off-hand weapons sitting in inventory, not just what's currently wielded. Still gated on `isCarried`: an item left behind gives no attack button anywhere.

### Character sheet: repurpose the Combat tab into an Actions tab

The Character sheet's existing `combatTab` (`CombatTab.vue`, id `combat`, label `srd35e.ACTOR.tab.Combat`) is presently a stub: `AttackBonusSection.vue` shows hardcoded placeholder `+0`/`10` values for BAB, Melee/Ranged Attack, CMB, and CMD, and `WeaponsSection.vue` renders a static "No weapons equipped" table with a disabled add button — none of it is wired to real data.

This tab is repurposed into the Actions tab:
- Rename/relabel: `id: 'actions'`, `label`/`tooltip: 'srd35e.ACTOR.tab.Actions'` (or similar), icon updated if `fa-shield-halved` no longer fits
- **Delete `AttackBonusSection.vue` entirely.** BAB/Melee/Ranged Attack were always a stub duplicate of what `CombatAttributes.vue` (Attributes tab, `system.bab.total`) already displays properly. CMB/CMD are a Pathfinder-only concept — 3.5e's SRD has no unified maneuver-bonus/defense stat; each combat maneuver (grapple, trip, bull rush, disarm) resolves as its own opposed roll built from BAB + Str/Dex mod + size modifiers, so there's no static value to host anywhere yet. When alpha.3 adds combat maneuvers, each maneuver check gets its own formula/roll at that point (likely surfaced on the Actions tab alongside weapon attacks, since a maneuver is itself a kind of action) — not a revived `AttackBonusSection.vue`.
- Build out `WeaponsSection.vue` for real: one row per carried weapon action (name, resolved attack/damage/crit/range/type from `ActionDataModel`), with the sheet attack-trigger button from this section wired to `actor.useAction()`



```typescript
async function onAttack(itemId: string): Promise<void> {
  const targetToken = game.user?.targets?.first() ?? null;
  if (!targetToken && game.combat?.started) {
    ui.notifications.warn(game.i18n.localize('SRD35E.COMBAT.selectTargetFirst'));
    return;
  }
  const defaultAction = store.actor.items.get(itemId)?.system.actions?.[0];
  if (!defaultAction) return;
  await store.actor.useAction(itemId, defaultAction.id, targetToken?.actor?.id);
}
```

### Movement-action provokes badge

A caution icon badge on the movement-action HUD label when that action's `provokes` is `true` and `game.combat?.started`. Exact render point is the first task of **Story B** (§10.14) — fallback: DOM injection via a render hook, mirroring the tracker fallback.

---

## §10.12 Open Decisions

Decisions from the initial spec are listed below. The newer Stories O/G/P/Q/R require further design; see their story notes and checklists.

1. GM manual AoO override UX — §10.10 "GM manual override"
2. `AttackBonusSection.vue` / CMB-CMD — §10.11 "Character sheet: repurpose the Combat tab into an Actions tab"
3. Off-hand/two-handed STR scaling + formula math — §10.3 "Wield mode & STR bonus scaling"
4. Undo semantics for the Resolution card and Move Action card — §10.6 "Move Action Spent chat card" and §10.7 "Undo (resolution card)" / "Undo scope across combat chat cards"
5. FormulaFamiliar preferred-alias support — §10.7 "FormulaFamiliar context aliasing"
6. `PLAYER_SELF_DEFENSE` default — §10.7 "GM-gated attack resolution"
7. Multi-target flanking / target capping — §10.3's `maxTargets` field and §10.7 "executeAction()" / "Retargeting"
8. Real-Ctrl+Z coverage for non-movement combat-card mutations (added after the initial spec, during poc.9's Drop Prone/Stand Up Undo fix) — **deferred to the post-release wishlist** rather than resolved in this phase; see "Uniform undo architecture & real Ctrl+Z support across combat chat cards" in `docs/migration-plan/post-release/WISHLIST.md`. poc.10 ships independent button-based Undo only (Resolution, Move Action, and Story U's ammo recovery card).

---

---

## §10.13 Files to Create / Modify

This is the original phase inventory, not a finalized file plan for Stories O/G/P/Q/R. Their detailed designs will identify actual files and APIs.

### New files
| File | Description |
|------|-------------|
| `src/documents/combat/combatant/CombatantSrd35e.mts` | Custom Combatant class (no system model) |
| `src/documents/combat/combatant/combatantActionEconomy.mts` | Flags-based action economy module (§10.1), incl. `refundMoveAction()`/`refundStandardAction()`/`refundHandBab()` undo primitives and `markChargedThisTurn()` (§10.6, §10.7) |
| `src/documents/items/physical/ammo/logic/` | Story U ammunition logic: `ammoExpenditure` (spend/hit/refund), `ammoRecoveryQueue` (Combat `retrievableAmmo` flag keyed by attempt), `ammoRecovery` (recover/Undo service), `ammoStack` helpers; the chat card module only renders and wires the button |
| `src/documents/items/physical/weapon/data/ActionDataModel.mts` | `ActionDataModel` base + `MeleeWeaponAttack`/`RangedWeaponAttack`/`ThrownWeaponAttack` subtypes + `ActionChainLinkModel`, dispatched via `TypedSchemaField` (co-located with `Weapon`; weapon-only per §10.3); base class implements the public `executeAction()` interface method (§10.7) shared by all three subtypes this phase |
| `src/documents/items/physical/weapon/logic/weaponActionSync.mts` | Auto-create/auto-delete sync for `MeleeWeaponAttack`/`RangedWeaponAttack`/`ThrownWeaponAttack` on `weaponSubtype`/`properties` changes — sibling pattern to `masterworkAe.mts`'s `syncMasterworkAeState()` (§10.3) |
| `src/constants/weapons/weaponProperties.mts` | `WEAPON_PROPERTY_*` constants (`finesse`, `reach`, `threatensAdjacent`, `thrown`, `nonLethal`, `nonLethalNoPenalty`) + `WEAPON_PROPERTIES` choices array (§10.3) — alpha.3 extends this with the remaining 11 |
| `src/documents/items/physical/ammo/` | `Ammo` item type (model, data, sheet); `getContributedActorChanges()` pushes `system.attacks.ammoOptions` entries; Story U adds `recoveryChance` and recovery handling |
| `src/documents/combat/CombatSrd35e.mts` | Custom Combat class; `_onStartTurn()` override resets action economy on turn advance, `_onStartRound()` override auto-applies Flat-Footed on combat's first round (§10.1) |
| `src/documents/combat/CombatTrackerSrd35e.mts` | Custom `CombatTracker` (or template/hook injection, per Spike 2's verdict): action pips (§10.2) and Story U's ammo recovery controls |
| `src/canvas/token/hud/` | Token HUD bottom row: Weapon Attacks (expandable list of weapon actions + Throw) and Combat Maneuvers (single Total Defense entry this phase; alpha.3 adds real maneuvers) controls |
| `src/documents/token/logic/threatenedSquares.mts` | Merges threat (orange/red) and flanking (green) square roles and renders them as per-square icon badges via `squareBadges.mts` |
| `src/documents/token/logic/squareBadges.mts` | DOM icon-badge rendering for per-square threat/flanking markers (Story R), extensible to future roles (e.g. hazards); position follows the `SQUARE_BADGE_CORNER` setting |
| `src/documents/token/logic/flanking.mts` | Pure flanking geometry: `isFlanking()` opposite-border/corner check and `getFlankingPositions()` candidate-square search |
| `src/documents/token/logic/flankingDetection.mts` | Canvas glue: `isTokenFlanking()` (live attack-dialog detection) and `getSelectedFlankingHighlights()` (selected-token flank squares) |
| `src/canvas/token/logic/highGround.mts` | `isOnHigherGround(attackerToken, targetToken)` — compares `TokenDocument#elevation` against `HIGH_GROUND_ELEVATION_SQUARES` (§10.7), converted via the same `convertToLocalizedDistance()` helper `isWithinReach()` uses |
| `src/dice/templates/attack-roll-card.hbs` | Attack chat card template |
| `src/dice/templates/resolution-card.hbs` | Resolution chat card template (§10.7/§10.8): final hit/miss verdict + applied Combat Status/Overrides summary + damage roll (auto-applied on a hit) + Undo button |
| `src/dice/templates/move-action-card.hbs` | Move Action Spent chat card template (§10.6): shows consumed action(s)/over-budget warning + Undo button |
| `src/dice/DamageRoll.mts` | New `DamageRoll` class (sibling of `D20Roll`; pushed back from Phase 7) |
| `src/dice/RollDefenseDialogConfig.mts` / `RollDefenseDialogApp.vue` | New defender-side dialog (sibling of `D20RollDialogConfig`/`D20RollDialogApp.vue`): Combat Status + Overrides checklists, Concealment formula field, Covered `MultiOptionToggle`, Situational Bonus formula field (§10.7), check-mode `MultiOptionToggle` (Normal/Touch/No Check) + Defend submit button |
| `src/documents/actors/creature/logic/combatConditionAEs.mts` | `applyChargedAE()`, `applyDefensiveFightingAE()`, `createShortDurationAE()` shared helper, plus the Total Defense special-action AE (§10.7) |

### Modified files
| File | Change |
|------|--------|
| `src/constants/sizes.mts` | Add `SIZE_REACH` constant |
| `src/canvas/token/logic/movementActionGating.mts` | Add `fiveFootStep`/`withdraw`/`charge` actions + `provokes` flag on all movement actions; `charge` gated by new `canSelectChargeMovementAction()` (combat-only) and straight-line-restricted the same way as `run` (`TokenSrd35e#_addDragWaypoint` refuses intermediate waypoints, §10.6) |
| `src/canvas/token/logic/movementBudget.mts` | Extend `ACTION_TO_SPEED_KEY`/`ACTION_SPEED_MULTIPLIER` with `charge: 'land'` / `charge: 2` (and `withdraw`'s matching entries, if not already present) — both double land speed, identical shape to `run`'s existing 4x entry (§10.6) |
| `src/documents/scene/tokenDocument/TokenDocumentSrd35e.mts` | Extend `_onUpdateMovement()` for action-economy consumption + AoO movement trigger |
| `src/dice/rollMessages.mts` | Add `buildAttackCard()` (multi-target, §10.8), `buildResolutionCard()` (auto-applies damage on a hit), `buildInitiativeCard()`, `buildMoveActionCard()`, `advanceActionChain()` (§10.7) + the `renderChatMessageHTML` click handlers for `apply-attack`, `retarget`, `undo-resolution`, and `undo-move-action` |
| `src/documents/actors/creature/Creature.mts` | Add `rollInitiative()` |
| `src/documents/actors/baseActor/ActorSrd35e.mts` | Add `useAction()` (calls the acting action's own `executeAction()` — never attack-specific logic directly) + `detectWieldMode()` + `getWieldModeStrTerm()` + `wieldModeToBabHand()` |
| `src/documents/items/physical/weapon/data/WeaponSystemModel.mts` | Add `actions`: `ArrayField(TypedSchemaField({melee, ranged, thrown, custom}))` holding all system-created and custom actions (§10.3), add `properties` `SetField` (§10.3); change `weaponDamage.critRange` from `StringField` to `NumberField` (integer, min 2, max 20, initial 20); add `weaponDamage.autoScaleDamage` `BooleanField` (initial `true`) (§10.4 "Threat range becomes a number" / "Weapon damage scaling by size") |
| `src/documents/items/physical/weapon/data/constants.mts` | Add `twoHandedRanged` to `WEAPON_SUBTYPES`/`WEAPON_SUBTYPE`/`WEAPON_SUBTYPE_LOCALIZED` — distinguishes weapons requiring both hands at range (longbow, heavy crossbow) from one-handed ranged weapons; drives the Melee⇄Ranged action auto-swap (§10.3) |
| `src/documents/items/physical/weapon/Weapon.mts` | Add `getContributedActorChanges()` override that live-merges weapon-shared fields (attack/damage formula, crit range, etc.) onto its own system-created `system.actions` entries via targeted per-action change keys (§10.4 — the entries themselves are seeded/synced separately by `weaponActionSync.mts`, not built inline here); add `_preCreate()` to default `designedForSize` to the parent actor's `system.size` when embedded directly on an Actor (§10.4) |
| `src/documents/items/physical/equippableItem/EquippableItem.mts` | Implement the existing `_buildEquippedChanges()` stub (§10.3) |
| `src/documents/items/physical/equippableItem/events/equipped.mts` | Add a poc.10 listener on `itemEquipped`/`itemUnequipped` that spends a move action (`spendMoveAction()`) whenever `game.combat?.started` (§10.3) |
| `src/documents/items/physical/weapon/sheet/` | New Actions tab component listing all actions (system-created and custom, all editable); a `systemCreated` badge marks auto-managed entries; "New Action" button appends a blank custom action pre-filled with FormulaFamiliar references into the weapon's live data, not copied literals (§10.3) |
| `src/constants/conditions.mts` / combat-start hook | Flat-footed auto-apply on combat start; new `SQUEEZING_CONDITION_ID`, `CHARGED_CONDITION_ID`, `DEFENSIVE_FIGHTING_CONDITION_ID`, `TOTAL_DEFENSE_CONDITION_ID` conditions (icon-only, same pattern as Prone) |
| `src/documents/actors/creature/sheet/tabs/CombatTab.vue` | Repurpose/relabel as the Actions tab |
| `src/documents/actors/creature/sheet/tabs/sections/combat/WeaponsSection.vue` | Build out for real: live weapon/action rows + attack-trigger button |
| `src/documents/actors/creature/sheet/tabs/sections/combat/AttackBonusSection.vue` | Delete entirely — CMB/CMD is a Pathfinder-only concept with no 3.5e SRD equivalent (each combat maneuver is its own opposed roll, not a unified stat); BAB/Melee/Ranged Attack already live in `CombatAttributes.vue` |
| `src/documents/actors/creature/sheet/tabs/index.mts` | Update `combatTab` id/label/tooltip for the Actions tab |
| `src/documents/actors/creature/data/CreatureSystemModel.mts` / `CreatureSystemData.mts` | Flatten `system.init` (drop `.total`); add `system.attacks.ammoOptions` and `system.attacks.actions` derived arrays (§10.3/§10.4) |
| `src/documents/items/physical/container/data/ContainerSystemModel.mts` | Implemented: `containerType`, nullable `allowedItemTypes` set, independent nullable subtype sets under `allowedItemSubtypes`, and `allowsCurrency` (§10.9). `Container.canAddItemToContents()` enforces classification, type/subtype, and capacity restrictions. The originally planned None-state advisory remains pending. |
| `src/documents/items/physical/container/sheet/components/AllowedItems.vue` | Implemented: type/subtype checkboxes. `ContainerSummary.vue` selects Bag/Quiver/Purse; `AllowsCurrency.vue` supplies the currency toggle. `ContainerCapacity.vue` retains the existing capacity fields. |
| `src/documents/items/physical/container/sheet/tabs/ContainerInventory.vue` | Hide `CoinageFormGroup` when `system.allowsCurrency` is `false` (§10.9) |
| `src/documents/actors/creature/sheet/tabs/sections/attributes/CombatAttributes.vue` | Update `system.init.total` → `system.init` field-path |
| `src/dice/D20RollDialogConfig.mts` / `D20RollDialogApp.vue` | Situational modifier becomes a formula input, calling `buildDocumentFamiliar(actor)` directly for FormulaFamiliar — same pattern as `FormulaSettingsGroup.vue` (§10.2); add optional `combatModifiers` checklist split into two sections — Attack Type (Charge/Defensive Fighting/Non-lethal) and Combat Status (Flanking/High Ground/Squeezing/Prone auto-detected, Proficient manual) — each toggle rendering a help-icon tooltip; add a separate `damageBonus` formula field, a Wield Mode `MultiOptionToggle` (Primary Hand/Off-Hand/Two-Handed, auto-selected by `detectWieldMode()`, overridable), and a Hand select (Main/Off, shown for every attack action, auto-detected and always overridable, §10.3), reused by attack rolls (§10.7) |
| `src/helpers/formulae/utils.mts` / `FormulaData.mts` | `buildDocumentDataMap()`/`_buildFamiliarFromDocumentMap()` gain an optional preferred-alias override for the `self` context (§10.7's FormulaFamiliar aliasing) |
| `src/helpers/formulae/FormulaResolver.functionGrammar.mts` | Add `$floor`/`$ceiling`/`$round`/`$absolute` pre-processing functions (§10.3) — resolve their argument and, when it's already a plain number, compute the result locally like `$fromFeet`/`$fromKg` do; only re-emit `$`-stripped Math-proxy syntax (`ceil`/`abs`/etc.) for Foundry's native Roll grammar to evaluate later when real dice-term syntax remains unresolved |
| `src/documents/items/physical/weapon/logic/weaponDamageScaling.mts` | New: `scaleDamageDie(dieFormula, size)` plain TS helper (§10.4) — transcribes D35E's `sizeRoll()` size→die step table (`module/actor/entity.js`); called directly by `Weapon.getContributedActorChanges()`, not routed through FormulaFamiliar |
| `src/dice/D20Roll.mts` | Change `isCriticalThreat` from a no-arg getter (hardcoded natural-20) to `isCriticalThreat(threshold: number = 20): boolean` (§10.4); update the one existing call site in `rollMessages.mts`'s save card (uses the default) |
| `src/settings/combat/constants.mts` / `registration.mts` | Add `PLAYER_SELF_DEFENSE` setting key, default `true` during development with a `// TODO: flip to false before release` comment on the registration |
| `src/documents/document/preparationWarnings.mts` | Preserve technical `warning`/`error`; add stable diagnostic identity and default banner prominence, with source-owned GM preferences handled by `preparationWarningPreferences.mts` (§10.14 Story H) |
| `system.json.template` / `registration.mts` | Register `CombatSrd35e` (`CONFIG.Combat.documentClass`), `CombatantSrd35e`, `Ammo` item type |
| `src/main.mts` (or init) | Register `CombatSrd35e`, `CombatantSrd35e`, event types, tracker |

---

## §10.14 Stories & Completion Checklist

### Spike 1 — Concealment auto-detection spike ✅ Resolved — **No-go**
**User**: Developer (research spike — no end-user-visible deliverable of its own)  
**Delivers**: "A written go/no-go verdict on auto-detecting concealment from a target token's actual lighting/vision state vs. the attacker's senses (darkvision, low-light, blindsense/blindsight), feeding the Roll Defense Dialog's Concealment formula field"  
**Routing**: Lead dev  
**Blocking**: Blocked nothing structurally — Story E's Concealment field ships fully manual regardless of this spike's outcome.

**Verdict (no-go)**: Auto-detecting a Concealment *percentage* from live lighting/vision state is not feasible with a supported, stable Foundry v14 client API. The Concealment field stays 100% manual for poc.10 — a plain formula/literal 0–100 input, no pre-fill. Full automation is deferred to the post-release Regions-based phase (`docs/migration-plan/post-release/phase-03-sight-concealment.md`).

**Rationale** (verified against the bundled v14 `.d.mts` type defs, not assumed):
- The only public "is this visible" surface is `CanvasVisibility#testVisibility(point, { object })` (`types/foundry/client/canvas/groups/visibility.d.mts`) — a **binary** result evaluated against whichever token(s) the *current viewing client* controls/observes, not a specific attacker. A GM opening the Attack Roll Dialog on a player's behalf would test the GM's own (often unrestricted) vision, not the attacker's — a false negative for exactly the case that matters.
- `DetectionMode#testVisibility(visionSource, mode, config)` (`detection-mode.d.mts`) could in principle target a specific attacker's `PointVisionSource`, but it's still binary detected/not-detected per detection mode — no notion of a graduated 20%/50% miss chance — and its `_testLOS`/`_testRange`/`_testAngle`/`_canDetect` internals are `protected`, not a sanctioned integration point.
- There is no public per-point light-level query. `canvas.environment.darknessLevel`/`canvas.board`'s `darknessLevel` (`environment.d.mts`, `board.d.mts`) are **scene-wide scalars**, not per-square. Real per-pixel illumination only exists inside rendered lighting/vision textures (`CanvasIlluminationEffects`, `DarknessLevelContainer`, `AdaptiveIlluminationShader`) — reading these back means sampling a WebGL render texture and reconstructing bright/dim/dark banding by hand, duplicating Foundry's internal lighting pipeline with no supported API and high cross-version breakage risk.
- Foundry v14 core already ships the real fix for this, just not as a query API: `AdjustDarknessLevelRegionBehaviorType` (`types/foundry/client/data/region-behaviors/adjust-darkness-level.d.mts`) lets a GM paint a Region with an explicit darkness-level override — a *declarative, GM-authored* concealment zone, not something inferred from raw light-source geometry. This is exactly the mechanism `post-release/phase-03-sight-concealment.md` already plans to build on (gated on Phase 24's Area Effects & Auras) — confirming this spike's scope is a strict subset of that later phase, not a separate problem to solve here.
- Blindsight/scent/tremorsense are already deferred sense mappings (`tokenVision.mts`, `WISHLIST.md`) — even a best-effort visibility check would still need those to correctly rule out concealment for a blindsighted attacker, compounding the scope further.

**Revision (still no-go for poc.10, but narrower reasoning)**: re-examined with a narrower question — not "give me a light-level percentage," but "is a point within any active light source's bright/dim radius." That part turns out to be genuinely supported: `canvas.effects.lightSources` (a `Collection<string, PointLightSource<AmbientLight | Token>>`, confirmed against the bundled v14.365 client source) covers both scene-placed `AmbientLight`s and token-carried lights in one collection. Each source exposes `source.active` (already `false` when suppressed by an overlapping darkness effect — `PointLightSource` calls `#updateDarknessSuppression()` before building its shape, so magical Darkness auto-disables a torch with no extra work), a public wall-aware `source.testPoint(point: ElevatedPoint): boolean` (`BaseEffectSource.testPoint`), `source.radius` (`= max(data.dim, data.bright)` in pixels), and `source.ratio` (`= clamp(abs(data.bright) / data.radius, 0, 1)`, computed in `PointLightSource._configure()` — so `radius * ratio` is the bright-radius in pixels). Together these give an exact, wall- and darkness-suppression-aware bright/dim/dark determination for a point:
  ```js
  let level = 'dark';
  for (const source of canvas.effects.lightSources) {
    if (!source.active) continue;
    if (!source.testPoint(point)) continue; // outside shape or wall-blocked
    const dist = Math.hypot(point.x - source.x, point.y - source.y);
    const brightRadiusPx = source.radius * source.ratio;
    level = dist <= brightRadiusPx ? 'bright' : (level === 'bright' ? level : 'dim');
  }
  ```
  This still isn't the full no-go's original ask — it tells you the *objective* light level at a point, not a specific attacker's ability to see through it. Combining that with a viewer's `senses` (darkvision/low-light/blindsight — `tokenVision.mts`/`lowLightVision.mts`/`senses.mts`) into an actual auto-concealment value is real, uninvestigated scope of its own. **Decision: still ships 100% manual in poc.10** — this finding is captured for the post-release phase instead of expanding this spike's scope (see `post-release/WISHLIST.md`).

**Verify**: ✅ Recorded verdict with rationale exists above. Story E's Concealment field ships fully manual — no pre-fill task added, no partial/half-built detection ships.

---

### Spike 2 — Combat tracker extension API spike ✅ Resolved — **Subclass**
**User**: Developer (research spike — no end-user-visible deliverable of its own)  
**Delivers**: "A confirmed approach for injecting action pips into the combat tracker: subclass `CombatTracker`, a template partial, or the `renderCombatTracker` hook"  
**Routing**: Lead dev  
**Blocking**: Blocked Story A's pip-rendering task — now unblocked.

**Verdict (subclass, no DOM-injection fallback needed)**: Foundry v14's `CombatTracker` (`HandlebarsApplicationMixin`/ApplicationV2, verified against the bundled v14.365 client source) subclasses cleanly for this need — it doesn't fight the framework.

**Rationale**:
- `_prepareTurnContext(combat, combatant, index)` is a dedicated, overridable protected method returning a plain per-row context object (`{ id, name, hidden, initiative, isOwner, resource, active, canPing, img, css, effects, ... }`, confirmed against the bundled source) — a subclass calls `super._prepareTurnContext()` and merges `getActionEconomy(combatant)`'s pip/AoO data straight onto the returned object, no fighting the base implementation.
- `static PARTS` is a plain `{ header, tracker, footer }` map of `{ template, scrollable? }` entries — `tracker.template` points at `templates/sidebar/tabs/combat/tracker.hbs` by default. A subclass overrides `static PARTS` to point `tracker.template` at a system-owned copy of that file (core's actual per-row `<li class="combatant">` markup, confirmed against the bundled template) with pip markup added, reading the merged `turn.actionEconomy` — the same "override PARTS to swap a template" technique already documented for other `HandlebarsApplicationMixin` subclasses in this codebase's own patterns.
- `CONFIG.ui.combat: ConstructorOf<CombatTracker>` (confirmed in `types/foundry/client/config.d.mts`) is a real, documented registration point — exactly what §10.2 already planned to use.
- No `renderCombatTracker` DOM-injection needed anywhere in this flow.

**Verify**: ✅ Recorded approach exists in §10.2 (subclass `_prepareTurnContext()` + `static PARTS` template override). Story A proceeds with this approach directly — no fallback required.

---

### Spike 3 — AE short-duration expiry mechanism spike ✅ Resolved — **Native mechanism, no custom hook**
**User**: Developer (research spike — no end-user-visible deliverable of its own)  
**Delivers**: "A confirmed expiry mechanism for 'until the start of your next turn' AEs (Total Defense, Defensive Fighting, Charged): Foundry's native `duration.rounds`/`turns` fields, or explicit expiry from the turn-advance hook"  
**Routing**: Lead dev  
**Blocking**: Blocked Story E's `createShortDurationAE()` helper — now unblocked.

**Verdict (go — native, verified against the bundled v14.365 client source, not just `.d.mts`)**: Foundry v14's own AE duration schema already solves this exactly. `EffectDurationSchema` is `{ value, units, expiry, expired }` (real core v14 schema — the legacy `rounds`/`turns`/`seconds`/`startRound`/`startTurn` fields are migrated into `value`+`units` and a separate `start: { combat, combatant, initiative, round, turn, time }` object). Setting `duration: { value: 1, units: 'turns' }` is enough — the `expiry` field's schema default (`initial: d => typeof d?.duration?.value === 'number' ? 'turnStart' : null`) auto-selects `'turnStart'`.

**Rationale**:
- `start.combatant` is stamped automatically for any Actor-owned effect created while combat is active (`ActiveEffect#_preCreate` calls `static getEffectStart()`, which reads `combat.combatant.id`) — no extra plumbing to tie the AE to "its" combatant.
- `ActiveEffect#isExpiryEvent('turnStart', context)` resolves `effectCombatant` from `start.combatant` and checks `!!combat?.started && (combat.combatant === effectCombatant)` — this is genuinely combatant-specific, confirming the original open question (does native duration map onto a *single combatant's* next turn, not just any turn-advance) resolves **yes**.
- `Combat#startCombatantTurn()` (core) already calls `_onStartTurn(combatant, context)` then `ActiveEffect.registry.refresh('turnStart', {...context, combat: this})` on every turn advance — the registry refresh is automatic, not something `CombatSrd35e._onStartTurn()` needs to trigger itself.
- On match, `CONFIG.ActiveEffect.expiryAction` (core default: `'update'`) sets `duration.expired = true`, which core's own `isSuppressed` getter (`!!(this.system.isSuppressed ?? this.duration.expired)`) already treats as inactive. A `'delete'` mode also exists if srd35e prefers expired short-duration conditions to be removed outright rather than linger flagged-but-present — **this is a separate design choice for Story E**, not resolved here, since `expiryAction` is a single global `CONFIG` value affecting every AE in the system, not just these three condition types. Also worth checking then: srd35e's own `isSuppressed` override (noted in `docs/architecture/property-maps/PropertyMap-ActiveEffectSystem.md`) calls through to `super.isSuppressed` so expired-flag suppression still applies.

**Verify**: ✅ Recorded verdict with rationale exists above and in §10.7. Story E builds `createShortDurationAE()` around `duration: { value: 1, units: 'turns' }` with no custom expiry hook, and separately decides `expiryAction: 'update'` vs `'delete'` for these condition AEs.

---

### Story A — Combat tracker infrastructure, initiative, flat-footed
**User**: GM / Player  
**Delivers**: "Start combat → all combatants silently flat-footed (the condition's own status icon is the only indicator — no chat notice), ordered by a rolled initiative (dialog + chat card, situational bonus entered as a formula) triggered from the tracker's own built-in roll-initiative controls"  
**Routing**: Lead dev (`CombatantSrd35e`, `CombatSrd35e`, `rollInitiative()`) + Jr dev (flat-footed hook, Squeezing condition)
**Depends on**: none — deliberately descoped from the tracker action-pip display so this story doesn't block on Story B. `CombatantSrd35e` ships without its `actionEconomy` convenience accessor for now (added in Story B once `combatantActionEconomy.mts` exists); `CombatSrd35e` ships with only `_onStartRound()` (Story B adds `_onStartTurn()` to the same file later — no conflict, just an additive method).

- [x] Flatten `system.init` schema from `{ total: number }` to a plain derived number field (drop `.total`); update `CombatAttributes.vue`'s field-path accordingly
- [x] Create `CombatantSrd35e` (no system model, no `actionEconomy` accessor yet — see §10.1)
- [x] Register `CONFIG.Combatant.documentClass = CombatantSrd35e`
- [x] Create `CombatSrd35e` with `_onStartRound()` override (§10.1): auto-apply the existing flat-footed condition (`FLAT_FOOTED_CONDITION_ID`) to all combatants when combat's first round starts, silently (no chat card — the condition's own token status icon is sufficient)
- [x] Register `CONFIG.Combat.documentClass = CombatSrd35e`
- [x] Upgrade `D20RollDialogConfig`/`D20RollDialogApp.vue`'s situational-modifier input to a formula field (Self-context-only FormulaFamiliar, via `FamiliarOverlayInput` + `FormulaData.resolveSource()`) — this is retroactive and also upgrades the existing `rollSave()` dialog
- [x] Implement `Creature.rollInitiative()` mirroring `rollSave()`'s dialog → `D20Roll` → chat-card pipeline; set via `combatant.update({ initiative })` — shipped as `rollInitiativeCheck()` (collision-avoidance naming, same convention as `allApplicableEffectsSrd35e`)
- [x] Add `buildInitiativeCard()` to `src/dice/rollMessages.mts`
- [x] Override `CombatSrd35e.rollInitiative(ids, options)` so the tracker's existing built-in per-row/roll-all dice-icon controls call `Creature.rollInitiative()` per combatant instead of the default formula-based roll
- [x] Add `SQUEEZING_CONDITION_ID` to `conditions.mts` (icon-only, `changes: []`, same convention as Shaken/Sickened/etc.) — Token-HUD-toggleable like every other icon-only condition; no movement/AC gating needed, it's read only by the Attack Roll Dialog's auto-detection (§10.7)

**Deferred within this story**: ~~a character-sheet trigger for rolling initiative — location TBD, to be decided once the rest of this story is in hand.~~ Not deferred — shipped as the rollable `Initiative.vue` field on the character sheet, wired to `rollInitiativeFromSheet`/`rollInitiativeCheck()`.

**Deferred to Story B**: combat tracker action-pip rendering (standard/move pips + AoO badge, per Spike 2's confirmed subclass approach) — moved there since it reads `combatant.actionEconomy`/`getActionEconomy()`, which `combatantActionEconomy.mts` (Story B) provides. Agreed visual design for when Story B builds it: icons (sword/boot) for standard/move, greyed when spent, plus a numeric badge for remaining AoOs.

**Verify**: Clicking the tracker's existing roll-initiative controls (per-row or roll-all) opens the dialog, accepts a formula situational modifier, and posts a chat card; combatants end up ordered by the result. Save roll dialog also accepts a formula modifier. Combat starts → all combatants silently flat-footed (status icon only, no chat message). Toggling Squeezing on a token via the Token HUD shows the icon and is queryable via `actor.statuses.has('squeezing')`.

---

### Story B — Combatant action economy + movement integration
**User**: Player / GM (during combat)  
**Delivers**: "Moving, taking a 5-foot step, withdrawing, or charging correctly consumes/restricts actions; BAB pools refill per hand at turn start; the combat tracker now shows each combatant's remaining standard/move/AoO"
**Routing**: Lead dev (flags module, movement integration, new movement actions, tracker pip rendering)

- [x] Create `combatantActionEconomy.mts` (flags-based, plain functions — see §10.1 shape), incl. `refundMoveAction()`/`refundStandardAction()`/`refundHandBab()` undo primitives and `markChargedThisTurn()`
- [x] Add the `actionEconomy` convenience accessor to `CombatantSrd35e` (Story A), delegating to `combatantActionEconomy.mts`
- [x] Extend combat tracker rendering (per Spike 2's confirmed subclass approach): standard/move pips (icons, greyed when spent) + numeric AoO badge per row, sourced from `combatant.actionEconomy`
- [x] `CombatSrd35e._onStartTurn()` reset (§10.1): `resetActionEconomy()` — refill `bab.main`/`bab.off` from `actor.system.attributes.bab.total`, `actions.aoo` from `actor.system.aooCount`, reset `actions.standard`/`move` to true, clear `used` flags
- [x] Add `SIZE_REACH` constant to `src/constants/sizes.mts`
- [x] Extend `TokenDocumentSrd35e._onUpdateMovement()`: spend move/standard action via `getMovementBudget()`/`isOverBudget()` (existing poc.9 machinery), no new hooks; add the `charge` branch (always spends move + standard, calls `markChargedThisTurn()` when the completed move ends within `isWithinReach()` of a hostile token, §10.6)
- [x] Add `fiveFootStep`, `withdraw`, and `charge` custom movement actions to `movementActionGating.mts`, with `canSelectFiveFootStepMovementAction()`/`canSelectWithdrawMovementAction()`/`canSelectChargeMovementAction()` gating (combat-only); extend `movementBudget.mts`'s `ACTION_TO_SPEED_KEY`/`ACTION_SPEED_MULTIPLIER` so `charge` (and `withdraw`) double land speed
- [x] Add `provokes: boolean` to every movement action config (`walk`/`run`/`charge`/`standUp` → `true`; `dropProne`/`fiveFootStep`/`withdraw` → `false`)
- [x] Enforce `charge`'s straight-line-only constraint via `TokenSrd35e#_addDragWaypoint` refusing intermediate waypoints while `charge` is the active movement action (same technique as `run`, §10.6)
- [x] Build `buildMoveActionCard()` + `move-action-card.hbs` template; post it from `_onUpdateMovement()` whenever a move/standard action is actually spent, or a warning-flagged card when `cost > budget * 2` (§10.6)
- [x] Wire the `data-action="undo-move-action"` click handler (GM/owner-gated): refunds the spent action(s) via `refundMoveAction()`/`refundStandardAction()`, teleports the token back to the stored `priorPosition`, sets `undone: true`, re-renders the card
- [x] Add the movement-action HUD caution badge for `provokes: true` actions (§10.10/Story G reads it too) — implemented as a `renderTokenHUD` DOM injection alongside the existing affordability decoration (`decorateMovementActionProvokes()` in `movementActionHudDecoration.mts`), gated on `game.combat?.started`
- [ ] Implement the restricted-turn charge exception from §10.6 using internal `partialCharge` and public **Charge**: explicit single-action restriction, one-speed movement cap, one permitted action spent in the correct normal/bonus budget, and the same prepaid single melee attack/modifiers/provocation/Undo. Verify restricted bonus turns and zombie-style restrictions; reject the exception when a normal turn merely has one action remaining; preserve ordinary double-speed/full-round charge.
- [ ] Implement Restricted Withdraw from §10.6 alongside the shared turn-restriction handling: standard-action cost, one-speed cap, public **Withdraw**, starting-square protection/later-square AoOs, correct normal/bonus budget and Undo. Require a genuine standard-action restriction; reject move-only grants and unrestricted turns with a previously spent action; preserve ordinary full-round/double-speed Withdraw.

**Verify**: Move ≤ speed → move action consumed + Move Action card posted with an active Undo button; clicking Undo refills the move-action pip and the card shows "Undone". Move > speed ≤ 2× → move + standard consumed, card lists both, Undo refunds both. Move > 2× speed → warning banner on the card (no Undo, nothing was spent) alongside the existing toast. 5-foot step/Withdraw only selectable in combat; the existing Withdraw config says `provokes: false`, but Story G must detect opportunities after its protected starting square. Charge only selectable in combat, provokes like a normal move, can't drag a bent path (only straight lines), and always spends move + standard regardless of distance. Charging into melee reach of a hostile token sets `used.chargedThisTurn`; charging without reaching anyone doesn't, and nothing warns either way. Turn start refills both hand BAB pools and AoO count. The provokes badge appears on `provokes: true` movement actions only during combat.

---

### Story C — ActionDataModel first cut (melee + TWF)
**User**: Developer / GM authoring weapons  
**Delivers**: "Weapon has stored, system-managed default attack actions with live contributions from the weapon's details; each action independently controls whether it requires the weapon to be equipped. The current leaves are melee and projectile; thrown support follows separately in Story T"
**Routing**: Lead dev (schema, TWF penalty calc, `getContributedActorChanges()`) + Jr dev (actions tab UI)

- [x] Create `ActionChainLinkModel` — implemented as a plain TS type (`ActionSourceData.mts`) backing an inline `ArrayField(SchemaField)` `chain` field on `ActionDataModel`, rather than a standalone `DataModel` subclass
- [x] Create `ActionDataModel` base schema: `activationCost`, `chain`, `provokes`, `maxTargets` (initial 1), `isTargetRequired`, `isSystemCreated`, `isTopLevel` — no `hand`/`defaultSlotId` fields (both derived live at execution time, §10.3). **Deviation**: the doc's nested `check`/`damage` schema groups were flattened directly onto `WeaponAttackDataModel` (`attackFormula`, `damageFormula`, `damageType`, `critRange`, `critMultiplier`, `requiresEquipped`) instead of nested objects on the base — `range` stays deferred to Story F
- [x] Declare the public `executeAction()`/`continue()` interface methods on `ActionDataModel` (§10.7) — Story C ships functional-but-partial bodies (target-count validation, melee reach validation, then an early `cancelled: true` return); Story D fills in the Attack Roll Dialog/roll/chat-card/chain-advance work
- [x] Create the attack subtype hierarchy and wire `actions` on `WeaponSystemModel` via `ArrayField(TypedSchemaField(...))` (§10.3). **Story F update**: concrete registrations are now `melee_weapon_attack: MeleeWeaponAttack` and `projectile_attack: ProjectileAttack`; `RangedWeaponAttack` is abstract. The earlier thrown-property approach is superseded by a separate, not-yet-implemented thrown leaf
- [x] Add `twoHandedRanged` to `WEAPON_SUBTYPES`/`WEAPON_SUBTYPE`/`WEAPON_SUBTYPE_LOCALIZED` (`constants.mts`) — drives the Melee⇄Ranged auto-swap below alongside the existing `ranged` value
- [x] Attach FormulaFamiliar contexts to `attackFormula`/`damageFormula` (the doc's `check.formula`/`damage.formula`, per the flattened-schema deviation above)
- [x] Implement `weaponActionSync.mts` (sibling of `masterworkAe.mts`'s `syncMasterworkAeState()`): auto-create/delete the applicable top-level action on `weaponSubtype` ranged-group changes, deleting only entries still `isSystemCreated === true`; wired from `Weapon._onUpdate()`/`_onCreate()`, not `prepareDerivedData()`. **Story F update**: currently seeds melee or projectile actions, one scalar `type` per desired entry; thrown sync remains pending
- [x] Implement `EquippableItem._buildEquippedChanges()` and `Weapon.getContributedActorChanges()`: live-merge each system-created, still-unedited action stub onto `system.actions.<id>` via `ActionDataModel.createActionChange()`
- [x] Implement `getTwoWeaponFightingPenalty()`: -6/-10 baseline, -4/-8 on both hands when the **off-hand's** currently-equipped weapon has `weaponSubtype === LIGHT_WEAPON` (not the attacking hand's weapon)
- [x] Add `$floor`/`$ceiling`/`$round`/`$absolute` (plus `$scaleDamage`, see below) to `FormulaResolver.functionGrammar.mts` (§10.3) — new `FunctionName` entries, single-arg; resolve the inner argument and compute the result locally (`Math.floor`/`Math.ceil`/`Math.round`/`Math.abs`) whenever it's already a plain number, falling back to re-emitting `$`-stripped Math-proxy syntax (`$ceiling` → `ceil`, `$absolute` → `abs`) only when real dice-term syntax remains for Foundry's native Roll grammar to evaluate later
- [x] Create weapon-property constants and action-level `properties` `SetField`s, split across shared and per-subtype modules rather than a single flat array on `WeaponSystemModel`. **Story F update**: melee modules live under `MeleeAttack/`; `RangedAttack/` owns shared ranged properties, not a `thrown` flag selecting projectile vs. thrown behavior.
- [x] Implement `detectWieldMode(actor, item)`, `getWieldModeStrTerm(wieldMode)`, and `wieldModeToBabHand(wieldMode)` (`ActorSrd35e.mts`, §10.3) — the contributed default action's `damageFormula` never bakes in a flat `#self.abilities.str.mod`, and the same wield-mode detection now also decides which BAB pool(s) an attack draws from (no stored `hand` field)
- [x] Build the Actions tab on the weapon sheet (`WeaponActionsTab.vue` + shared `ActionsEditorList.vue`/`ActionAccordionRow.vue`): an editable list of the system-managed actions, plus "add to chain" sub-action authoring (a superset of this phase's own no-custom-actions scope — the chain-authoring UI is generic and already usable, custom **top-level** action authoring stays alpha.3)
- [x] Implement the `itemEquipped`/`itemUnequipped` listener on `equipped.mts` that spends a move action via `spendAction()` when equipping/unequipping mid-combat (gated on `game.combat?.started`) — a separate, always-on mechanic, never triggered by using a `requiresEquipped: false` action. (The Hand-select dialog field itself is Story D scope — the Attack Roll Dialog doesn't exist until then; still listed there)
- [x] Change `weaponDamage.critRange`/`WeaponAttackDataModel.critRange` from `StringField` to `NumberField` (integer, min 2, max 20, initial 20); add `formatThreatRange()` display helper (`threatRange.mts`, §10.4 "Threat range becomes a number"); change `D20Roll.isCriticalThreat` from a no-arg getter to `isCriticalThreat(threshold: number = 20)`
- [x] Default `designedForSize` to the parent actor's own `system.size` via `EquippableItem._preCreate()` when embedded directly on an Actor and no size was explicitly provided (§10.4 "Weapon damage scaling by size") — generalized to all `EquippableItem`s, not weapon-specific
- [x] Implement `scaleDamageDie(dieFormula, size)` as a plain TS helper (`weaponDamageScaling.mts`, §10.4) — transcribed from D35E's own size-die step table. **Deviation**: rather than a `weaponDamage.autoScaleDamage` boolean field with `Weapon.getContributedActorChanges()` calling it directly, scaling is invoked live via a new `$scaleDamage(dieFormula)` FormulaFamiliar function (`FormulaResolver.functionGrammar.mts`) embedded directly in `damageFormula`'s initial value (`$scaleDamage(1d4)`) — removing the function call from the formula is the opt-out, instead of a separate toggle field

**Verify**: Create a weapon → `system.actions` auto-seeds a `MeleeWeaponAttack` or `ProjectileAttack`, per `weaponSubtype`. Switching between the ranged group and everything else changes the default concrete action (deleting the inapplicable one only if still system-created); thrown actions are unavailable until their separate implementation. FormulaFamiliar autocomplete includes `#self.abilities.str.mod`, `$floor`/`$ceiling`/`$round`/`$absolute`, and `$scaleDamage`. Editing a system-created action's field flips its `isSystemCreated` badge off. Actions tab lists each system-managed action as an editable row, with working "add to chain" sub-action authoring; projectile-specific controls remain Story F follow-up. `critRange` renders as `20`/`19 / 20`/`17-20` per `formatThreatRange()`'s convention. Dragging a compendium weapon onto a Large actor defaults `designedForSize` to `large`; a `damageFormula` containing `$scaleDamage(...)` reflects the Large-scaled die at resolution time, not the entered Medium baseline. Equipping/unequipping a weapon mid-combat spends a move action.

**Remaining for a later story** (moved to Story D, since both are HUD/Actions-tab-triggered UI, not schema/sync work): the generic always-available "Throw" action, and the Attack Roll Dialog's Hand select field.

---

### Story D — Attack trigger, execution engine & attack card
**User**: Player (during combat)  
**Delivers**: "Clicking a weapon action (Token HUD's Weapon Attacks list, or a weapon's attack button on the character sheet Actions tab) opens the Attack Roll Dialog — Flanking/Prone/Squeezing/High Ground auto-detected, Charge/Defensive Fighting/Non-lethal/Proficient manual toggles — rolls a d20, and posts an Attack card to chat with one row per target; a player can manually repeat attacks against their BAB pool (including from both hands while dual-wielding) until exhausted or they move. Hit/miss and damage are decided later, per target, by the defender (Story E)"  
**Routing**: Lead dev (execution engine, dialog, events) + Jr dev (HUD row, Actions tab rehome, chat card template)  
**Depends on**: Story B (action economy), Story C (ActionDataModel)

- [x] Build new bottom-row Token HUD control with two entries, **Weapon Attacks** and **Combat Maneuvers**, each expanding a list on click (same interaction pattern as the existing Movement Action control, not a shared button); Weapon Attacks eligibility per entry `item.system.isCarried && (item.system.isEquipped || action.requiresEquipped === false)`, enabled state `canUseHandAttack(combatant, wieldModeToBabHand(detectWieldMode(actor, item)))`; Combat Maneuvers renders a single Total Defense entry this phase (wired by Story E) — alpha.3 adds real maneuvers to the same list, no new HUD control needed then. **Deviation**: shipped as a full Vue takeover of core's `TokenHUD` (`TokenHudSrd35e.mts`, `TokenHudApp.vue`, mirroring the `CombatTrackerSrd35e` precedent) rather than a Handlebars-subclass decoration, per explicit direction to keep the whole system Vue-first — every native control (elevation, bars, visibility, lock, sort, config, status effects, movement actions, levels, target, combat) is faithfully reproduced with the same classes/`data-action` attributes so `BasePlaceableHUD`'s/`TokenHUD`'s native click handling and `movementActionHudDecoration.mts`'s `renderTokenHUD` hook keep working unmodified. The Combat Maneuvers entry is a UI shell only this story — clicking it shows a "not yet implemented" notice until Story E wires the real Total Defense mechanic (spend standard action + apply the AE).
- [x] Repurpose `CombatTab.vue`/`combatTab` into the Actions tab (id/label/tooltip rename); delete `AttackBonusSection.vue` entirely (CMB/CMD isn't a 3.5e concept — see §10.11)
- [x] Build out `WeaponsSection.vue` for real: one row per carried weapon action with resolved attack/damage/crit/range/type, plus the carried-gated attack button (works regardless of equip state, unlike the HUD)
- [x] Create `DamageRoll` (`src/dice/DamageRoll.mts`, sibling of `D20Roll`; pushed back from Phase 7)
- [x] Register `preUseAction`, `postUseAction`, `dealDamage`, `undoDealDamage` in `wellKnownEvents`
- [x] Define `UseActionContext` (incl. `hand`, `free`) and `ActionResult` — deferred to D.3 alongside `executeAction()`/`useAction()`, whose concrete needs determine the exact shape. **Deviation**: split per-action-kind instead of one flat shape — base `ActionResult` (`cancelled`/`reason`/`warnings`) plus `WeaponAttackActionResult extends ActionResult` (`attackTotal`/`nonLethal`/`attackMessage`); `ActionDataModel` is generic over its own result type (`TResult extends ActionResult`) so future action kinds declare their own result shape instead of piling fields onto one shared type.
- [x] Implement `actor.useAction()`: `preUseAction` cancellation, `canUseHandAttack()` gate (bypassed when `free: true`), spends standard action + 5 BAB from the acting hand; after a charge's mandatory attack resolves, calls `markMovedAfterAttack()` when `used.chargedThisTurn` is set (§10.1/§10.6, SRD's "single melee attack" restriction) rather than adding a second gating flag. **Deviation**: shipped as `Creature.useAction()` (not on the actor base) — wiring the HUD/sheet triggers to it is left to this story's still-open HUD/Actions-tab items above. **Follow-up fix**: `useAction()` takes `targetTokens?: TokenSrd35e[]` (not ids or resolved Actors) so an unlinked token's target always resolves to its own synthetic Actor — `game.actors.get(id)` always returned the shared prototype Actor, which broke targeting when multiple unlinked copies of the same Actor were on the scene.
- [x] Extend `D20RollDialogData`/`Result` with the optional `combatModifiers` checklist, split into Attack Type (Charge/Defensive Fighting/Non-lethal) and Combat Status (Flanking/High Ground/Squeezing/Prone/Proficient) sections, each toggle rendering a help-icon tooltip explaining its effect, plus a separate `damageBonus` formula field — D.2, complete. **Scope note**: Flanking shipped as a manual-only toggle in Story D (`autoDetected: false`); geometry auto-detection is now Story R.
- [x] Wire `isOnHigherGround()`/`actor.statuses.has('prone')`/`actor.statuses.has('squeezing')`/the combatant's `used.chargedThisTurn` flag auto-detection into `executeAction()`'s dialog call (D.3); Non-lethal's `checked` default comes from `item.system.properties.has(WEAPON_PROPERTY_NON_LETHAL)` (§10.3). Flanking is manual-only per the scope note above — no auto-detection wired for it in Story D. Shipped as `createCombatModifiers()` (`WeaponAttack/combatModifiers.mts`).
- [x] Reserve an Ammo select field slot in the dialog, shown only when the acting action has a non-null `range.ammoType` — populated by Story F
- [x] Add a Wield Mode `MultiOptionToggle` field (Primary Hand / Off-Hand / Two-Handed, §10.3) to the Attack Roll Dialog, pre-selected by `detectWieldMode(actor, item)` from the weapon's current `equippedSlotIds` but always user-overridable
- [x] Implement `ActionDataModel#executeAction()` (`ActionDataModel.mts`, Story C's file) — the public interface method `useAction()` calls on the action itself: accepts `targetIds: string[]`, truncated to `this.maxTargets` (§10.3 — always 1 for poc.10's weapon actions) with a warning if the caller offered more; open the Attack Roll Dialog (auto-detected + manual combat modifiers, roll mode), resolve `check`/`damage` formulas via `FormulaData.resolve()` (never `getRollData()`), reach check per target (melee only, doubled when the weapon has the `reach` property but excluding the attacker's own un-doubled reach unless `threatensAdjacent` is also set — spiked chain and homebrew equivalents opt out of the reach-weapon adjacent-foe dead zone, §10.3), TWF penalty applied to the resolved formula, D20Roll for the attack total — **no hit/miss decision and no damage roll here**; snapshot the resolved (unrolled) damage formula + damage bonus term + crit multiplier per target. **Deviation**: `Creature.useAction()` passes a single `targetId?: string` (not an array), so the truncation warning is currently unreachable dead code — revisit once/if multi-target selection is wired. **Follow-up fix**: reach/flanking/high-ground checks (`createCombatModifiers()`) take the target's own `TokenSrd35e` object threaded straight through from `Creature.useAction()` → `PrepareActionContext()` → `UseWeaponAttackContext.targetToken`, rather than re-deriving "the" token from a resolved target Actor — Actor → Token is ambiguous whenever multiple unlinked tokens share one prototype Actor, while Token → Actor is always lossless, so the Token is what gets threaded.
- [x] Apply the Charge/Defensive Fighting self-AE (`applyChargedAE()`/`applyDefensiveFightingAE()`, Story E) immediately once the dialog confirms those toggles were checked
- [x] Compute the non-lethal switch penalty (§10.3): −4 only when the dialog's final Non-lethal checked state differs from `item.system.properties.has(WEAPON_PROPERTY_NON_LETHAL)`, waived when `item.system.properties.has(WEAPON_PROPERTY_NON_LETHAL_NO_PENALTY)`; applied alongside `twfPenalty`, not folded into the toggle's own value
- [x] Implement `getWieldModeStrTerm(wieldMode)` and append it to the resolved damage formula (full STR / `$floor(str/2)` / `$floor(str*1.5)` per the dialog's Wield Mode selection, §10.3) — for the ranged/thrown default action, only appended when `item.system.properties.has(WEAPON_PROPERTY_THROWN)` (true ranged weapons don't add STR to damage)
- [x] Thread the Non-lethal toggle's checked state through to `result.nonLethal`, carried on the attack card's flags for Story E's eventual resolution/damage step to read
- [x] Add `buildAttackCard()` to `src/dice/rollMessages.mts` (precompiled `.hbs?raw` + `Handlebars.compile()`, reusing `appendModifierBreakdown()`), storing `flags.srd35e.attackCard` with one row per target. **Deviation**: shipped as `src/dice/chatCards/attackRollCard/attackRollCard.mts` per the dice/ folder restructure (chatCards/ split), reusing `buildDiceRollHtmlWithModifiers()` (renamed from `appendModifierBreakdown()`).
- [x] Create `src/dice/templates/attack-roll-card.hbs` (per-target rows, Apply per row, Change Target(s) button). **Deviation**: lives at `src/dice/chatCards/attackRollCard/attack-roll-card.hbs`. Apply-per-row button is Story E scope (hit resolution) — only Change Target(s) is wired this story.
- [x] Register the `renderChatMessageHTML` hook's delegated `data-action="retarget"` click handler (GM-only): re-syncs unresolved attack-card rows to `game.user.targets`. Shipped as `wireAttackRollCardButton()`/`onRetarget()`, gated to GM or the attacker's owner (not GM-only as originally scoped — matches the same owner-or-GM gating used elsewhere on this card). **Follow-up fix**: every attacker/target name shown in the roll dialog and this card (including `onRetarget()`'s rebuilt rows) reads the placed Token's own `name` (`token.name` / `actor.token?.name ?? actor.name`), not the shared Actor's `name` — unlinked tokens sharing one Actor can have distinct display names. Also added `canUserSeeActorName()` (`tokenNameVisibility.mts`): the GM always sees real names; players see them per Foundry's own `CONST.TOKEN_DISPLAY_MODES` nameplate rules. Live dialogs gate on it directly; the chat card's `content` is one static HTML string shared by every viewer, so a `redactAttackCardNames()` pass re-runs the check per viewer at actual render time via the existing `renderChatMessageHTML` hook.

**Verify**: Equip one weapon → the Weapon Attacks list has one entry. Equip two (dual-wield) → two entries, independently enabled per hand's action economy. Un-equip and un-carry a weapon → its entry disappears from the list; a `requiresEquipped: false` thrown weapon still has an entry while merely carried. Combat Maneuvers control expands to its one entry, Total Defense (verified in Story E) — no other maneuvers are functional this phase. Actions tab lists every carried weapon's action(s) with live data and a working attack button, regardless of equip state. Clicking either trigger opens the dialog with Flanking/Prone/Squeezing/High Ground pre-checked when actually true (unchecking any removes its modifier), Non-lethal pre-checked for a weapon with the `nonLethal` property and unchecked otherwise, Proficient a manual toggle (unchecked applies the −4 penalty), and posts an attack chat card matching the save-roll card's visual pattern — roll breakdown, one row per target, no hit/miss verdict yet. Manual repeat attack (BAB remaining, hasn't moved) succeeds without re-spending the standard action. Attacking from the off-hand applies the correct TWF penalty (light-weapon-aware) and half-STR damage bonus. Checking Charge or Defensive Fighting immediately applies the matching short-duration self-AE (visible as a status icon on the attacker). Charging into melee reach and then attacking pre-checks Charge automatically and blocks any further BAB-funded attack this turn, even though BAB may remain unspent — the same reach-based attack that follows a normal walk is unaffected. Flipping Non-lethal away from a weapon's natural default applies a −4 attack penalty (waived for a `nonLethalNoPenalty` weapon), carried through to the eventual resolution. A reach-weapon's melee attack succeeds against a target 10 ft away; a non-reach weapon's does not. A thrown dagger's damage includes the wield-mode STR term; a bow's ranged attack does not. A Damage Bonus entered in the dialog is stored, not yet folded into any roll. Moving after an attack blocks further BAB-funded attacks this turn. Change Target(s) re-syncs unresolved rows to the GM's current canvas selection without disturbing already-resolved rows.

---

### Story E — Roll Defense Dialog & attack resolution
**User**: GM (primarily) / Player (if `PLAYER_SELF_DEFENSE` is enabled)  
**Delivers**: "Clicking Apply on an attack card's target row opens that target's own defense dialog — Concealment, Cover, Total Defense, Charged, Defensive Fighting, Flat-Footed all auto-detected where possible — and resolves to a hit/miss verdict via a Resolution card that auto-applies damage on a hit, with an Undo available afterward"  
**Routing**: Lead dev (dialog + resolution engine, AE helpers) + Jr dev (MultiOptionToggle wiring, settings registration)  
**Depends on**: Story B (Total Defense spends a standard action), Story D (attack card + snapshot to resolve); optionally consumes Spike 3's verdict for the AE-duration shape (falls back to explicit turn-hook expiry otherwise)

- [x] Create `RollDefenseDialogConfig.mts`/`RollDefenseDialog.vue` (sibling of `D20RollDialogConfig`/`D20RollDialogApp.vue`): Combat Status checklist (Concealment formula, Covered `MultiOptionToggle`), Overrides checklist (Apply Half Damage, Ignore Critical Hit), Situational Bonus formula field, check-mode `MultiOptionToggle` (Normal/Touch/No Check), submit button — **standalone only**: not yet wired to a caller (`advanceActionChain()`/`continue()`'s `'damage'` case, below, is what will invoke `RollDefenseDialogConfig.roll()`)
- [x] Add `CHARGED_CONDITION_ID`, `DEFENSIVE_FIGHTING_CONDITION_ID`, `TOTAL_DEFENSE_CONDITION_ID` to `conditions.mts` (icon-only, same pattern as Prone/Squeezing)
- [x] Add `system.defense.criticalImmune` as a new derived boolean field on `CreatureSystemData` (defaulted `false`, same family as `defense.denyDexToAC`), read for the Ignore Critical Hit auto-detect; a Racial Trait AE targets it directly (`OVERRIDE` mode, value `true`) — field added and reset in `prepareBaseData()`; auto-detect read confirmed wired in `defenseCombatModifiers.mts`'s `ignoreCriticalHit` toggle (`checked: actor.system.defense.criticalImmune`). **Deviation**: the Racial Trait AE *producer* itself is deferred — there is no Race/Racial Trait item type in the codebase yet (`alpha.1` Races & Progression phase); nothing can author this AE until that phase lands. The field and its consumer are otherwise fully functional for a manually-authored AE in the interim.
- [x] Create `combatConditionAEs.mts`: `createShortDurationAE()` shared helper + `applyChargedAE()`/`applyDefensiveFightingAE()`, using Spike 3's confirmed duration mechanism (or its fallback) — **superseded per Spike 3's resolved verdict**: no bespoke `createShortDurationAE()` helper exists; each condition instead expires natively via its own `duration: { value: 1, units: 'turns' }` (`conditions.mts`) + `system.deleteOnExpiry: true` (self-delete in `ActiveEffectSrd35e#_onUpdate()`). `applyChargedAE()`/`applyDefensiveFightingAE()`/`applyTotalDefenseAE()` are thin `toggleStatusEffect()` wrappers; `CombatSrd35e#_onStartTurn()` no longer manually clears these, since expiry is fully native now
- [x] Implement the Total Defense special action, populating Story D's Combat Maneuvers HUD entry: spends the standard action, applies the Total Defense AE via the same shared helper
- [x] Create `src/dice/actionChainSteps.mts`: `ACTION_CHAIN_ID_SEPARATOR` + `buildActionChainId()` (§10.7's "Action Chain"); add `continue(stepId, message, targetId)` to `ActionDataModel` (`ActionDataModel.mts`, Story C's file) handling the `'damage'` sentinel (§10.4) for every poc.10 weapon action. **Deviation**: lives at `src/dice/chatCards/attackRollCard/actionChainSteps.mts`; the sealed shell method is `continueAction()`, dispatching to an overridable `_continue()` (matches the existing `executeAction()`/`_canExecute()`/`_executeCheck()`/`_postExecute()` sealed-shell pattern) rather than one directly-overridden `continue()`
- [x] Implement `advanceActionChain()`: the generic `data-action="apply-attack"` handler — splits `attackCard.actionUuid` back into an actor UUID + action id, resolves the actor via `fromUuid()` and the action via `actor.system.attacks.actions.find()` (same collection `useAction()` already searches, §10.7), then calls `action.continue(attackCard.stepId, message, targetId)` — no step registry. **Deviation**: calls `action.continueAction(stepId, message, targetId)` (see naming deviation above)
- [x] Implement `ActionDataModel#continue()`'s `'damage'` case: opens the Roll Defense Dialog for the clicked target, folds its result together with the attack card's stored `attackTotal`/`isCriticalThreat` into a final hit/miss + crit-confirm (`evaluateDefense()`), rolls damage (only if hit, applying Apply Half Damage if checked), and posts the Resolution card — which itself auto-applies that damage to the target's HP as part of being created. Shipped as `WeaponAttackDataModel#_continue()`; resolves the attacker/target's `ActionParticipant` (Actor or Token, token-preference policy — `@items/baseItem/actions/logic/actionParticipant.mts`) from the attack card's persisted UUIDs before building the dialog data
- [x] Implement the Concealment miss-chance roll (d% vs. the resolved Concealment formula value) inside `evaluateDefense()`
- [x] Gate `continue()`'s `'damage'` case's Roll Defense Dialog to the GM, or the target's owner when `PLAYER_SELF_DEFENSE` is enabled — `advanceActionChain()` itself is already generic/ungated (above); this permission check lives in the action's own `continue()`, not the dispatcher, since a future step could have a different rule. Enforced both in `_continue()` itself and (defense-in-depth, so the button doesn't even render) in `attackRollCard.mts`'s `wireAttackRollCardButton()`
- [x] Add `buildResolutionCard()` to `src/dice/rollMessages.mts`, storing `flags.srd35e.resolutionCard` (`hit`/`appliedAmount`/`actionEconomySpent`/`undone`) and calling `target.takeDamage()` as part of posting the card when it was a hit. **Deviation**: lives at `src/dice/chatCards/resolutionCard/resolutionCard.mts`; calls `target.updateHP()` (current HP-update API, not `takeDamage()`)
- [x] Create `src/dice/templates/resolution-card.hbs` (defended-AC/roll-mode/toggle summary, damage roll + "Applied: N damage" on a hit, Undo button). **Deviation**: lives at `src/dice/chatCards/resolutionCard/resolution-card.hbs`
- [x] Wire the `data-action="undo-resolution"` click handler (reads `flags.srd35e.resolutionCard`, reverses `appliedAmount` via `target.takeDamage(-appliedAmount, ...)`, emits `undoDealDamage`, refunds the attacker's `actionEconomySpent` via `refundStandardAction()`/`refundHandBab()` when non-null, sets `undone = true`)
- [x] Add `PLAYER_SELF_DEFENSE` to `src/settings/combat/constants.mts` + register it, default `true` during development (`// TODO: flip to false before release`)
- [x] *(Added scope, not in original spec)* Add `ROLLED_DEFENSE_VARIANT` setting (house rule: replaces AC's flat +10 base with a 1d20 roll) — registered and exposed in Combat Settings' new Defense section; not yet consumed anywhere (Roll Defense Dialog doesn't exist yet)
- [x] Implement `buildDocumentDataMap()`/`FormulaData._buildFamiliarFromDocumentMap()`'s preferred-alias override for the `self` context; wire `attacker`/`target`/`defender` context names into both dialogs' Situational Bonus fields. **Deviation**: the actual functions are `buildDocumentFamiliar()` (`registry.mts`) and `FormulaData.buildFamiliarSchema()`/`.resolve()`/`.resolveSource()`/`.resolveDisplaySource()` — no `_buildFamiliarFromDocumentMap()` exists in the current Formula system. Added an optional `preferredAlias`/`preferredSelfAlias` (`PreferredContextAlias { term, label }`) param threaded through all of those, plus `RollDialogStore.mts`'s `resolveFormulaNumber`/`resolveFormulaString`. `self` always keeps resolving (literal `documentDataMap.self` key, per `resolveContextDocData`'s direct-lookup-first order) — the preferred term is an additional alias/display override, not a replacement. Attack dialog (`WeaponAttackRollDialogStore.mts`, shared with Ranged) uses `attacker`; Roll Defense Dialog (`RollDefenseDialogStore.mts`) uses `defender`. Target's existing "Defender" display override on the Attack dialog is unchanged/separate.
- [x] Consume Spike 1's concealment-spike verdict — **no-go**: the Concealment field stays 100% manual (no pre-fill task added)

**Verify**: Clicking Apply on an attack card's target row opens the Roll Defense Dialog pre-checked for whatever's actually true of that target (Flat-Footed, Charged, Total Defense, Defensive Fighting) — unchecking any removes its effect from resolution. Setting a Concealment value triggers a miss-chance roll that can override an otherwise-successful hit. Selecting Covered vs. Improved Cover are mutually exclusive. Ignore Critical Hit auto-checks for an actor with `system.defense.criticalImmune === true`. Clicking Defend posts a Resolution card with the correct hit/miss verdict; on a hit, the target's HP has already dropped by the rolled (and possibly halved) amount with no separate Apply step, and an Undo button reverses both the damage and the attacker's spent action economy together. A miss's Resolution card shows no damage and no Undo button (the attacker's spent action, if any, simply isn't refundable for a miss). Charging or fighting defensively via the Attack Roll Dialog visibly applies a short-duration self-AE that a *different* attacker's Roll Defense Dialog later auto-detects.

---

### Story F — Projectile and generic ranged attacks & ammo
**User**: Player (during combat)  
**Status**: ✅ Complete — implemented, automatically verified, and user-tested/approved

**Delivers when complete**: "Projectile attacks use generic/shared ranged behavior, allow players to choose eligible ammunition, apply ranged modifiers, and resolve through the attack/defense/resolution flow. Projectile execution provides the ranged-provocation signal consumed by Story G. Story U handles ammunition recovery; Story T implements thrown-specific behavior using Story F's shared ranged infrastructure."
**Routing**: Lead dev (attack models, execution/resolution, ammo consumption) + Jr dev (action editor, dialog/card UI)
**Depends on**: Story C (action hierarchy), Story D (Attack Roll Dialog and attack-card infrastructure), Story E (defense/resolution infrastructure). In the agreed execution order, also consumes Story H's severity tiers and Story J's typed-damage behavior.

Action authoring, ranged modifiers, preparation diagnostics, ammo selection/expenditure, ranged provocation and shared attack/defense/resolution integration have focused regression coverage. Story U separately owns ammo recovery; Story T separately covers thrown weapon attacks.

#### Completed foundations

- [x] Create new `Ammo` item type (extends `PhysicalItem`; `quantity`, `ammoType`) — schema/document/sheet implemented in the preceding ammo branch; consumption remains below and recovery is Story U
- [x] Add Container classification (`containerType: bag/quiver/purse`), nullable type/subtype allow-lists, and `allowsCurrency`; implement rejection warnings and the type/subtype checkbox UI, container-type selector, and currency visibility/contribution gating. **Deviation**: no persisted `isQuiver` or All/None/Specific toggle; see §10.9 for implemented semantics.
- [x] Implement `Ammo.getContributedActorChanges()`: push a `system.attacks.ammoOptions` entry (`{ itemUuid, name, ammoType, quantity }`) when the ammo is carried loose or carried inside a container whose `containerType` is `'quiver'`
- [x] Add `system.attacks.ammoOptions` derived array field to `CreatureSystemData`
- [x] Register `Ammo` in `system.json.template`/`registration.mts` — already implemented in the preceding ammo branch
- [x] Preserve saved ammo/base-weapon type selections through cache loading and invalidation without document writes or shared-cache pollution

#### Projectile data model and roll dialog

- [x] Split shared abstract `RangedWeaponAttack` from concrete `ProjectileAttack`; register only valid `melee_weapon_attack`/`projectile_attack` schema discriminants. Leave thrown registration/authoring disabled until its own model exists
- [x] Seed each missing desired default action separately with a scalar `type`, preserving user-edited actions
- [x] Dispatch context preparation through the concrete attack constructor so projectile attacks use DEX; correct action availability for inactive combat, free attacks, prepaid charge attacks, and valid tier substitutions
- [x] Add projectile schema groundwork (`isAmmoRequired`, nonblank-name `allowedAmmoBaseTypes`, `strRating`) and ranged attack/damage modifier hooks
- [x] Apply composite-bow STR-rating rules to projectile attacks using STR for damage: for a positive `strRating`, cap the applied STR modifier at the rating and automatically apply a fixed −2 attack modifier when the attacker's STR modifier is below it. A rating of 0 means no rating, so neither the cap nor penalty applies. Keep the attack modifier immutable in the roll dialog, not a user-editable toggle.
- [x] Separate melee-only combat modifiers from shared/ranged modifiers; retain defensive fighting for both melee and ranged attacks and enforce the ranged prone-use property
- [x] Supply range-increment attack penalties to the roll dialog when distance is measurable; allow missing targets/tokens with an explicit range-not-calculated warning and the existing situational modifier for manual penalties
- [x] Pass eligible ammo options to the ranged dialog by exact base-name membership and return its selected UUID; omit the picker when `isAmmoRequired === false`
- [x] Complete the projectile data model beyond the roll dialog: preparation diagnostics, selected-ammo validation/context, consumption, and post-dialog execution/resolution behavior
- [x] Complete ammunition choice behavior: show the choice only when `isAmmoRequired` is true; include zero-quantity options labeled with their quantity; keep it visible when no options are available; allow the attack but add the existing violation to the Attack card when ammo is unavailable, unselected, stale, or depleted; revalidate before consumption

#### Follow-up 1 — Projectile action editor

- [x] Complete projectile/ranged field authoring, including STR rating (visible only when Use STR for Damage is enabled), range increment, and properties, with view-aware values and permission-aware controls; existing editor/store scaffolding is not a finished editor. `AmmoRequirement.vue` already conditionally shows allowed ammo-type choices when `isAmmoRequired` is enabled; retain this behavior rather than reimplementing it.
- [x] Add the editable target-distance field to the ranged Attack Roll Dialog: populate it from measured distance when available, default to 10 ft when there is no target, and update the range modifier immediately when edited.
- [x] Include the firing-into-melee penalty in ranged attack modifiers; automatically detect whether the target is engaged with a visible friendly token by checking either participant's current melee reach, and expose it as an auto-detected combat-status toggle.

#### Prerelease playtest — ranged attacks

- [ ] Exclude the attacker from firing-into-melee detection: an attacker alone among enemies does not incur this penalty merely for being in their melee reach. Other qualifying allies can still trigger it. Independently retain the enemies' eligible AoOs against the ranged attack, and test both cases.
- [ ] Show the provoking-action symbol beside ranged attacks in the token HUD, consistent with provoking movement actions; verify its combat visibility and non-provoking actions.

#### Follow-up 2 — Projectile chat cards and Roll Defense Dialog

- [x] Work through **all projectile Attack card behavior**: snapshot and display selected ammunition; preserve ammunition, ranged modifiers, target distance, warnings, and resolution history through retargeting; support untargeted attacks. Focused tests cover these behaviors; the existing melee card alone is not evidence this is complete.
- [x] Work through **all projectile Roll Defense Dialog behavior** and its context/modifier/critical handling
- [x] Work through **all projectile Resolution card behavior**, including damage, application, and Undo; preserve typed-damage behavior while adapting the melee pipeline
- [x] Implement ammo consumption: decrement the **selected** `Ammo` item's quantity per attack (hit or miss), snapshot its reference for resolution/recovery, and skip consumption for `isAmmoRequired === false`; Undo restores the shot and replay spends again.
- [x] Emit the ranged-provocation signal from projectile attack execution for Story G to consume; projectile attacks are not themselves eligible AoO responses
- [x] Snapshot ranged modifiers, editable target distance, selected ammo, and ammo availability violations on the Attack card; preserve them through retargeting and resolution

**Projectile boundary verification**: focused unit/component regressions cover concrete STR/DEX context dispatch, ranged modifiers, preparation diagnostics, ammo choices including empty stacks, selected-ammo expenditure, competing attacks, Undo/replay, and projectile defense/critical outcomes and snapshots. Shared resolution and typed-damage regressions cover damage application and attribution. User-led Foundry testing is approved; ammo recovery is Story U.

**User-led Foundry testing**: approved. The test scope covers projectile Attack → Roll Defense → Resolution, untargeted/retargeted cases, ammo spend/Undo/replay and ranged-provocation invitations. Ammo recovery is verified separately in Story U.

---

### Story T — Thrown weapon attacks
**User**: Player (during combat)
**Status**: Planned — separate from Story F's projectile and generic/shared ranged work
**Delivers**: "Thrown weapons use their own ranged attack model and consume the thrown item itself; characters can also use a generic Throw action for eligible held items without a dedicated thrown action."
**Depends on**: Story C (action hierarchy and weapon action authoring), Stories D/E (attack dialog, cards, defense, and resolution), and Story F's generic/shared ranged infrastructure. Story T owns only thrown-specific behavior; projectile and generic ranged work remain in Story F.

- [ ] Implement a dedicated thrown ranged leaf with its own schema discriminant, context/modifiers, authoring, sync, and HUD wiring; do not register `thrown_attack` against `ProjectileAttack`
- [ ] Implement thrown-item quantity consumption, roll-dialog behavior, and chat/defense/resolution integration separately from projectile ammunition
- [ ] Add the generic, always-available "Throw" HUD/Actions-tab action (§10.4): throws whatever is held in a free/freeable hand at a flat −4 attack penalty, 10-ft range increment, crit only on natural 20 (×2 damage), for items without a dedicated thrown action

**Verify**: Dedicated thrown actions use their own model and consume the thrown weapon's quantity on each attempt; the generic Throw action can use an eligible held item without a dedicated thrown action and applies its specified penalty, range increment, and critical rules. Verify thrown Attack → Roll Defense → Resolution independently from projectile ammunition selection and recovery.

---

### Story U — Ammunition recovery
**User**: GM
**Status**: 🔶 In Progress — implementation and focused tests complete; live Foundry verification pending
**Delivers**: "Ammunition recovery is configurable per item and globally. The GM can recover eligible ammunition from the Combat Tracker manually at any time, or have it recovered automatically at combat end."
**Depends on**: Story F's selected-ammo consumption and resolved hit/miss outcomes.

- [x] Replace `Ammo.system.isAlwaysRecoverable` with integer `Ammo.system.recoveryChance` (0–100, default 50), and add a tested d100 recovery calculation. No legacy migration is required for this PoC data.
- [x] Integrate one d100 roll per eligible shot and recover on `roll <= recoveryChance`; hits are eligible only at 100%.
- [x] Add a GM game setting for automatic ammo recovery, default `true` (recovery behavior is integrated below).
- [x] Add a world setting to disable ammunition requirements, selection, consumption, and recovery tracking.
- [x] Track presumed misses for party-member attackers, keyed per shot by attack attempt (owner and item retained); withdraw ordinary hits and retain 100%-chance hits. Preserve tracking across turns/rounds.
- [x] Add a GM recovery button to the Combat Tracker, disabled when the queue is empty; manual recovery clears the current queue and posts a detailed recovery chat card with Undo.
- [x] When automatic recovery is enabled, resolve tracked ammunition at combat end. When disabled and the queue is nonempty, offer Recover and End, Ignore and End, or Cancel.
- [x] For attacks outside combat, automatically resolve recovery after each attack when automatic recovery is enabled; otherwise, do not recover out-of-combat ammunition
- [x] Add focused tests for recovery chance boundaries, hit/miss eligibility, automatic/manual modes, repeated manual recovery, and out-of-combat behavior

**Verify**: A GM can recover ammo manually during combat, see the result and Undo it, then recover later expended ammo again. With automatic recovery enabled, tracked ammo is resolved when combat ends and out-of-combat attacks recover immediately. With it disabled, combat recovery remains manual and out-of-combat attacks do not recover ammo. Recovery uses each ammo stack's `recoveryChance`; 100% also recovers ammo that hit.

---

### Story V — Quick-access containers and item limits
**User**: Player and GM
**Status**: ✅ Complete — implementation, focused unit/E2E verification, and user approval complete
**Delivers**: "Quick-access containers let their contents be drawn as if loose, and containers can limit the number of items they hold."
**Depends on**: Story F's container foundations.

- [x] Ensure items inside quivers are treated the same as items not in containers for quick drawing.
- [x] Add an option to limit the number of items in a container, such as a sheath that holds only one sword. Limits count stack quantity; a one-item sword sheath can use the quiver type with the existing sword filters.

**Container foundation verification**: a disallowed type/subtype drop warns without adding the item; an accepted world-item drop appears without reopening the sheet. Clearing the type selection removes restrictions. Purses reject items and retain their coin field. Disabling Allow Currency hides the coin field and excludes coins from rollups without clearing their stored stacks. Focused unit tests cover preparation/acceptance, drop routing/refresh, and base-name cache/lifecycle; these are not full live-Foundry verification of every control.

**Verified**: Unit tests in `tests/unit/documents/container.test.mts` and `tests/unit/documents/stowedItemEconomy.test.mts` cover quantity-based limits, existing-stack accounting, free quiver retrieval, and ordinary-container retrieval costs. `tests/e2e/container-quick-draw.spec.ts` verifies the limit field, rejected over-capacity additions/quantity increases, and equipping a quivered item without paying a second move action. The focused unit tests passed (19 tests); the Foundry E2E passed (1 test), along with lint, type-check, and build.

**Review follow-up**: Quick retrieval still requires the current bonus-turn participant, without reserving or spending an action. Quantity updates resolve world-item containers and validate the resulting container; direct moves and removals reconcile the affected count rollups. Focused Foundry tests cover these cases, including moving a previously loose item; 52 focused unit tests and the isolated distribution build also passed.

**Additional review follow-up**: Deleting a populated container clears its contents' backlinks without treating cleanup as a retrieval or reconciling against the deleted container. Direct moves validate cycles and all destination restrictions against the projected item, including effective quantity, subtype, and weight; validation projections do not subscribe to live contents. The focused unit tests (36), five isolated Foundry tests, and distribution build passed.

---

### Story H — PreparationWarning alerts/warnings split
**Status**: ✅ Complete. Implemented, automatically verified, and user-tested/approved.
**User**: GM
**Delivers**: "Advisory diagnostics appear on the sheet's warnings tab without a summary banner; alerts also generate the banner. A GM can promote/demote an individual diagnostic without changing the underlying mechanics."
**Routing**: Lead dev
**Depends on**: none structurally. Scheduled immediately after merged Story E; Story F will consume the severity tiers without temporary alert behavior.

#### Baseline evidence (before H implementation)

- `PreparationWarning` already declares `severity: 'warning' | 'error'`; both push helpers default to `warning`. Actor/item invalid AE-target diagnostics explicitly use `error`. The previous claim that severity did not exist was stale.
- `PreparationWarningsBanner.vue` currently counts every diagnostic regardless of severity. `PreparationWarningsTab.vue` lists all diagnostics and distinguishes errors visually, but has no severity controls.
- Banner dismissal is browser-session/per-document state keyed by source UUID + field. Diagnostics are rebuilt during preparation, so changing a transient warning object alone cannot provide a durable GM override.
- Actor sheets aggregate their own diagnostics and owned-item diagnostics. Stable diagnostic identity and override ownership must account for the same source appearing on more than one sheet.
- Story C initially shipped `MeleeWeaponAttack` and `RangedWeaponAttack` with thrown as a property; current Story F/T scope supersedes that design with an abstract `RangedWeaponAttack`, concrete `ProjectileAttack`, and a separate pending thrown leaf. The action formula-resolution path emits diagnostics for resolution failures; it does not establish a general "default fields are incomplete" rule.
- The proposed Container "can't hold anything" advisory is not part of Story F; the current filter UI treats empty type selections as unrestricted, and no explicit None state is planned.

#### Design decisions — Phase 0

- [x] **GM intent**: A GM may decide that a diagnostic is not concerning for their campaign (including house rules) and remove its banner prominence without removing its warnings-tab entry. This must work even when the diagnostic is normally an error; it does not change mechanical validation or make an invalid formula executable.
- [x] **Controls and presentation**: Retain the flat diagnostic list. Put per-row management behind an obvious kebab (three-dot) menu, using the approved **Show banner / Tab only / Reset to default** labels.
- [x] **Persistence and source ownership**: Persist GM overrides on the diagnostic's source document, surviving reloads and shared across viewers. A diagnostic shown on an aggregate actor sheet and its source item/effect sheet must resolve the same override. Reset restores the producer's default rather than saving a redundant explicit default.
- [x] **Permissions and view modes**: GMs may manage diagnostics in edit, play and true modes. Non-GMs cannot manage them in any mode; enforce this in the mutation path as well as by hiding controls. Existing diagnostic visibility is not broadened by this story.
- [x] **Working melee-first delivery**: H must ship a useful diagnostic flow for current melee attack actions, not infrastructure alone. Include melee diagnostic production and management in the first deliverable. Put shared handling in the action architecture so new action types inherit it by default as they are added; do not expand this story into ranged/ammo or other future actions.
- [x] **Re-promotion**: A GM can promote a downgraded diagnostic back to banner prominence, and promotion must reopen a previously dismissed banner.
- [x] **Severity semantics**: Preserve technical `warning`/`error` independently of banner prominence. The kebab menu offers **Show banner / Tab only / Reset to default**. Demotion does not change technical classification or execution validity. Existing diagnostics retain their current banner behavior by default.
- [x] **Diagnostic eligibility**: Start with missing/invalid melee attack and damage formulas, including unresolved references when the required context is available. These normally show a banner and can be downgraded. Valid defaults (including a zero attack bonus), system-created state and the thrown property alone are not defects. Context-dependent checks defer until the context is available; suppression never makes a broken formula executable.
- [x] **Diagnostic identity**: Use stable per-action/per-formula rule identifiers, not message text or array position, so separate actions on the same item do not share an override and reordering or editing formulas does not arbitrarily change identity.
- [x] **Dismissal details**: Tab-only diagnostic changes do not reopen a dismissed alert banner. Promotion, including Reset restoring banner prominence, reopens it.

#### Completion checklist

- [x] Implement the approved alert/advisory model in `preparationWarnings.mts` and all relevant producers/consumers; preserve the approved mapping for existing `warning`/`error` diagnostics
- [x] Add GM-only per-diagnostic promotion/demotion controls and the approved persistence/reset behavior
- [x] Show all permitted diagnostics on the warnings tab; only alert-classified diagnostics contribute to the summary banner
- [x] Deliver the agreed melee attack diagnostics together with the management flow, using stable per-action/rule identity and shared action-level handling inherited by future action types; apply the approved producer defaults rather than blanket-flagging default actions
- [x] Keep any future Container "can't hold anything" diagnostic advisory-only; do not pull Container schema or a producer into H. The diagnostic is not currently assigned to Story F because empty type selections remain unrestricted.
- [x] Audit existing call sites and test severity mapping, aggregated-source identity, override permissions/lifetime, and banner dismissal behavior

**Execution grouping (approved)**: The first deliverable includes the severity/override contract, store integration, banner/tab kebab controls, localization, useful current melee attack diagnostics and focused tests together as one buildable vertical slice. Do not ship an infrastructure-only slice and defer all diagnostic producers. Story F uses the shared severity system for ranged formula checks and card violations.

#### Implementation notes

- Banner dismissal tracks diagnostic identity/revision pairs individually per sheet for the browser session. Demoting or removing a diagnostic preserves dismissal of remaining diagnostics; new identities and promotion/reset revisions still reopen the banner.
- Warning management requires both GM status and application-level sheet editability, rechecked by the store action and exposed through `canManagePreparationWarnings` for controls. Read-only sheets cannot persist overrides; editable Play/True sheets remain supported.
- Source preference reads use loaded compendium documents, traversing embedded sources from their cached root; writes resolve the full UUID asynchronously and retain GM/locked-pack checks. ActiveEffect key/value/condition diagnostics carry per-change/per-rule IDs through the multi-host helper, so two failing changes targeting the same field do not share preferences.
- Existing producers keep technical severity and banner defaults. `pushPreparationWarning()` accepts optional `{ id, defaultBanner }`; a future Container advisory, if reintroduced with an explicit "holds nothing" state, should use `defaultBanner: false`.
- GM preferences are stored at `flags.srd35e.preparationWarningOverrides.<encoded diagnostic id>` on the source document. The record contains `banner: boolean | null` and a revision; `null` restores the producer default, while the revision ensures promotion/reset is not hidden by old browser-session dismissals.
- Attack/damage roll-formula checks live in `ActionDataModel.resolveFormulaFields()`, after the existing FINAL/POST effect resolution. Stable identity is `action:<action id>:formula:<field>`. Melee and projectile actions inherit roll-formula validation; future action subtypes inherit it by default.
- Missing formulas and invalid resolved roll syntax are errors with banner prominence by default. Existing FormulaFamiliar resolution failures use the same per-action identity; references to a declared but unavailable owner context defer diagnostics until that context exists. These checks do not change action execution rules.
- The kebab is visible to GMs in all modes; the write helper independently rechecks GM permission, source availability and locked-compendium state. Errors surface through the existing notification/logging mechanism.
- `DocumentSheetStore.documentActions.setPreparationWarningBanner()` owns mutation orchestration, pending state, document refresh and error reporting. The tab calls this public action and only closes its menu after success; it does not access `_storeUtils`.
- Store-boundary refactor verification: 17 warning-management/shared HP-editability tests and typecheck pass, including concurrent-write prevention, failed-write cleanup, permission rechecks and management in all three modes.
- User-tested and approved.

**Automated verification**: 52 unit tests across the new diagnostic suites and adjacent FormulaData/RollFormulaStringField suites pass. Two real Foundry E2E cases pass: source preference persistence across reload plus promotion/dismissal/reset, and synchronized management from actor/owned-weapon sheets. `npm run build:dist` passes lint, typecheck, pack validation and bundling. `npm run build` passed its prebuild checks but deployment hit a running Foundry pack's `EBUSY` lock; the isolated dist build was used rather than stopping the shared dev instance.

**Verify (after design approval)**: A real melee action fixture produces the agreed diagnostic. A GM uses its obvious row kebab menu in any sheet mode to demote banner prominence without losing the tab entry, promote it again (reopening a dismissed banner), or reset to the producer default. Non-GMs cannot mutate overrides. Changes survive reloads and remain consistent across source/aggregate sheets. Separate melee actions retain separate diagnostic identities. Existing diagnostics retain their approved severity behavior, and a valid default action is not incorrectly reported as incomplete.

---

### Story G — Attacks of Opportunity
**Status**: ✅ Complete for the implemented scope, with the missing-card report above still requiring reproduction.
**User**: Player / GM (during combat)  

**Delivers**: Provoking actions create public opt-in cards and ordered AoO opportunities using Story O's bonus rounds; movement resolves against recorded positions.

**Depends on**: Story B (movement/action economy), Stories D/E (attack and defense), Story O (bonus rounds), Story Q (threat geometry), and Story F's ranged-provocation signal.

- [x] Add `canBeUsedAsAoO` to the action schema and actor-side action projection; melee attacks default to eligible, projectile/thrown attacks do not, and other action types may opt in
- [x] Add a dedicated AoO Attacks HUD palette containing only eligible actions; select the reaction action on the bonus turn
- [x] Detect qualifying movement and non-spatial provoking actions, including standing; consume Story F's ranged-provocation signal; handle 5-foot steps and Withdraw's starting-square exception
- [x] Record each threatening combatant's first qualifying position per movement; order positions by path and same-position reactors by initiative
- [x] Create public, round-ID-specific opt-in cards; allow owners or the GM to opt in and the GM to start now or later with the selected participants
- [x] Recheck availability at card creation, opt-in, start and attack commitment; limit movement to one opportunity per threatened combatant per combat round, while retaining separate non-movement provoking actions
- [x] Resolve a single eligible melee attack at full normal attack bonus using the recorded position; spend one AoO only on commitment without consuming normal actions or iterative BAB
- [x] Extend Story O with a suspension stack: a reaction sequence started during an active bonus sequence suspends the parent and, when ended, resumes it at the same round, participant and budget, preserving spent resources (§10.10 "Nested reactions")
- [x] Design/test permissions, multiple owners, duplicate clicks, concurrent changes, reload, stale rounds and target/token identity

**Verify**: A move granted by a bonus round that leaves a threatened square creates an AoO card. Starting that AoO round suspends the parent bonus round. Ending it resumes the parent with the same participant and spent movement, without returning to or changing the normal turn. Multiple attackers at different path positions act in path order, with initiative breaking ties at a position. One attacker threatening several squares gets only its first movement opportunity against that mover in the combat round, including across separate drags; a new reactor, a later combat round, or a separate non-movement provoking action can still create an opportunity when capacity permits. A 5-foot step does not provoke; Withdraw can provoke after its starting square. Standing or making a projectile attack while threatened provokes. Delayed start preserves the correct round ID, rechecks capacity, and leaves the normal turn intact.

#### Prerelease playtest — AoO experience

- [ ] Conduct a design pass on the AoO card and the full reaction process, from the provoking action and opt-in through the bonus turn and completion. Agree on the revised experience before implementing it.
- [ ] Replace the separate AoO Attacks token-HUD menu during an AoO bonus round: show an available AoO action in the normal action's existing position, and disable actions without an AoO counterpart. Preserve normal menus outside the AoO round; verify eligibility and spending through the revised flow.

---

### Story O — Bonus-round foundation
**Status**: ✅ Complete. Implemented, automatically verified, and user-tested/approved, including multiplayer testing.  
**User**: GM / player

**Delivers**: A persistent, identifiable bonus sequence in the combat tracker, separate from normal turn progression, designed to support different granted actions.

**Depends on**: Existing combat tracker and action economy (Stories A/B).

**Implementation**: The tracker can create, discard and start multiple persistent pending sequences, with participant grants, multiple isolated rounds, and explicit GM completion. Next, Skip and rewind operate on the sequence without advancing normal combat or resetting normal budgets and durations. Rewinding does not refund resources. Owners request turn completion through the active GM, which checks the authenticated sender, permissions and turn revision.

The GM opens a modeless planning window to create or edit a pending sequence. Participants initially follow initiative order; the GM can toggle them, reorder them, and assign grants through a checkbox grid. Editing preserves the sequence ID and retained round IDs; stale edits or edits after start/discard are rejected. The window can save a pending sequence or save and start it; Start and Discard also remain in the tracker. If starting fails, the saved sequence remains pending. Create/Save and Start checks for an active sequence within the serialized GM operation before saving; if one exists, nothing is saved and the planner remains open with an explanation. Story O permits one active sequence. Nested reactions triggered from within a bonus sequence (for example, a granted move that provokes) require Story G's suspension stack (§10.10 "Nested reactions").

Bonus budgets and attack, item and movement receipts are stored on GM-controlled Combat flags. Standing, Total Defense, attack settlement, item updates and movement use active-GM authority; equip/stow and movement are reserved before the change and settled afterwards. Bonus Undo routes to the active GM and uses the original combat and budget; attack refund uses a once-only receipt and item/prone Undo requires a GM-authored card. Movement tracks per-budget sessions and native Undo; chat Undo refuses to cross intervening movements from another budget. Total Defense retains its existing normal-turn effect duration.

**Current limits and recovery**: Hidden combatants may participate but remain hidden in the player-facing tracker. Bonus attack messages use Foundry's normal message visibility modes; the attack receipt stored on Combat contains identifiers and spending metadata, not the roll result. Combat flags are visible to clients. GMs can assign an AoO grant manually, but executing and settling AoOs against the shared pool remains Story G work. Only one active GM browser session is supported: serialization is local to that client, not a distributed lock, so concurrent GM sessions and failover are unsupported. Socket deduplication is bounded and in-memory. Pending operations block navigation; the GM can mark an operation reconciled after inspecting and manually correcting the affected documents and budget, and confirming no request is still in flight. This cancels an attack or closes an item/movement operation; it does not automatically repair partial writes. Card Undo processing markers also require manual inspection and reconciliation. Neither mechanism is transactional.

Multi-session GM authority and failover are deferred to the [post-release wishlist](../post-release/WISHLIST.md#multiple-gm-sessions-and-bonus-round-failover).

**Verification**: Unit tests cover persistence, editing, serialized start, budgets, navigation, authority and tracker projection. The user completed UAT and multiplayer testing in Foundry and approved the story. Multi-session GM failover remains a documented limitation (see above).

- [x] Design and implement persistent pending/active/completed bonus-round state, stable IDs, participant ordering and action grants; do not make the foundation AoO-specific
- [x] Show the bonus sequence in the combat tracker in place of the normal turn list, with animated transitions; provide GM start, Next, Skip and End controls, preserving the normal turn and avoiding normal turn-start resets and duration expiry
- [x] Support the AoO consumer in Story G while designing for later granted move actions and surprise rounds; do not implement marshal abilities or surprise-round rules here
- [x] Verify delayed start, multiple pending rounds, reload, permissions and return to the current normal turn; settle authority and concurrent-update handling during detailed design

#### Prerelease playtest — bonus rounds

- [ ] Move the active-token combat ring to the current bonus-round combatant, including participant changes and nested reactions, and restore it to the correct combatant when the bonus round ends.
- [ ] Conduct a broader bonus-round update pass, including the ring and [Story G's AoO card and HUD redesign](#prerelease-playtest--aoo-experience); agree on the complete scope and interaction design before implementation.

**Verify**: Starting and completing a bonus sequence, including one started turns after creation, returns to the normal turn current at start without refilling normal action pools, clearing movement history or advancing ordinary combat durations.

---

### Story P — Weapon-based trip and action chains
**Status**: Deferred to [alpha.3 Trip](../alpha/phase-03-action-system.md#trip). Opposed ability checks are outside the combat PoC and are expected to be considered alongside skill checks during the upcoming alpha reorganization. The movement-ending AoO integration moves with Trip.

---

### Story Q — Threat detection and visualization
**Status**: ✅ Complete. Implemented, automatically verified, and user-approved.
**User**: Player / GM

**Delivers**: Shared threat geometry and selected-token-relative threat overlays with world and per-token visualization controls. Detecting provoking actions and handling reactions belong to Story G.

- [x] Implement shared square-grid footprint/reach geometry, including reach-weapon dead zones, and align melee validation; approved after 56 targeted tests and an isolated dist build
- [x] Resolve eligible melee attacks into shared threat geometry for visualization and later reuse by Story G
- [x] Show threatened squares in orange and GM-only availability in red; respect the existing world setting
- [x] Add world-level threatened-square display timing: Only in combat (default) / Whenever a token is selected; keep badges available outside combat, and verify setting changes and combat start/end refresh without reselection
- [x] Add the default-on Display Emitted Threat option to token and prototype-token settings without changing mechanical threat or AoO detection
- [x] Verify combined selected-token-relative threats, disposition, visibility, reach weapons, display controls and square-grid scope

---

### Story R — Flanking
**Status**: ✅ Complete. Implemented, automatically verified (unit tests + isolated `build:dist`), and user-approved across several live-testing rounds (anchor-corner growth direction, occupancy exclusion, badge margin).
**User**: Player / GM

**Delivers**: Flanking geometry, its melee attack bonus and per-square threat/flanking icon badges. See [Per-square threat/flanking icon badges](#per-square-threatflanking-icon-badges) for the agreed interaction.

- [x] Implement flanking eligibility and geometry, including an ally already threatening the target, supported token sizes and melee reach
- [x] Auto-detect the +2 melee attack modifier in the existing manually overridable dialog toggle; avoid guessing for delayed AoOs when historical information is insufficient
- [x] Replace the solid threat-square overlay and add flanking with per-square icon badges (extensible to future roles), with a GM-configurable corner/center position; show flanking badges only for selected tokens in combat
- [x] Verify the bonus and badges agree for flanking and non-flanking positions, including supported token sizes, reach and delayed AoOs

---

### Story I — Secrets as a Character capability
**Status**: ✅ Complete. Implemented, automatically verified, and user-tested/approved.
**User**: GM
**Delivers**: "A GM can create and manage Secret Active Effects on a Character sheet the same way they already can on items — masking any field's value from non-GM users."
**Routing**: Lead dev (small, focused)
**Depends on**: none structurally.

#### Baseline evidence
- The masking **engine** is already actor-generic: `getDocumentMasks()` (`src/documents/document/sheet/maskMap.mts`) has a working `document.documentName === 'Actor'` branch that builds the mask map live from any actor's own active `secret`-type AEs; `Secret.mts`'s own docstring already says "masks item/actor field values." `DocumentSheetStore` and `TokenHudSrd35e` already call `getDocumentMasks()` generically regardless of document type.
- What's missing is purely the **authoring surface**: `PhysicalItemEffects.vue` passes `:additional-creatable-types="[secretEffectType]"` to `ItemEffects`, enabling "Add Secret Effect" in that tab's create-effect menu. `ActorEffectsTab.vue` (the Creature/Character equivalent) never does, so a GM currently has no UI path to create a Secret AE on a Character at all, even though the backend would handle it correctly once one exists.
- This was raised as a "why arbitrarily restrict this to other future actor types?" design question during design discussion for this phase's originally-bundled secret-resolution work (since rescoped out — see Story J below) — the decision was to make Secret-authoring a first-class Character capability now rather than deferring it to whenever NPC actors land.

#### Completion checklist
- [x] Add `:additional-creatable-types="[secretEffectType]"` to `ActorEffectsTab.vue` (mirroring `PhysicalItemEffects.vue`'s existing pattern for items)
- [x] Verify `SecretSheet.mts`'s field-target picker works sensibly for arbitrary Creature schema fields, not just the Item fields it may currently assume — extend if it's hardcoded to Item-only paths
- [x] End-to-end test: a GM creates a Secret AE on a Character masking a non-HP field (to prove the generic path works for more than the one field — HP via `DELTA_MIRROR` — that already happens to work), confirms play-mode shows the mask, true-mode shows the real value, and a non-GM cannot create or edit the Secret AE
- [x] Confirm no regression to the existing Item-side Secret AE flow (unidentified items, etc.)

**Verify**: A GM opens a Character sheet's Effects tab, creates a Secret AE targeting an arbitrary actor field, and sets a mask value. A player viewing that Character in play mode sees the masked value; the GM in true mode sees the real value. A non-GM cannot create, edit, or see controls for the Secret AE.

---

### Story J — Typed damage components

**Status**: ✅ Complete. Implemented and automatically verified; attack-editor resolved-formula preview deferred (no existing convention found to extend — see "Display surfaces" below).
**User**: Player / GM (anyone building or reading a weapon's damage)
**Delivers**: "A weapon or AE can express multiple typed damage components (e.g. a flaming longsword's slashing base plus a separate fire component), displayed consistently on the weapon sheet, the attack action editor, and the damage roll — no DR/resistance mechanic attached yet."
**Routing**: Lead dev
**Depends on**: Stories D/E's existing attack/damage-roll pipeline (merged). No longer depends on Story I — the secret-aware resolution and resistance-disclosure work this story originally bundled has moved out (see "Rescope" below).

#### Rescope — DR, resistance and secret disclosure moved to alpha

The original Story J bundled four things: typed damage, a DR grants schema, apparent-vs-actual HP masking, and a GM reveal UX. Only **typed damage** ships here. The other three only make sense once something actually grants DR/resistance — that now happens in alpha, where the Black Dragon's build introduces damage reduction and energy resistance, carried by a lightweight NPC actor type introduced alongside it (intentionally near-identical to Character — a second document subtype through the same composition chain, not new actor architecture). The already-agreed design decisions below are preserved, not discarded, and have moved to `docs/migration-plan/alpha/phase-01-races-progression.md`'s "Damage Reduction & Energy Resistance" section as the starting design for whichever alpha story ends up implementing them (alpha's full phase plan is being reworked soon regardless, so exact placement there isn't pinned down):

- Display/reveal UX adopted from legacy D35E (`bindShowReveal()` + per-client `renderHTML()` override): one GM-only eye-icon toggle on the Resolution card flips a shared `revealed` message flag; no whisper channel, no GM-only companion message — full data lives in the public message's flags from the start, only the rendered template is gated.
- Physical DR only first; Energy Resistance is a separate, type-equality-matched mechanic (not a DR variant, never bypass-tag intersected).
- `Creature.system.defense.damageReduction`: an `ArrayField` of discrete `{ amount: number, types: SetField<string> }` grants (not a flat number + flat tag set), resolved at attack-resolution time against the attacking weapon's bypass tags, `max(amount)` among non-bypassed grants wins, never stacks. A DR-granting AE authors one grant via a `changes[]` entry whose `value` is the structured object, kept out of numeric bonus-type stacking the same way existing string-tag pushes onto `system.damageReductionTypes` already are.
- Apparent-vs-real HP: two independently-computed deltas (`realDelta` post-DR, `apparentDelta` pre-DR/rolled) applied independently to the real and masked HP tracks — a new sibling strategy to `MASKED_EDIT_STRATEGY.DELTA_MIRROR`.

#### Design — `$typed(damageType, formula)` formula function

Reuses the existing `$`-prefixed formula-function grammar (`FormulaResolver.functionGrammar.mts`) — same tier as `$scaleDamage`/`$critMultiply`/`$critExempt`. A new two-argument function:

```
$typed(fire, 1d6)
$typed(slashing, 2d6) + $typed(fire, 1d6)
```

- **First argument**: a bare damage-type identifier (lowercase alias, e.g. `fire`, `slashing`, `sonic`) resolved against the existing `DAMAGE_TYPES` constants (`@constants/attacks/damageTypes.mjs`) — no second taxonomy, no new registry. The lowercase-alias lookup is generated from those existing constants, mirroring `CANONICAL_NAMES`'s pattern for function names, not hand-duplicated.
- **Second argument**: a dice/formula sub-expression, resolved normally through the existing sub-formula resolver.
- Resolution mirrors `$critMultiply`/`$critExempt`: resolve the inner formula, then merge the damage type into each top-level dice group's shared marker bag (`@constants/diceMarkerBag.mjs`'s `withMarkerFieldAppend()`, via `combineDiceGroupMarker()`) — a group can carry more than one type at once (nested `$typed(fire, $typed(cold, 1d6))` deals both), composable with a nested crit-override marker on the same group regardless of nesting order.
- **As implemented** (not the original plan): `flavorDamageDiceBySource()` (`src/dice/d20Formula.mts`) — the function that builds the *actual* roll formula — deliberately keeps its own `[flavor]` tag dedicated to source attribution only; it does **not** carry damage type into the final roll string. Damage type lives only in `groupDamageDiceBySource()`'s display-only breakdown (`damageTypeLabel`), read back off the same shared marker bag via `attributeDamageDiceGroups()`. This was a deliberate scoping decision, not an oversight — see `flavorDamageDiceBySource()`'s own doc comment for the reasoning. Any future work (e.g. alpha's DR/resistance) that needs damage type at actual-resolution time must read it from the breakdown data, not assume the rolled dice terms carry it.

#### Weapon attack authoring UX

- `WeaponAttackDataModel.damageTypes` (multi-choice field, `DamageTypes.vue`) stays the day-to-day authoring surface — selecting "Slashing" requires no formula editing at all. It's a `SetField`, not a single dropdown: some SRD weapons (e.g. Morningstar: Bludgeoning and Piercing) deal more than one type, and every selected type applies simultaneously (an "and", never an "or" with one type winning).
- Whatever part of the resolved `damageFormula` is **not** already inside an explicit `$typed(...)` call gets implicitly wrapped in `$typed(<each selected type>, ...)` before dice-flavoring. An author who wants a second component (e.g. a homebrew flaming shortsword with no AE) just writes `1d6 + $typed(fire, 1d6)` directly in `damageFormula` — the selected type(s) (`slashing`) implicitly cover the untyped `1d6` term, the explicit `$typed(fire, 1d6)` covers the rest. This mirrors the existing default-rule-plus-explicit-override pattern `$critMultiply`/`$critExempt` already use.
- AE-authored bonus damage (the Flaming enhancement's `+1d6` change) simply becomes `$typed(fire, 1d6)` as its `value` — no new column on the AE `changes[]` row needed. This directly resolves the gap flagged in the Lily Knight fixture's own AE description.

#### Display surfaces (start here, iterate)

- Weapons-table type column (`WeaponsSection.vue`) — ✅ per-component breakdown (e.g. "Slashing + Fire"), via `groupDamageDiceBySource()` against the action's own resolved formula.
- Damage roll chat card breakdown — ✅ existing source-grouped breakdown rows gain a `damageTypeLabel` alongside source (`modifier-breakdown.hbs`/`RollModifierTooltip.vue`).
- Attack action editor (`WeaponAttackActionEditor.vue` / `DamageTypes.vue`) — multi-select stays; a resolved-formula preview was planned here but **no such preview convention actually exists anywhere in the formula-editing components** (`FormulaFormGroup.vue`/`FormulaMultilineModal.vue` checked directly) — the original plan text's "$scaleDamage preview convention" doesn't exist to extend. Deferred; would need its own design discussion rather than inventing new UI under this item.

#### Completion checklist

- [x] `$typed(damageType, formula)` function added to `FormulaResolver.functionGrammar.mts` (parsing, arg validation, resolution, lowercase-alias lookup off `DAMAGE_TYPES`)
- [x] Implicit top-level wrap of each selected `damageTypes` entry around any untyped remainder of `damageFormula`/AE bonus-damage changes — `attributeDamageDiceGroups()`'s `defaultDamageTypes` param, threaded from `WeaponAttackDataModel._buildDamageData()`'s `this.damageTypes`; applies only to weapon-owned (not AE-owned) groups with no explicit `$typed()` marker
- [x] `flavorDamageDiceBySource()`/`groupDamageDiceBySource()` extended to carry damage type(s) alongside source label through to the breakdown list — via a shared composable marker bag (`@constants/diceMarkerBag.mjs`), not folded into the real roll's own source-only flavor (deliberate; see `flavorDamageDiceBySource()`'s doc comment)
- [x] Weapons-table and damage roll chat card updated to display per-type breakdown; attack action editor preview deferred (see above — no existing convention to extend)
- [x] Lily Knight POC fixture's Flaming AE updated to use `$typed(fire, 1d6)`; its description's "lumped into Slashing" caveat removed
- [x] Localization entries for any new error strings (`srd35e.Formula.Errors.function.*`) — `unknownDamageType`
- [x] Unit tests for `$typed()` parsing/resolution/validation; plus marker-bag codec tests, crit/typed composability tests (a single dice group carrying both fields, including an AE-owned group where `$critMultiply` inverts the default exemption), and `defaultDamageTypes` fallback tests (weapon-owned vs. AE-owned, explicit-wins-over-implicit)
- [x] `damageType` (single-choice dropdown) replaced with `damageTypes` (multi-choice `SetField`) — every selected type applies simultaneously (an "and"), matching how SRD weapons like the Dagger ("Piercing or Slashing") and Morningstar ("Bludgeoning and Piercing") actually work; see `WeaponAttackDataModel.mts`'s schema comment for the reasoning

**Verify**: The Lily Knight's Greatsword +1 Flaming reads a per-component breakdown (e.g. "2d6+1 slashing + 1d6 fire") in the weapons table and the damage roll chat card, with no mechanical DR/resistance applied to either component. A homebrew weapon authored with `1d6 + $typed(cold, 1d4)` in its `damageFormula` and no dropdown override still resolves and displays correctly.

---

### Parallelization

#### Remaining work and execution order

Story E is merged. Stories F, H, I, J, Q, V, and R are complete. The former F → G delivery plan predates the split: O and Q are prerequisites for G. Story P is deferred to alpha.3. The detailed sequence among remaining work has not been agreed. Story letters identify work, not delivery order. The uniform undo/Ctrl+Z architecture remains in the post-release wishlist.

- **H first** establishes advisory/banner semantics consumed by F's ranged diagnostics. *(Complete.)*
- **I second**: exposed Secret AE authoring on Character/Creature sheets (previously engine-ready but UI-gated to items only). *(Complete — no longer a Story J prerequisite now that J no longer touches secret resolution.)*
- **J** implements `$typed(damageType, formula)` and typed-damage display — see Story J's rescope above for why DR/resistance/disclosure moved to alpha instead. *(Complete.)*
- **F** implementation is covered by focused tests and approved user-led live Foundry testing. *(Complete.)*
- **U** owns ammo recovery: per-ammo recovery chance, automatic/manual recovery modes, Combat Tracker controls, and out-of-combat behavior. It depends on F's consumption and hit/miss results.
- **T** owns thrown weapon attacks and the generic Throw action, implemented separately from Story F's projectile and generic/shared ranged work.
- **V** owns quick-access container drawing and optional item-count limits. *(Complete; see Story V verification above.)*
- **O / G / Q / R** cover the bonus-round, AoO, threat geometry/visualization and flanking stories respectively. Trip (P) is deferred to alpha.3.

#### Structural dependencies and historical parallelization

```
Spike 1 (concealment spike — independent, informs Story E's scope only)
Spike 2 (tracker-API spike — independent, informs Story A's approach only)
Spike 3 (AE-duration spike — independent, informs Story E's helper only)

Story B (action economy + movement)  ──┬──► Story A (tracker/initiative/flat-footed)
Story C (ActionDataModel + TWF)      ──┤
                                       ├──► Story D (attack trigger, execution, attack card) ──► Story E (Roll Defense + resolution)
                                       │            │
                                       │            └──► Story F (ranged + ammo)
                                       └──────────────────────────────────────────────────────────────────► Story G (AoO)

Story H (PreparationWarning alerts/warnings split — structurally independent; complete)
Story I (Secrets as a Character capability — structurally independent; complete)
Story J (typed damage via `$typed()` — follows D/E's existing damage-roll pipeline; no longer dependent on Story I)
Story T (thrown weapon attacks — separate from F; uses F's shared ranged infrastructure)
Story U (ammo recovery — depends on Story F's consumed-ammo references and hit/miss results)
Story V (quick-access container drawing and item-count limits — follows F's container foundations; complete)
Story O (bonus-round foundation) ──┐
Story Q (threat geometry) ─────────┴──► Story G (AoO detection/reactions)
Story P (weapon trip and movement-ending AoO outcomes) — deferred to alpha.3
Story R (flanking) — complete
```

Spikes 1, 2, and 3 (already resolved above) were fully independent research tasks that informed downstream scope. Historically, B and C could start simultaneously; A consumed B's action-economy shape; D joined the attack trigger, execution engine and attack card; E followed D with defense/resolution. G additionally needs B's movement foundation, O's bonus sequencing and Q's threat geometry; F supplies the ranged-provocation signal when its projectile execution work is complete. U consumes F's resolved ammunition outcomes. H and I were both structurally independent and are now complete.

Story J depends only on D/E's existing damage-roll pipeline — its original dependency on Story I's Secret-authoring UI no longer applies, since DR/resistance/disclosure moved to alpha (see Story J's rescope above). (The uniform undo/Ctrl+Z architecture once drafted for this phase under a story letter since reassigned to Story I above was pushed to the post-release wishlist rather than scheduled in this phase; Resolution, Move Action, and Story U's ammo recovery card each ship their own independent button-based Undo.)
