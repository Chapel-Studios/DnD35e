import type { ACTORS_SRD35E } from '@actors/actorTypes.mjs';
import { detectWieldedHand, getWieldModeMismatchReason } from '@actors/baseActor/logic/wieldMode.mjs';
import { Creature } from '@actors/creature/index.mjs';
import { buildRollDefenseDialogData } from '@actors/creature/logic/buildRollDefenseDialogData.mjs';
import { applyChargedAE, applyDefensiveFightingAE } from '@actors/creature/logic/combatConditionAEs.mjs';
import type { RollMode } from '@common/constants.mjs';
import type { DamageType } from '@constants/attacks/damageTypes.mjs';
import { DAMAGE_TYPE_SLASHING } from '@constants/attacks/damageTypes.mjs';
import type { WieldedHand } from '@constants/equipmentSlots.mjs';
import {
  BOTH_HANDS_EQUIP_SLOT,
  MAIN_HAND_EQUIP_SLOT,
  OFF_HAND_EQUIP_SLOT,
  WIELD_HANDS,
} from '@constants/equipmentSlots.mjs';
import { DAMAGE_TYPES, SIZE_MODIFIERS, STR } from '@constants/index.mjs';
import { getDetectedAoOAttack, hasAoOAttack, isCurrentAoOTargetInReach } from '@documents/combat/aoo/attack.mjs';
import { requestResolutionClaim, resolutionSnapshot } from '@documents/combat/attackResolutionLock.mjs';
import { findBonusAttackReceipt, getBonusAttackReceipt } from '@documents/combat/bonusAttackReceipt.mjs';
import { requestAttackReplay, requestBonusAttackSettlement } from '@documents/combat/bonusRoundAttack.mjs';
import { getActiveBonusBudgetId, getActiveBonusRound } from '@documents/combat/bonusRoundStore.mjs';
import { getBonusRoundBudget } from '@documents/combat/combatant/bonusRoundBudget.mjs';
import {
  canUseAoO,
  canUseHandAttack,
  getActionEconomy,
  getHandBab,
  isCombatEconomyActive,
  markMovedAfterAttack,
  setTwoWeaponFightingChoice,
  spendAttackAction,
  spendHandBab,
} from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { getCombatTurnSnapshot, isSameCombatTurn } from '@documents/combat/combatTurnSnapshot.mjs';
import type { TokenDocumentSrd35e } from '@documents/scene/tokenDocument/TokenDocumentSrd35e.mjs';
import { isHigherElevation } from '@documents/token/logic/highGround.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import { FormulaField } from '@helpers/formulae/FormulaField.mjs';
import type { DocumentContext } from '@helpers/formulae/index.mjs';
import { FormulaData } from '@helpers/formulae/index.mjs';
import type { FamiliarSchema, FormulaContextDeclaration } from '@helpers/formulae/types.mjs';
import { buildDocumentDataMap } from '@helpers/formulae/utils.mjs';
import type { Override } from '@helpers/stacking.mjs';
import { formatBonusTypeLabel, parseNumericChangeValue, STACK_RESULT_IGNORED } from '@helpers/stacking.mjs';
import { ActionDataModel } from '@items/baseItem/actions/ActionDataModel.mjs';
import { WEAPON_ACTION_TYPE } from '@items/baseItem/actions/constants.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { participantActor, participantToken } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { getSystemSetting } from '@settings/shared/systemSettings.mjs';
import type { AmmoSelection } from '@source/dice/chatCards/attackRollCard/attackRollCard.mjs';
import { syncMovementCardSpend } from '@source/dice/chatCards/moveActionCard/moveActionCard.mjs';
import { evaluateDefense } from '@source/dice/chatCards/resolutionCard/evaluateDefense.mjs';
import type { AttackCardFlags, AttackCardTargetRow, ResolutionCardData, RollModifier } from '@source/dice/index.mjs';
import {
  appendAttackCardWarnings,
  buildActionChainId,
  buildAttackCard,
  buildOverridesModifierList,
  buildResolutionCard,
  collectDamageTypes,
  D20Roll,
  DamageRoll,
  extractFlatModifier,
  flavorDamageDiceBySource,
  groupDamageDiceBySource,
  groupFlatDamageBySource,
  markTargetRowResolved,
} from '@source/dice/index.mjs';
import { buildModifiersD20Formula, buildModifiersDamageFormula, getModifiersFormula } from '@source/dice/rollModifiers.mjs';
import type { WeaponDamageRollModifier } from '@source/dice/types.mjs';
import { RollDefenseDialogConfig } from '@source/rollDialogs/RollDefenseDialog/RollDefenseDialogConfig.mjs';
import { buildAttackerSelfAlias } from '@source/rollDialogs/WeaponAttackRollDialog/formulaContexts.mjs';
import type {
  AttackRollDialogResult,
  WeaponAttackModifierToggle,
  WeaponAttackRollDialogData,
  WeaponDamageRollBreakdownData,
  WeaponRollBreakdownData,
} from '@source/rollDialogs/WeaponAttackRollDialog/types.mjs';

import type { Weapon } from '../../Weapon.mjs';
import { WEAPON_PROPERTIES, WEAPON_PROPERTY } from './constants.mjs';
import type { IWeaponAction, UseWeaponAttackContext, WeaponAttackActionResult } from './types.mjs';
import type { WeaponAttackData, WeaponAttackSourceData } from './WeaponAttackSourceData.mjs';

const { BooleanField, NumberField, StringField, SetField } = foundry.data.fields;

export interface FormulaContext {
  actor: ACTORS_SRD35E;
  item: Weapon;
  thisAttack: WeaponAttackDataModel;
  target: ACTORS_SRD35E | null;
  self: ACTORS_SRD35E;
  weapon: Weapon;
  [key: string]: DocumentContext;
}

abstract class WeaponAttackDataModel extends ActionDataModel<WeaponAttackActionResult> {
  declare readonly _source: WeaponAttackSourceData;
  isTargetRequired = true;
  
  // General
  static override defineSchema(): Record<string, any> {
    const schema = super.defineSchema();
    schema.requiresEquipped = new BooleanField({ required: true, initial: true });
    const contexts: FormulaContextDeclaration[] = [
      { contextName: 'Actor', resolvePath: 'item.actor', documentType: 'Actor', fallbackSubtypes: ['character'], aliases: ['self'] },
      { contextName: 'Item', resolvePath: 'item', documentType: 'Item', fallbackSubtypes: ['weapon'], aliases: ['item', 'weapon'] },
    ];
    schema.attackFormula = new FormulaField({ expectedType: 'rollFormula', contexts, initialFormula: '0' });
    schema.damageFormula = new FormulaField({ expectedType: 'rollFormula', contexts, initialFormula: '$scaleDamage(1d4)' });
    // Multi-choice — some SRD weapons (e.g. Dagger: "Piercing or Slashing", Morningstar:
    // "Bludgeoning and Piercing") deal more than one type. The system treats every selected
    // type as simultaneously active (an "and") regardless of the SRD's own "or"/"and"
    // wording — there's no concept of an attacker choosing one type over another. The full
    // set feeds the dice-attribution/crit pipeline as `defaultDamageTypes`, covering whatever
    // part of `damageFormula` the author didn't explicitly wrap in its own `$typed()` (see
    // `attributeDamageDiceGroups()` in d20Formula.mts).
    schema.damageTypes = new SetField(new StringField({ choices: [...DAMAGE_TYPES] }), { initial: [DAMAGE_TYPE_SLASHING] });
    schema.critRange = new NumberField({ required: true, initial: 20, integer: true, min: 2, max: 20 });
    schema.critMultiplier = new NumberField({ required: true, initial: 2, integer: true });
    schema.properties = new SetField(new StringField({ choices: [...WEAPON_PROPERTIES] }));
    return schema;
  }

  override get item(): Weapon | undefined {
    return super.item as Weapon | undefined;
  }

  protected override get actionIndexData(): IWeaponAction | null {
    const item = this.item;
    const actor = item?.actor;
    if (!item || !actor || !item.system.isCarried || (!item.system.isEquipped && this.requiresEquipped)) return null;
    const entry = super.actionIndexData;
    return entry
      ? { ...entry, wieldedHand: detectWieldedHand(actor, item) }
      : null;
  }

  /**
   * Rule-violation notices for the attack card (poc.10 §10.7 follow-up) — surfaced even though
   * the dialog already let the override through, so the GM notices a RAW-illegal Wield Mode or
   * an exhausted BAB pool even if the acting player missed/ignored the dialog's live preview.
   */
  private _buildWieldModeWarnings(context: UseWeaponAttackContext, item: Weapon): string[] {
    const warnings: string[] = [];
    if (isCombatEconomyActive(this.getCombatant(context)) && !context.isFree && !context.isAoO && context.availableBab <= 0) {
      warnings.push(game.i18n.localize('srd35e.COMBAT.WieldMode.InsufficientBab'));
    }
    const mismatch = getWieldModeMismatchReason(participantActor(context.actor), item, context.wieldedHand);
    if (mismatch) warnings.push(game.i18n.localize(mismatch));
    return warnings;
  }

  protected override _isActionAvailable(context: UseWeaponAttackContext): boolean {
    const combatant = this.getCombatant(context);

    if (context.isAoO) {
      const round = game.combat && getActiveBonusRound(game.combat);
      return this.canBeUsedAsAoO
        && this.type === WEAPON_ACTION_TYPE.MELEE
        && !!combatant
        && typeof context.bonusRoundId === 'string'
        && getBonusRoundBudget(combatant, context.bonusRoundId).aooAvailable
        && canUseAoO(combatant)
        && !!game.combat
        && !hasAoOAttack(game.combat, combatant.id, context.bonusRoundId, round?.aoo?.provocationId)
        && (!round?.aoo || !!getDetectedAoOAttack(game.combat, round, combatant.id, buildActionChainId(participantActor(context.actor), this)));
    }

    return context.bonusRoundId !== null && (context.isFree
      || (context.bonusRoundId === undefined && !isCombatEconomyActive(combatant))
      || (!!combatant && canUseHandAttack(combatant, context.wieldedHand, context.bonusRoundId)));
  }

  private _bonusTurnChanged(context: UseWeaponAttackContext): boolean {
    const combatant = this.getCombatant(context);
    const combat = game.combat;
    if (context.bonusRoundId !== undefined && context.bonusRoundId !== null) {
      return !combat || !combatant || !context.bonusCombatUuid || !context.bonusSequenceId
        || context.bonusRoundRevision === undefined || combat.uuid !== context.bonusCombatUuid
        || participantToken(context.actor)?.document.uuid !== combatant.token?.uuid
        || getActiveBonusBudgetId(combat, combatant.id) !== context.bonusRoundId
        || getActiveBonusRound(combat)?.id !== context.bonusSequenceId
        || getActiveBonusRound(combat)?.revision !== context.bonusRoundRevision;
    }
    return context.bonusRoundId === null
      || (!!combat && !!combatant && getActiveBonusBudgetId(combat, combatant.id) !== undefined);
  }

  protected override _canExecute(context: UseWeaponAttackContext): WeaponAttackActionResult {
    // Carry/equip eligibility is owned by the actor index. Item-sheet authoring
    // may still invoke this action directly without those discovery requirements.

    if (context.isAoO && game.combat) {
      const round = getActiveBonusRound(game.combat);
      const combatant = this.getCombatant(context);
      if (round?.aoo && combatant) {
        context.aoo = getDetectedAoOAttack(game.combat, round, combatant.id, buildActionChainId(participantActor(context.actor), this))?.snapshot;
      }
    }
    return super._canExecute(context);
  }

  protected abstract _getCombatModifiers(
    actor: ActionParticipant,
    targetToken: TokenSrd35e | undefined,
    weaponNonLethalDefault: boolean,
    nonLethalNoPenalty: boolean
  ): WeaponAttackModifierToggle[];

  protected abstract _getRollDialogResult(
    dialogData: WeaponAttackRollDialogData,
    formulaContext: FormulaContext,
    formulaContexts: FamiliarSchema
  ): Promise<AttackRollDialogResult | null>;

  protected _getAttackRollDialogData(_context: UseWeaponAttackContext): Partial<WeaponAttackRollDialogData> {
    return {};
  }

  protected _requiresAmmo(): boolean {
    return false;
  }

  protected async _resolveAttackRollDialog(
    context: UseWeaponAttackContext,
    formulaContext: FormulaContext,
    targetToken: TokenSrd35e | undefined,
    attackRoll: WeaponRollBreakdownData,
    damageRoll: WeaponDamageRollBreakdownData,
    resolvedName: string | null,
    weaponNonLethalDefault: boolean,
    nonLethalNoPenalty: boolean,
    warnings: readonly string[] = []
  ): Promise<AttackRollDialogResult | null> {
    const combatModifierToggles = this._getCombatModifiers(context.actor, targetToken, weaponNonLethalDefault, nonLethalNoPenalty);
    if (context.aoo) {
      const highGround = combatModifierToggles.find(toggle => toggle.id === 'highGround');
      if (highGround) highGround.checked = isHigherElevation(
        context.aoo.opportunity.reactorPosition.elevation, context.aoo.opportunity.position.elevation
      );
      // Delayed AoOs only record the target's and the reactor's own historical positions —
      // not any ally's — so flanking can't be reconstructed reliably. Reset to manual
      // regardless of what live detection computed against current (possibly stale) positions.
      const flanking = combatModifierToggles.find(toggle => toggle.id === 'flanking');
      if (flanking) {
        flanking.checked = false;
        flanking.wasAutoDetected = false;
      }
    }
    
    // const rollAttackToHit = game.i18n.localize('srd35e.ROLL.RollAttackToHit');
    const title = resolvedName
      ?? game.i18n.format('srd35e.ROLL.RollAttackTitle', { weapon: this.item?.name });

    const dialogData: WeaponAttackRollDialogData = {
      title,
      rollMode: game.settings.get('core', 'messageMode') as RollMode,
      actor: participantActor(context.actor),
      target: context.target?.map(participantActor) || null,
      targetToken: targetToken ?? null,
      wieldedHand: context.wieldedHand,
      handBab: context.handBab,
      attackRoll,
      damageRoll,
      combatModifierToggles,
      warnings,
      ...this._getAttackRollDialogData(context),
    };

    const formulaContexts = FormulaData.buildFamiliarSchema(formulaContext, [], buildAttackerSelfAlias());
    if (formulaContexts.target) {
      formulaContexts.target = { ...formulaContexts.target, display: game.i18n.localize('srd35e.ROLL.Defender') };
    }
    return this._getRollDialogResult(dialogData, formulaContext, formulaContexts);
  }

  private _formulaPath(field: 'attackFormula' | 'damageFormula'): string {
    const index = this.item?.system.actions.findIndex(action => action._id === this._id) ?? -1;
    return `system.actions.${index}.${field}.formula`;
  }

  private _resolveFormula(field: 'attackFormula' | 'damageFormula', context: FormulaContext): string {
    const resolved = FormulaData.resolveSource<string>(this[field], context);
    if (resolved === null) throw new Error(`Unable to resolve ${field} for action ${this._id}`);
    return resolved || '0';
  }

  /**
   * Resolves each AE change history entry at `path` against `dataMap` — shared by
   * `_buildFormulaBreakdown()` (a live roll's `FormulaContext`, with `target` resolved) and
   * `resolvedDamageDiceOverrides` (an eager, target-less `dataMap` for passive sheet display).
   */
  private _resolveOverrides(path: string, dataMap: Record<string, DocumentContext>): (Override & { value: string })[] {
    const item = this.item;
    return (item?.effectOverrides[path] ?? []).map((override) => {
      const value = FormulaData.resolveSource<string>(
        FormulaData.toSource(String(override.value), { expectedType: 'rollFormula' }), dataMap
      );
      if (value === null) throw new Error(`Unable to resolve formula history for action ${this._id}`);
      return { ...override, value };
    });
  }

  /** Narrows a resolved override list down to the shape `groupDamageDiceBySource()`/`flavorDamageDiceBySource()` expect, dropping any override whose stacking result was ignored. */
  private _toDiceOverrides(overrides: (Override & { value: string })[]): { effectName: string; value: string }[] {
    return overrides.filter(override => override.stackResult !== STACK_RESULT_IGNORED)
      .map(override => ({ effectName: override.effectName, value: String(override.value) }));
  }

  /**
   * Resolved AE dice-override attribution for the weapon's own damage formula, independent of
   * any active roll/execution context (no `target` needed) — the same positional attribution
   * `_buildDamageData()` feeds into the actual roll's breakdown and crit exemption, exposed
   * here so a passive sheet-level display (e.g. `ActionsSection.vue`'s compact damage-type
   * column) can match the real roll instead of treating every AE-contributed die as
   * weapon-owned.
   */
  get resolvedDamageDiceOverrides(): { effectName: string; value: string }[] {
    if (!this.item) return [];
    try {
      const field = (this.constructor as typeof ActionDataModel).schema.fields.damageFormula as FormulaField;
      const dataMap = this._buildFormulaContext(field.formulaContexts);
      return this._toDiceOverrides(this._resolveOverrides(this._formulaPath('damageFormula'), dataMap));
    } catch {
      // An override formula that can't resolve outside a live roll context (e.g. one
      // referencing #target) just contributes no attribution here — the real roll (which
      // always has a target) still resolves and attributes it correctly.
      return [];
    }
  }

  /**
   * Canonical (non-localized) damage types this action's resolved damage formula actually
   * produces — dice AND flat components alike, deduped at the type level (see
   * `collectDamageTypes()`'s doc). Unlike the raw `damageTypes` schema field (the configured
   * dropdown/multi-select defaults), this reflects what the resolved formula + AE overrides
   * actually contain, including any explicit `$typed()` override or AE-contributed bonus.
   *
   * Resolved WITHOUT a live attack `target` (same target-less context as
   * `resolvedDamageDiceOverrides`) — correct for passive sheet display (the weapon sheet's
   * compact Type column), but NOT for a damage-event metadata snapshot during an actual
   * attack: a `#target`-dependent formula (a conditional type switch, or
   * `$typed(#target.someProperty, 1d6)`) can resolve to a different type with vs. without a
   * real target. See `_resolveLiveDamageTypes()` for that case.
   */
  get resolvedDamageTypes(): DamageType[] {
    return collectDamageTypes(this.damageFormula.resolvedValue || '', this.resolvedDamageDiceOverrides, [...this.damageTypes]);
  }

  /**
   * Live-context counterpart to `resolvedDamageTypes` — resolves the damage formula + AE
   * overrides against THIS specific attack's `formulaContext` (with its actual `target`),
   * the same inputs `_buildDamageData()` uses for the real roll. The damage-event metadata
   * snapshot (`AttackCardFlags.damageType`, read by `onApplyDamage()`/`dealDamage`) needs
   * what THIS attack actually resolved, not what the formula would resolve to with no target
   * at all (PR #102, third review wave).
   */
  private _resolveLiveDamageTypes(formulaContext: FormulaContext): DamageType[] {
    const resolved = this._resolveFormula('damageFormula', formulaContext);
    const diceOverrides = this._toDiceOverrides(this._resolveOverrides(this._formulaPath('damageFormula'), formulaContext));
    return collectDamageTypes(resolved, diceOverrides, [...this.damageTypes]);
  }

  /**
   * Localized display label for this action's damage type(s) — e.g. "Slashing + Fire" for a
   * flaming weapon, or "Piercing + Slashing" for a multi-choice weapon like a Dagger (one dual-
   * typed component, since the dice-attribution pipeline now treats the full `damageTypes` set
   * as this weapon's own untyped dice's default — see `attributeDamageDiceGroups()`). Just the
   * localized, "+"-joined form of `resolvedDamageTypes`.
   *
   * Empty string — never a guessed-at type — when nothing could be determined at all (e.g.
   * no types are selected and the resolved formula is empty/zero); "none" is a perfectly
   * valid state here, not an error to paper over with a default.
   *
   * Used by the weapon sheet's compact Type column; reusable anywhere else a damage-type
   * label is needed (chat cards, tooltips, etc).
   */
  get damageTypeLabel(): string {
    return this.resolvedDamageTypes.map(type => game.i18n.localize(type)).join(' + ');
  }

  private _buildFormulaBreakdown(
    field: 'attackFormula' | 'damageFormula',
    context: FormulaContext,
    label: string,
    resolved: string,
    defaultDamageTypes: DamageType[] = []
  ) {
    const path = this._formulaPath(field);
    const overrides = this._resolveOverrides(path, context);
    const diceOverrides = this._toDiceOverrides(overrides);
    // Maps each override (by its position in `overrides`) to its exact index within
    // `diceOverrides` (`-1` when stacking ignored it, matching `_toDiceOverrides()`'s own
    // filter) — needed because two distinct overrides on the same effect can legitimately
    // share one display `effectName` (e.g. a Flaming AE's separate "+1" enhancement change
    // and "+$typed(fire, 1d6)" bonus-dice change both display as "+1 Flaming"). Matching flat
    // rows by that shared label text would double-display one override's row under the
    // other's lookup; `owner` positions never collide (PR #102, third review wave).
    let nextDiceOverrideIndex = 0;
    const diceOverrideIndexByOverride = overrides.map(override => (
      override.stackResult === STACK_RESULT_IGNORED ? -1 : nextDiceOverrideIndex++
    ));
    // One row per distinct (owner, type-set) pair — keeps e.g. `$typed(fire, 3) +
    // $typed(cold, 4)` as two separate rows instead of summing into one row whose combined
    // "Fire + Cold" label would wrongly imply all 7 points carry both types. Read from the
    // fully-merged `resolved` formula (not a separately-resolved weapon-only `source` string)
    // so the same positional attribution `groupDamageDiceBySource()` already uses for dice
    // rows also splits weapon-owned vs. AE-owned flat components.
    const flatRows = groupFlatDamageBySource(resolved, label, diceOverrides, defaultDamageTypes);
    return {
      diceOverrides,
      breakdown: [
        ...groupDamageDiceBySource(resolved, label, diceOverrides, defaultDamageTypes).map(entry => ({ ...entry, value: 0 })),
        ...flatRows.filter(row => row.owner === -1),
        ...buildOverridesModifierList({ effectOverrides: { [path]: overrides } }, path),
        ...overrides.flatMap((override, index) => {
          if (override.stackResult === STACK_RESULT_IGNORED || !Number.isNaN(parseNumericChangeValue(override.value))) return [];
          const bonusTypeLabel = formatBonusTypeLabel(override.bonusType);
          const ownerIndex = diceOverrideIndexByOverride[index];
          return flatRows
            .filter(row => row.owner === ownerIndex)
            .map(row => ({ label: row.label, value: row.value, bonusTypeLabel, damageTypeLabel: row.damageTypeLabel }));
        }),
        ...overrides.filter(override => override.stackResult === STACK_RESULT_IGNORED && Number.isNaN(parseNumericChangeValue(override.value)))
          .map(override => ({
            label: override.effectName, value: 0, formula: String(override.value), isIgnored: true,
            ignoredReason: override.stackReason ?? game.i18n.localize('srd35e.EFFECT.StackResult.Ignored'),
          })),
      ],
    };
  }

  protected _buildAttackModifiersForHand(
    context: UseWeaponAttackContext,
    hand: WieldedHand,
    additional: RollModifier[] = []
  ): RollModifier[] {
    const actor = participantActor(context.actor);
    const ability = game.i18n.localize(`srd35e.ABILITY.${context.attackAbility}.abbr`);

    return [
      { id: 'bab', label: game.i18n.localize('srd35e.COMBAT.BaseAttackBonus'), value: context.handBab[hand] },
      { id: 'ability', label: game.i18n.format('srd35e.COMBAT.AbilityModifier', { ability }), value: actor.system.abilities[context.attackAbility].mod },
      ...(SIZE_MODIFIERS[actor.system.size] ? [{ id: 'size', label: game.i18n.localize('srd35e.COMBAT.SizeModifier'), value: SIZE_MODIFIERS[actor.system.size] }] : []),
      ...additional,
    ];
  }

  private _buildAttackData(context: UseWeaponAttackContext, formulaContext: FormulaContext, attackName: string): WeaponRollBreakdownData {
    const resolved = this._resolveFormula('attackFormula', formulaContext);
    const { flat, hasDice } = extractFlatModifier(resolved);
    const weaponBonus: RollModifier = {
      id: 'weaponAttack',
      label: attackName,
      value: flat,
      ...(hasDice ? { formula: resolved } : {}),
      breakdown: this._buildFormulaBreakdown('attackFormula', formulaContext, attackName, resolved).breakdown,
    };

    return {
      label: game.i18n.localize('srd35e.ROLL.RollAttackToHit'),
      situationalModifier: context.attackSituationalModifier,
      immutableModifiersByHand: {
        mainHand: this._buildAttackModifiersForHand(context, MAIN_HAND_EQUIP_SLOT, [weaponBonus]),
        offHand: this._buildAttackModifiersForHand(context, OFF_HAND_EQUIP_SLOT, [weaponBonus]),
        bothHands: this._buildAttackModifiersForHand(context, BOTH_HANDS_EQUIP_SLOT, [weaponBonus]),
      },
    };
  }

  protected _usesDamageAbility(): boolean {
    return true;
  }

  protected _getDamageAbilityWieldMultiplier(hand: WieldedHand): number {
    return hand === OFF_HAND_EQUIP_SLOT ? 0.5 : 1;
  }

  protected _getDamageAbilityCap(): number | null {
    return null;
  }

  private _buildDamageData(context: UseWeaponAttackContext, formulaContext: FormulaContext): WeaponDamageRollBreakdownData {
    const resolved = this._resolveFormula('damageFormula', formulaContext);
    const label = formulaContext.item.name;
    const damageTypes = [...this.damageTypes];
    const { diceOverrides, breakdown } = this._buildFormulaBreakdown('damageFormula', formulaContext, label, resolved, damageTypes);
    const { formula, exemptDiceIndices } = flavorDamageDiceBySource(resolved, label, diceOverrides, damageTypes);
    const flat = extractFlatModifier(resolved).flat;
    const weaponDamage: WeaponDamageRollModifier = {
      id: 'weaponDamage', label, value: flat, formula, exemptDiceIndices,
      breakdown,
    };
    const modifiersForHand = (hand: WieldedHand): WeaponDamageRollModifier[] => {
      if (!this._usesDamageAbility()) return [weaponDamage];
      const multiplier = this._getDamageAbilityWieldMultiplier(hand);
      const ability = game.i18n.localize(`srd35e.ABILITY.${context.damageAbility}.abbr`);
      const abilityLabel = game.i18n.format('srd35e.COMBAT.AbilityModifier', { ability });
      let abilityValue = !!context.damageAbility
        ? Math.floor(formulaContext.actor.system.abilities[context.damageAbility].mod * multiplier)
        : 0;
      const abilityCap = this._getDamageAbilityCap();
      if (abilityCap !== null) {
        abilityValue = Math.min(abilityValue, abilityCap);
      }

      return [
        weaponDamage,
        {
          id: 'damageAbility',
          label: multiplier === 1
            ? abilityLabel
            : `${abilityLabel} x${multiplier}`,
          value: abilityValue,
        },
      ];
    };

    return {
      label: game.i18n.localize('srd35e.ROLL.ATTACK_CARD.ExpectedDamage'),
      situationalModifier: context.damageSituationalModifier,
      immutableModifiersByHand: {
        mainHand: modifiersForHand(MAIN_HAND_EQUIP_SLOT),
        offHand: modifiersForHand(OFF_HAND_EQUIP_SLOT),
        bothHands: modifiersForHand(BOTH_HANDS_EQUIP_SLOT),
      },
    };
  }

  private _getSelectedAmmoSnapshot(dialog: AttackRollDialogResult): AmmoSelection {
    if (!('selectedAmmo' in dialog)) return null;
    const selectedAmmo = dialog.selectedAmmo;
    if (
      typeof selectedAmmo !== 'object'
      || selectedAmmo === null
      || !('itemUuid' in selectedAmmo)
      || typeof selectedAmmo.itemUuid !== 'string'
      || !('name' in selectedAmmo)
      || typeof selectedAmmo.name !== 'string'
    ) return null;
    return { itemUuid: selectedAmmo.itemUuid, name: selectedAmmo.name };
  }

  protected override async _executeCheck(context: UseWeaponAttackContext, warnings: readonly string[] = []): Promise<WeaponAttackActionResult> {
    const cancelled: WeaponAttackActionResult = { cancelled: true, reason: '', warnings: [] };
    
    const item = this.item;
    if (!item) return { ...cancelled, reason: 'noItem' };

    const actor = participantActor(context.actor);
    const targetParticipant = context.target?.[0];
    const formulaContext: FormulaContext = {
      actor,
      item,
      thisAttack: this,
      target: targetParticipant
        ? participantActor(targetParticipant)
        : null,
      self: actor,
      weapon: item,
    };

    const resolvedName = FormulaData.resolveSource<string>(this.name, formulaContext);
    const attackName = resolvedName ?? item.name;
    const nonLethalDefault = this.properties?.has(WEAPON_PROPERTY.NON_LETHAL) ?? false;
    const targetToken = targetParticipant
      ? participantToken(targetParticipant)
        ?? undefined
      : undefined;
    
    const dialog = await this._resolveAttackRollDialog(
      context,
      formulaContext,
      targetToken,
      this._buildAttackData(context, formulaContext, attackName),
      this._buildDamageData(context, formulaContext),
      resolvedName,
      nonLethalDefault,
      this.properties?.has(WEAPON_PROPERTY.NON_LETHAL_NO_PENALTY)
        ?? false,
      warnings
    );
    if (!dialog) return { ...cancelled, reason: 'dialogCancelled' };
    if (this._bonusTurnChanged(context)) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
      return { ...cancelled, reason: 'bonusTurnChanged' };
    }

    context.wieldedHand = dialog.wieldMode;
    context.availableBab = context.handBab[dialog.wieldMode];

    const chosen = (id: string) => dialog.combatModifiers
      .find(mod => mod.id === id)
      ?.checked;

    const isNonLethal = chosen('nonLethal')
      ?? nonLethalDefault;
    if (!context.bonusRoundId && chosen('charge')) await applyChargedAE(actor);
    if (!context.bonusRoundId && chosen('defensiveFighting')) await applyDefensiveFightingAE(actor);
    
    const combatant = this.getCombatant(context);
    if (combatant && !context.bonusRoundId && chosen('twoWeaponFighting') !== undefined) {
      await setTwoWeaponFightingChoice(combatant, chosen('twoWeaponFighting')!, context.bonusRoundId ?? undefined);
    }

    const { formula, displayFormula } = buildModifiersD20Formula(dialog.attackModifiers, attackName);
    
    const attackRoll = new D20Roll(
      formula,
      {},
      {
        situationalModifiers: dialog.attackModifiers,
        displayFormula,
      }
    );
    await attackRoll.evaluate();

    const critConfirmRoll = attackRoll.isCriticalThreat(this.critRange)
      ? await attackRoll.rollConfirmation()
      : null;

    const damage = buildModifiersDamageFormula(dialog.damageModifiers);
    const selectedAmmo = this._getSelectedAmmoSnapshot(dialog);

    const targetRows: AttackCardTargetRow[] = (context.target ?? []).map(participant => {
      const target = participantActor(participant);
      const token = participantToken(participant) ?? target.getActiveTokens()[0] as TokenSrd35e | undefined;
      return { actorUuid: target.uuid, tokenUuid: token?.document.uuid ?? null, targetImage: target.img ?? '', resolved: false, hit: null };
    });

    const flags: AttackCardFlags = {
      attackAttemptId: foundry.utils.randomID(),
      replayAvailable: false,
      actionChainId: buildActionChainId(actor, this),
      ...(this.type === WEAPON_ACTION_TYPE.PROJECTILE ? { provokesRanged: true } : {}),
      ...(context.aoo
        ? { aooProvocationId: context.aoo.provocationId }
        : {}
      ),
      attackerTokenUuid: participantToken(context.actor)?.document.uuid ?? null,
      attackerImage: actor.img ?? '',
      weaponName: attackName,
      ...(selectedAmmo ? { selectedAmmo } : {}),
      ...(this._requiresAmmo()
        ? { ammoSpend: {
          status: getSystemSetting(COMBAT_KEYS.DISABLE_AMMO_TRACKING) ? 'waived' : 'pending',
          itemUuid: selectedAmmo?.itemUuid ?? null,
        } }
        : {}),
      hand: dialog.wieldMode,
      nonLethal: isNonLethal,
      damageModifiers: dialog.damageModifiers,
      resolvedDamageFormula: damage.formula,
      damageExemptDiceIndices: damage.exemptDiceIndices,
      damageBonusTerm: '',
      damageModifierList: dialog.damageModifiers,
      expectedDamageModifierList: dialog.damageModifiers,
      expectedDamageFormula: getModifiersFormula(dialog.damageModifiers),
      critRange: this.critRange,
      critMultiplier: this.critMultiplier,
      critConfirmTotal: critConfirmRoll?.total ?? null,
      damageType: this._resolveLiveDamageTypes(formulaContext),
      targets: targetRows,
      ...(dialog.targetDistance !== undefined ? { targetDistance: dialog.targetDistance } : {}),
      actionEconomySpent: null,
      ...(context.bonusRoundId && context.bonusCombatUuid && context.bonusSequenceId
        && context.bonusRoundRevision !== undefined && combatant
        ? { bonusSettlement: {
          combatUuid: context.bonusCombatUuid, combatantId: combatant.id, sequenceId: context.bonusSequenceId,
          roundRevision: context.bonusRoundRevision, budgetId: context.bonusRoundId, isFree: context.isFree,
          isAoO: context.isAoO,
          twoWeaponFighting: context.isAoO ? null : chosen('twoWeaponFighting') ?? null,
          charge: !context.isAoO && !!chosen('charge'),
          defensiveFighting: !!chosen('defensiveFighting'), status: 'pending' as const,
        } }
        : {}),
      modifierList: dialog.attackModifiers,
      warnings: [...new Set([
        ...(dialog.warnings ?? warnings),
        ...this._buildWieldModeWarnings(context, item),
      ])],
    };
    const attackMessage = await buildAttackCard(
      actor,
      attackRoll,
      dialog.attackModifiers,
      flags,
      dialog.rollMode,
      critConfirmRoll
    );

    return {
      cancelled: false,
      reason: '',
      warnings: dialog.warnings?.filter(warning => !warnings.includes(warning)) ?? [],
      attackTotal: attackRoll.total,
      nonLethal: isNonLethal,
      finalHand: dialog.wieldMode,
      twoWeaponFighting: chosen('twoWeaponFighting')
        ?? false,
      attackMessage,
    };
  }

  protected async _postExecute(context: UseWeaponAttackContext, result: WeaponAttackActionResult): Promise<void> {
    if (result.attackMessage) await appendAttackCardWarnings(result.attackMessage, result.warnings);
    const combatant = this.getCombatant(context);
    if (result.cancelled) return;
    if (this._bonusTurnChanged(context)) {
      const warning = game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged');
      ui.notifications.warn(warning);
      result.cancelled = true;
      result.reason = 'bonusTurnChanged';
      if (result.attackMessage) await appendAttackCardWarnings(result.attackMessage, [warning]);
      return;
    }
    if (context.bonusRoundId) {
      try {
        if (!result.attackMessage) throw new Error('Cannot settle a bonus attack without its chat card.');
        await requestBonusAttackSettlement(result.attackMessage);
      } catch (error) {
        console.error('srd35e | Could not settle bonus attack', error);
        const warning = game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.AttackSettlementFailed');
        ui.notifications.error(warning);
        result.cancelled = true;
        result.reason = 'bonusAttackUnsettled';
        if (result.attackMessage) await appendAttackCardWarnings(result.attackMessage, [warning]);
      }
      return;
    }
    if (!combatant || (context.bonusRoundId === undefined && !isCombatEconomyActive(combatant)) || context.isFree) return;
    const bonusRoundId = context.bonusRoundId;
    if (bonusRoundId === null) return;
    const charged = getActionEconomy(combatant!, bonusRoundId).used.chargedThisTurn;
    const actionSpent = charged ? { standardActionSpent: false } : await spendAttackAction(combatant!, bonusRoundId);
    if (!actionSpent) {
      const warning = game.i18n.localize('srd35e.COMBAT.NoActionAvailable');
      ui.notifications.warn(warning);
      if (result.attackMessage) await appendAttackCardWarnings(result.attackMessage, [warning]);
      return;
    }
    await syncMovementCardSpend(combatant!, bonusRoundId);
    const spentHand = charged || !result.twoWeaponFighting
      ? BOTH_HANDS_EQUIP_SLOT
      : result.finalHand ?? context.wieldedHand;
    const babSpent = charged ? participantActor(context.actor).system.bab : 5;
    await spendHandBab(combatant!, spentHand, babSpent, bonusRoundId);
    if (result.attackMessage) {
      await result.attackMessage.update({
        'flags.srd35e.attackCard.actionEconomySpent': {
          ...actionSpent, hand: spentHand, babSpent,
          combatUuid: combatant.combat?.uuid,
          combatantId: combatant.id,
          turnSnapshot: getCombatTurnSnapshot(combatant.combat!),
          ...(bonusRoundId === undefined ? {} : { bonusRoundId }),
        },
      });
    }
    if (charged) await markMovedAfterAttack(combatant!, bonusRoundId);
  }

  override async _continue(_stepId: string, message: ChatMessage, targetId: string): Promise<WeaponAttackActionResult> {
    const cancelled: WeaponAttackActionResult = { cancelled: true, reason: '', warnings: [] };
    let flags = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
    if (!flags) return { ...cancelled, reason: 'noAttackCard' };
    if (flags.ammoSpend?.status === 'pending') {
      ui.notifications.error(game.i18n.localize('srd35e.COMBAT.AmmoSettlementPending'));
      return { ...cancelled, reason: 'ammoSettlementPending' };
    }
    const currentRow = flags.targets?.find(row => row.actorUuid === targetId);
    if (currentRow?.resolved && !flags.replayAvailable) {
      ui.notifications.warn(game.i18n.localize('srd35e.ROLL.ATTACK_CARD.UndoFirst'));
      return { ...cancelled, reason: 'resolutionNotUndone' };
    }
    const recordedBonus = message.id ? findBonusAttackReceipt(message.id) : undefined;
    if ((flags.bonusSettlement || recordedBonus) && !flags.replayAvailable) {
      const bonus = flags.bonusSettlement;
      const combat = bonus?.status === 'settled' ? foundry.utils.fromUuidSync<CombatSrd35e>(bonus.combatUuid) : null;
      const receipt = combat && message.id ? getBonusAttackReceipt(combat, message.id) : undefined;
      if (!bonus || bonus.status !== 'settled' || receipt?.status !== 'settled' || receipt.budgetId !== bonus.budgetId
        || receipt.combatantId !== bonus.combatantId || receipt.sequenceId !== bonus.sequenceId
        || receipt.attackerTokenUuid !== flags.attackerTokenUuid
        || receipt.aoo?.provocationId !== flags.aooProvocationId
        || (
          receipt.isAoO
          && (flags.targets.length !== 1
          || (flags.targets[0].tokenUuid !== receipt.targetTokenUuid
            && (flags.aooOverrideTargetTokenUuid !== flags.targets[0].tokenUuid
              || receipt.aooOverrideTargetTokenUuid !== flags.targets[0].tokenUuid))
          || (flags.aooOverrideTargetTokenUuid
            && flags.aooOverrideTargetTokenUuid !== receipt.aooOverrideTargetTokenUuid))
        )
      ) {
        ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.AttackSettlementFailed'));
        return { ...cancelled, reason: 'bonusAttackUnsettled' };
      }
    }
    const targetActor = foundry.utils.fromUuidSync(targetId) as ACTORS_SRD35E | null;
    const attackerActor = this.item?.actor as ACTORS_SRD35E | undefined;
    if (!targetActor || !attackerActor) return { ...cancelled, reason: 'missingActorOrTarget' };
    const playerSelfDefense = !!game.settings.get(SYSTEM_ID, COMBAT_KEYS.PLAYER_SELF_DEFENSE);
    if (!(game.user?.isGM || (playerSelfDefense && targetActor.isOwner))) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.NotYourTurnToDefend'));
      return { ...cancelled, reason: 'notPermitted' };
    }
    const targetRow = flags.targets.find(row => row.actorUuid === targetId);
    const attackerToken = flags.attackerTokenUuid
      ? (foundry.utils.fromUuidSync(flags.attackerTokenUuid) as TokenDocumentSrd35e | null)?.object as TokenSrd35e | undefined
      : undefined;
    const targetToken = targetRow?.tokenUuid
      ? (foundry.utils.fromUuidSync(targetRow.tokenUuid) as TokenDocumentSrd35e | null)?.object as TokenSrd35e | undefined
      : undefined;
    const aoOCombat = flags.bonusSettlement
      ? foundry.utils.fromUuidSync<CombatSrd35e>(flags.bonusSettlement.combatUuid)
      : null;
    if (flags.replayAvailable && flags.bonusSettlement) {
      const receipt = aoOCombat && message.id ? getBonusAttackReceipt(aoOCombat, message.id) : undefined;
      if (!aoOCombat || !receipt || (!receipt.isAoO && !isSameCombatTurn(aoOCombat, receipt.turnSnapshot))) {
        ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
        return { ...cancelled, reason: 'bonusTurnChanged' };
      }
    }
    if (flags.aooProvocationId && (!targetRow || !targetToken || targetToken.actor?.uuid !== targetActor.uuid
      || (flags.aooOverrideTargetTokenUuid
        && (!aoOCombat || !flags.bonusSettlement || !isCurrentAoOTargetInReach(
          aoOCombat,
          flags.bonusSettlement.combatantId,
          flags.actionChainId,
          flags.aooOverrideTargetTokenUuid
        ))))) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.AoOUnavailable'));
      return { ...cancelled, reason: 'aooTargetChanged' };
    }
    const claimId = foundry.utils.randomID();
    const snapshot = resolutionSnapshot(flags);
    flags = foundry.utils.deepClone(flags);
    await requestResolutionClaim(message, targetId, claimId, false, snapshot);
    let mayReleaseClaim = true;
    try {
      const attacker: ActionParticipant = attackerToken ?? attackerActor;
      const target: ActionParticipant = targetToken ?? targetActor;
      const damageModifiers = flags.damageModifiers;
      const dialogData = buildRollDefenseDialogData(target, attacker, {
        label: game.i18n.localize('srd35e.ROLL.ATTACK_CARD.ExpectedDamage'),
        formula: damageModifiers ? getModifiersFormula(damageModifiers) : flags.expectedDamageFormula,
        modifierList: damageModifiers ?? flags.expectedDamageModifierList,
      });
      dialogData.warnings = flags.warnings;
      const formulaContext = buildDocumentDataMap(dialogData.actor, { attacker: dialogData.attacker });
      const schema = FormulaData.buildFamiliarSchema(formulaContext, [], {
        term: 'defender', label: game.i18n.localize('srd35e.Formula.Context.Defender'),
      });
      const dialog = await RollDefenseDialogConfig.roll(dialogData, formulaContext, schema);
      if (!dialog) return { ...cancelled, reason: 'dialogCancelled' };
      if (flags.replayAvailable) {
        await requestAttackReplay(message, targetId);
        flags = message.getFlag(SYSTEM_ID, 'attackCard') as AttackCardFlags | undefined;
        if (!flags) return { ...cancelled, reason: 'replayUnavailable' };
      }
      const attackRoll = message.rolls[0] as D20Roll | undefined;
      const evaluation = await evaluateDefense(
        attackRoll?.total ?? 0, attackRoll?.isCriticalThreat(flags.critRange) ?? false, flags.critConfirmTotal, dialog
      );
      let damageRoll: DamageRoll | null = null;
      if (evaluation.hit) {
        const damage = damageModifiers ? buildModifiersDamageFormula(damageModifiers) : {
          formula: `${flags.resolvedDamageFormula}${flags.damageBonusTerm}`, exemptDiceIndices: flags.damageExemptDiceIndices,
        };
        damageRoll = new DamageRoll(damage.formula);
        await damageRoll.evaluateCritical(evaluation.criticalHit ? flags.critMultiplier : 1, damage.exemptDiceIndices);
      }
      const resolutionData: ResolutionCardData = {
        ...evaluation, attackName: flags.weaponName, checkMode: dialog.checkMode,
        damageType: flags.damageType, nonLethal: flags.nonLethal, applyHalfDamage: dialog.applyHalfDamage,
        actionEconomySpent: flags.actionEconomySpent, damageModifierList: damageModifiers ?? flags.damageModifierList,
        resourceSpent: !!flags.actionEconomySpent || flags.bonusSettlement?.isAoO === true || flags.ammoSpend?.status === 'spent',
        attackMessageId: message.id, attackAttemptId: flags.attackAttemptId,
        ...(flags.selectedAmmo ? { selectedAmmo: flags.selectedAmmo } : {}),
        ...(flags.ammoSpend ? { ammoSpend: flags.ammoSpend } : {}),
        ...(flags.targetDistance !== undefined ? { targetDistance: flags.targetDistance } : {}),
        attackModifiers: flags.modifierList,
        warnings: flags.warnings,
      };
      mayReleaseClaim = false;
      const resolutionMessage = await buildResolutionCard(attacker, target, resolutionData, damageRoll);
      if (!resolutionMessage?.id) throw new Error('Attack resolution card creation requires GM recovery.');
      await markTargetRowResolved(message, flags, targetId, evaluation.hit, resolutionMessage?.id);
      mayReleaseClaim = true;
      return {
        cancelled: false,
        reason: '',
        warnings: [],
        hit: evaluation.hit,
        criticalHit: evaluation.criticalHit,
      };
    } finally {
      if (mayReleaseClaim) await requestResolutionClaim(message, targetId, claimId, true, snapshot);
      else ui.notifications.error(game.i18n.localize('srd35e.ROLL.RESOLUTION_CARD.RecoveryRequired'));
    }
  }

  public static PrepareActionContext(attacker: ActionParticipant, item: Weapon, targets: ActionParticipant[], isFree?: boolean, isAoO?: boolean): UseWeaponAttackContext | null {
    const actor = participantActor(attacker);
    if (!actor || !(actor instanceof Creature) || !item) return null;
    const hand = detectWieldedHand(actor, item);
    if (!hand) return null;
    const token = participantToken(attacker);
    const combatant = token ? game.combat?.getCombatantsByToken(token.id)[0] as CombatantSrd35e<CombatSrd35e> | undefined : undefined;
    const bonusRoundId = combatant && game.combat
      ? getActiveBonusBudgetId(game.combat, combatant.id)
      : undefined;
    const activeRound = game.combat ? getActiveBonusRound(game.combat) : undefined;
    if (bonusRoundId && !game.combat?.uuid) throw new Error('Cannot track an attack without a combat UUID.');
    if (isAoO && (!combatant || typeof bonusRoundId !== 'string' || !getBonusRoundBudget(combatant, bonusRoundId).aooAvailable)) {
      return null;
    }
    if (isAoO && activeRound?.aoo && combatant) {
      const detected = getDetectedAoOAttack(game.combat!, activeRound, combatant.id);
      const target = detected?.target.object as TokenSrd35e | undefined;
      if (!target) {
        ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.AoOUnavailable'));
        return null;
      }
      targets = [target];
    }
    const handBab = {
      [MAIN_HAND_EQUIP_SLOT]: actor.system.bab,
      [OFF_HAND_EQUIP_SLOT]: actor.system.bab,
      [BOTH_HANDS_EQUIP_SLOT]: actor.system.bab,
    };
    if (!isAoO && bonusRoundId !== null && (isCombatEconomyActive(combatant) || bonusRoundId !== undefined)) {
      for (const wieldedHand of WIELD_HANDS) handBab[wieldedHand] = getHandBab(combatant!, wieldedHand, bonusRoundId);
    }

    return {
      actor: attacker,
      target: targets,
      wieldedHand: hand,
      isFree: !!isFree,
      isAoO: !!isAoO,
      bonusRoundId,
      ...(bonusRoundId ? { bonusCombatUuid: game.combat!.uuid!, bonusSequenceId: activeRound?.id, bonusRoundRevision: activeRound?.revision } : {}),
      availableBab: isAoO ? actor.system.bab : handBab[hand],
      handBab,
      attackSituationalModifier: '',
      damageSituationalModifier: '',
      attackAbility: STR,
      damageAbility: STR,
    };
  }
}

interface WeaponAttackDataModel extends ActionDataModel<WeaponAttackActionResult>, WeaponAttackData {}

export { WeaponAttackDataModel };
