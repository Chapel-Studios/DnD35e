import { ActorSrd35e } from '@actors/baseActor/index.mjs';
import type { DocumentConstructionContext } from '@common/_types.mjs';
import type { RollMode } from '@common/constants.mjs';
import type { ChatMessageSource } from '@common/documents/chat-message.mjs';
import type { BonusType } from '@constants/bonusTypes.mjs';
import {
  BONUS_TYPE_ARMOR,
  BONUS_TYPE_NATURAL,
  BONUS_TYPE_SHIELD,
  BONUS_TYPE_SIZE,
  BONUS_TYPE_UNTYPED,
} from '@constants/bonusTypes.mjs';
import { getEncumberedSpeed } from '@constants/carryingCapacity.mjs';
import { DOCUMENT_UPDATE_TYPES } from '@constants/documentUpdateTypes.mjs';
import type { SaveKey } from '@constants/saves.mjs';
import { SAVE_ABILITY_MAP, SAVE_KEYS, SAVE_KEYS_LOCALIZED } from '@constants/saves.mjs';
import { SIZE_MODIFIERS } from '@constants/sizes.mjs';
import type { ACTORS_SRD35E, CREATURE_ACTORS } from '@documents/actors/actorTypes.mjs';
import type { DocumentUpdateMetadata, DocumentUpdateOptions } from '@documents/document/DocumentSrd35e.mjs';
import { getDocumentMasks } from '@documents/document/sheet/maskMap.mjs';
import { getTokenGmViewMode } from '@documents/token/logic/gmViewMode.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import type { EffectChangeDataSrd35e } from '@effects/baseActiveEffect/data/index.mjs';
import {
  EFFECT_CHANGE_TYPE,
  FINAL_EFFECT_CHANGE_PHASE,
  POST_EFFECT_CHANGE_PHASE,
} from '@effects/baseActiveEffect/data/index.mjs';
import { FormulaData } from '@helpers/formulae/FormulaData.mjs';
import { buildDocumentDataMap } from '@helpers/formulae/utils.mjs';
import type { ActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import { resolveActionParticipant } from '@items/baseItem/actions/logic/actionParticipant.mjs';
import type { ActionResult } from '@items/baseItem/actions/types.mjs';
import { MeleeWeaponAttack } from '@items/physical/weapon/actions/MeleeAttack/MeleeAttackDataModel.mjs';
import { ProjectileAttack } from '@items/physical/weapon/actions/ProjectileAttack/ProjectileAttackDataModel.mjs';
import { WeaponAttackDataModel } from '@items/physical/weapon/actions/WeaponAttack/WeaponAttackDataModel.mjs';
import type { Weapon } from '@items/physical/weapon/index.mjs';
import type { TokenDocumentSrd35e } from '@scene/tokenDocument/TokenDocumentSrd35e.mjs';
import {
  buildInitiativeCard,
  buildOverridesModifierList,
  buildSaveCard,
  buildSituationalModifierEntry,
  D20Roll,
} from '@source/dice/index.mjs';
import { buildModifiersD20Formula } from '@source/dice/rollModifiers.mjs';
import type { RollModifier } from '@source/dice/types.mjs';
import { InitiativeRollDialogConfig } from '@source/rollDialogs/InitiativeRollDialog/InitiativeRollDialogConfig.mjs';
import { resolveFormulaString } from '@source/rollDialogs/RollDialog/RollDialogStore.mjs';
import { SavingThrowRollDialogConfig } from '@source/rollDialogs/SavingThrowRollDialog/SavingThrowRollDialogConfig.mjs';

import { _debugCreature, isCreatureDebugEnabled } from './_debug.mjs';
import type { CreatureSystemData, CreatureSystemSource } from './data/index.mjs';
import { CreatureLifeCycle } from './events/CreatureLifeCycle.mjs';
import { registerCreatureEventChecks } from './events/index.mjs';
import { registerCreatureEvents } from './events/registerCreatureEvents.mjs';
import { handleUpdateHpViaDamage } from './logic/updateHpViaDamage.mjs';
import { handleUpdateHpViaHealing } from './logic/updateHpViaHealing.mjs';
import { handleNonLethalDamageUpdate } from './logic/updateNonlethalDamage.mjs';
import { updateTempHp } from './logic/updateTempHp.mjs';
import type { HpAdjustmentType } from './sheet/components/constants.mjs';
import { HP_ADJUSTMENT_TYPE } from './sheet/components/constants.mjs';
import type { HpUpdateMetadata } from './types.mjs';

type CreatureSource = Omit<foundry.documents.ActorSource, 'system'>
  & { system: CreatureSystemSource; };

interface HpAdjustmentMetadata extends DocumentUpdateMetadata {
  updateType: typeof DOCUMENT_UPDATE_TYPES.HP_ADJUSTMENT_UPDATE;
  adjustmentAmount: number;
  damageType?: string;
  hpAdjustmentType: HpAdjustmentType,
}

/**
 * Abstract base for all creature-type actors (characters, NPCs, etc.).
 * Provides creature-shared schema (abilities, HP, BAB, AC, saves, init,
 * alignment, size, bio, speed) and the lifecycle event surface that all
 * creatures share.
 */
abstract class Creature extends ActorSrd35e {
  constructor(data: PreCreate<CreatureSource>, context?: DocumentConstructionContext<null>) {
    super(data, context);
    
    // register built-in lifecycle events for this document type
    registerCreatureEventChecks(this);

    // TODO(alpha, phase not yet assigned): remove these debug subscriptions.
    // Test event subscriptions
    if (isCreatureDebugEnabled) {
      _debugCreature(this);
    }
  }

  declare system: CreatureSystemData;

  /**
   * Stub: returns 'Human' until the Race item type is implemented.
   * Will be replaced with a getter that resolves a linked Race item.
   */
  get race(): string {
    return 'Human';
  }

  /**
   * Roll a saving throw: opens the D20 roll dialog (unless `skipDialog`) for a situational
   * modifier and roll mode, evaluates a `D20Roll`, and posts a chat card with the full
   * modifier breakdown. Returns `null` if the user cancels the dialog. See
   * poc/phase-07-roll-formulas.md §7.9.
   */
  async rollSave(saveKey: SaveKey, options: {
    situationalModifier?: number | string;
    rollMode?: RollMode;
    dc?: number;
    skipDialog?: boolean;
  } = {}): Promise<D20Roll | null> {
    const saveLabel = game.i18n.localize(SAVE_KEYS_LOCALIZED[saveKey]);
    const actor = this as unknown as ACTORS_SRD35E;

    const situationalModifier = String(options.situationalModifier ?? '');
    // `core.rollMode` is deprecated since v14 (removed v16) in favor of `core.messageMode`,
    // whose value now matches the CONFIG.ChatMessage.modes keys used by the roll dialog.
    let rollMode = options.rollMode
      ?? game.settings.get('core', 'messageMode') as RollMode;

    // Same per-effect stacking breakdown `HasActiveEffectsNotification` shows on the sheet
    // (`effectOverrides`, filtered to applied entries) instead of one lumped save-total entry.
    // Computed pre-dialog so the dialog itself can disclose it via `RollModifierTooltip`
    // (poc.10 Story D follow-up), then reused as-is for the chat card below.
    let modifierList: RollModifier[] = [{
      label: saveLabel,
      value: this.system.saves[saveKey],
      breakdown: buildOverridesModifierList(actor, `system.saves.${saveKey}`),
    }];
    const formulaContext = buildDocumentDataMap(actor);
    const formulaContexts = FormulaData.buildFamiliarSchema(formulaContext);
    if (!options.skipDialog) {
      const result = await SavingThrowRollDialogConfig.roll({
        title: game.i18n.format('srd35e.ROLL.RollSaveTitle', { save: saveLabel }),
        savingThrow: {
          immutableModifiers: modifierList,
          situationalModifier,
          label: saveLabel,
        },
        rollMode,
        actor,
      }, formulaContext, formulaContexts);
      if (!result) return null;
      modifierList = result.finalModifiers;
      rollMode = result.rollMode;
    } else {
      modifierList.push(
        ...buildSituationalModifierEntry(
          resolveFormulaString(situationalModifier, formulaContext, formulaContexts),
          game.i18n.localize('srd35e.ROLL.SituationalModifier')
        )
      );
    }

    const { formula: rollFormula, displayFormula } = buildModifiersD20Formula(modifierList, saveLabel);

    const roll = new D20Roll(
      rollFormula,
      {},
      {
        situationalModifiers: modifierList,
        displayFormula,
      }
    );
    await roll.evaluate();

    const content = await buildSaveCard(roll, modifierList, {
      actorName: this.token?.name ?? this.name,
      actorImage: this.img,
      actorUuid: this.uuid,
      tokenUuid: this.token?.uuid ?? null,
      saveLabel,
      dc: options.dc,
    });

    // Roll#toMessage is the Foundry-sanctioned way to post a Roll to chat: it merges our
    // overrides onto the default message data, then assigns `messageData.rolls = [this]`
    // before constructing/creating the ChatMessage (see client/dice/roll.mjs `toMessage()`).
    // `messageMode` (not the deprecated `rollMode` option) - `rollMode` here already holds a
    // CONFIG.ChatMessage.modes key (see the settings lookup above), matching `messageMode`'s
    // expected shape directly.
    // Cast needed: the ambient `DeepPartial<ChatMessageSource>` param type resolves to a
    // fully-required shape because `DeepPartial`'s default `TNestedValue = {}` matches any
    // object type, so `ChatMessageSource extends TNestedValue` short-circuits to `T` unchanged.
    await roll.toMessage(
      {
        content,
        speaker: ChatMessage.getSpeaker({ actor: this }),
      } as ChatMessageSource,
      { messageMode: rollMode }
    );

    return roll;
  }

  /**
   * Roll initiative: opens the D20 roll dialog (unless `skipDialog`) for a situational
   * modifier and roll mode, evaluates a `D20Roll`, posts a chat card, and sets the result
   * directly via `combatant.update({ initiative })` when the actor has a combatant in the active combat.
   * Bypasses Foundry's built-in formula-based initiative entirely — there is no `getRollData()`/`@attr` bridge in this
   * codebase (see WISHLIST.md). Mirrors `rollSave()`'s pipeline. Returns `null` if the user cancels the dialog.
   *
   * Named `rollInitiativeCheck` (not `rollInitiative`) to avoid colliding with Foundry's
   * own `Actor#rollInitiative({createCombatants, rerollInitiative, initiativeOptions})`,
   * which has an incompatible signature and different purpose (creates a combatant and
   * delegates to `Combat#rollInitiative()` — the method we override in `CombatSrd35e`).
   */
  async rollInitiativeCheck(options: {
    situationalModifier?: number | string;
    rollMode?: RollMode;
    skipDialog?: boolean;
    /**
     * The specific placed token this roll is acting for (poc.10 Story I follow-up).
     * `this.token` (`Actor#token`) only identifies the owning token of a synthetic
     * (unlinked) actor — it's `null` for a normal linked Character, even when a combat
     * tracker row/combatant knows exactly which placed token is rolling. Without this,
     * every linked actor's preview-mode check (`getTokenGmViewMode()`) silently always
     * took the "no token -> GM sees true" branch, regardless of which token (if any) had
     * actually been toggled into Play preview. `CombatSrd35e.rollInitiative()` passes
     * `combatant.token` (the real per-combatant token, correct for both link states);
     * other callers (e.g. the sheet's own "Roll Initiative" button) fall back to
     * `this.token`, same as before this option existed.
     */
    token?: TokenDocumentSrd35e | null;
  } = {}): Promise<D20Roll | null> {
    const initiativeLabel = game.i18n.localize('srd35e.ROLL.Initiative');
    const actor = this as unknown as ACTORS_SRD35E;
    const actingToken = options.token ?? this.token;
    const combatant = game.combat?.combatants.find(candidate => actingToken
      ? candidate.token?.uuid === actingToken.uuid
      : candidate.actor?.uuid === this.uuid);

    const situationalModifier = String(options.situationalModifier ?? '');
    const situationalLabel = game.i18n.localize('srd35e.ROLL.SituationalModifier');
    let rollMode = options.rollMode
      ?? game.settings.get('core', 'messageMode') as RollMode;

    
    // Same per-effect stacking breakdown `rollSave()` shows (`_buildCombatStateChanges()`
    // contributes the Dex mod as a hidden-from-tab AE change) instead of one lumped total.
    // Computed pre-dialog so the dialog itself can disclose it via `RollModifierTooltip`.
    // `displayValue` (poc.10 Story I): a non-GM viewer sees a masked `system.init` instead of
    // the true modifier in the dialog/tooltip — `value` stays true always, so the actual roll
    // this entry feeds (`buildModifiersD20Formula()` below, after the dialog returns) is
    // never affected by the mask. GM-viewed dialogs read the acting token's own preview
    // toggle (`gmViewMode.mts`), not a blanket "GM always sees true" check.
    const initDisplayValue = (() => {
      if (getTokenGmViewMode(actingToken) === 'true') return undefined;
      const masks = getDocumentMasks(actor);
      const masked = masks?.['system.init'];
      return typeof masked === 'number' ? masked : undefined;
    })();
    let modifiersList: RollModifier[] = [{
      label: initiativeLabel,
      value: this.system.init,
      displayValue: initDisplayValue,
      breakdown: buildOverridesModifierList(actor, 'system.init'),
    }];
    const formulaContext = buildDocumentDataMap(actor);
    const formulaContexts = FormulaData.buildFamiliarSchema(formulaContext);
    
    if (!options.skipDialog) {
      const result = await InitiativeRollDialogConfig.roll({
        title: game.i18n.localize('srd35e.ROLL.RollInitiativeTitle' ),
        initRoll: {
          label: initiativeLabel,
          immutableModifiers: modifiersList,
          situationalModifier,
        },
        rollMode,
        actor,
      }, formulaContext, formulaContexts);
      if (!result) return null;
      modifiersList = result.finalModifiers;
      rollMode = result.rollMode;
    }
    else {
      modifiersList.push(...buildSituationalModifierEntry(
        resolveFormulaString(situationalModifier, formulaContext, formulaContexts),
        situationalLabel
      ));
    }

    // `modifiersList` is the single source of truth from here on: flat entries fold into the
    // d20's base, dice entries (`formula`) are appended flavor-tagged with their own label.
    const { formula: rollFormula, displayFormula } = buildModifiersD20Formula(modifiersList, initiativeLabel);

    const roll = new D20Roll(
      rollFormula,
      {},
      {
        situationalModifiers: modifiersList,
        displayFormula,
      }
    );
    await roll.evaluate();

    const content = await buildInitiativeCard(roll, modifiersList, {
      actorName: actingToken?.name ?? this.name,
      actorImage: this.img,
      actorUuid: this.uuid,
      tokenUuid: actingToken?.uuid ?? null,
    });

    await roll.toMessage(
      {
        content,
        speaker: ChatMessage.getSpeaker({ actor: this }),
      } as ChatMessageSource,
      { messageMode: rollMode }
    );

    await combatant?.update({ initiative: roll.total ?? 0 });

    return roll;
  }

  /**
   * Single entry point for triggering an item action (poc.10 Story D, §10.7/§10.8) —
   * weapon attacks today, other action kinds (spell casts, etc.) once they exist. Resolves
   * the acting item/action, detects a weapon attack to delegate context-building to
   * `prepareWeaponAttackContext()`, emits the cancellable `preUseAction`/`postUseAction`
   * lifecycle events, gates on action economy (bypassed entirely when `options.free`),
   * calls the action's own `executeAction()`, then spends the standard action + hand BAB
   * pool only once execution actually completes — never before, so a cancelled Attack
   * Roll Dialog never costs an action. Returns `null` when the item/action can't be
   * resolved or the action-economy gate blocks the attack outright (as opposed to the
   * user cancelling the dialog, which still returns a `cancelled: true` `ActionResult`).
   *
   * `targetTokens` — never resolve targets by actor id (e.g. via `game.actors.get()`),
   * which always returns the shared prototype actor instead of an unlinked token's own
   * data, and never re-derive "the" token for a target from its actor afterwards, which is
   * ambiguous when multiple unlinked tokens share one prototype actor id. Callers already
   * have the real targeted `Token` in hand (canvas targeting, HUD, sheet) — pass it straight
   * through instead.
   *
   * `options.actorToken` — same reasoning applies to the *acting* token: a caller that already
   * knows which placed token initiated the click (e.g. the Token HUD) must pass it through
   * rather than letting `PrepareActionContext()` fall back to `getActorToken()`'s first-match
   * search, which is ambiguous for a linked actor with multiple placed tokens.
   */
  async useAction(
    itemId: string,
    actionId: string,
    targetTokens?: TokenSrd35e[],
    options: { free?: boolean; actorToken?: TokenSrd35e; asAoO?: boolean } = {}
  ): Promise<ActionResult> {
    const defaultResult = {
      cancelled: true,
      reason: '',
      warnings: [],
    };
    const item = this.items.get(itemId) as Weapon | undefined;
    const action = item?.system.actions.find((a) => a._id === actionId);
    if (!item || !action) {
      defaultResult.reason = 'itemOrActionNotFound';
      return defaultResult;
    }
    // A critically broken action (see `ActionDataModel.hasCriticalPreparationIssue`) is
    // never executable, regardless of how this call was reached — mirrors the same gate
    // `createActionChange()` applies to the actor-side aggregation/Token HUD. Normal UI
    // paths (e.g. `ActionsSection.vue`, which sources its rows from `actorActions` —
    // the actor-side stub aggregation) never surface a broken action's `itemId`/`actionId`
    // pair in the first place; this is defense-in-depth for any other caller that resolves
    // them directly off the item (e.g. a future macro/API consumer).
    if (action.hasCriticalPreparationIssue) {
      defaultResult.reason = 'actionHasCriticalIssue';
      return defaultResult;
    }
    if (options.asAoO && (!(action instanceof MeleeWeaponAttack) || !action.canBeUsedAsAoO)) {
      defaultResult.reason = 'actionNotEligibleForAoO';
      return defaultResult;
    }

    const actor = this;
    // A caller with a concrete acting token (e.g. the Token HUD) must win over the shell's
    // own token-preference search — ambiguous otherwise for a linked actor with multiple
    // placed tokens (§10.7 token-preference policy, resolved once here).
    const attacker = resolveActionParticipant(actor as unknown as CREATURE_ACTORS, options.actorToken);
    const targets: ActionParticipant[] = targetTokens?.filter(t => !!t.actor) ?? [];

    // No explicit `UseActionContext` annotation — keeping the natural union lets `'hand' in
    // context` narrow to the real `'main' | 'off' | 'both'` literal type below instead of
    // widening it away.
    let context = null;
    if (action instanceof MeleeWeaponAttack) {
      context = WeaponAttackDataModel.PrepareActionContext(attacker, item, targets, options.free, options.asAoO);
    }
    if (action instanceof ProjectileAttack) {
      context = ProjectileAttack.PrepareActionContext(attacker, item, targets, options.free);
    }

    if (!context) {
      defaultResult.reason = 'contextNotPrepared';
      return defaultResult;
    }

    let cancelled = false;
    const eventContext = {
      ...context,
      cancel: ({ reason }: { reason?: string } = {}) => {
        cancelled = true;
        defaultResult.reason = reason ?? 'preUseActionCancelled';
      },
    };
    await this.events.emit('preUseAction', eventContext);
    if (cancelled) return defaultResult;

    const result = await action.executeAction(context);

    await this.events.emit('postUseAction', { ...context, result });
    
    return result;
  }

  /**
   * Max Dexterity bonus imposed by carrying-capacity encumbrance (SRD: Table
   * Carrying Loads — moderate load caps Dex to +3, heavy load caps it to +1).
   * Returns `null` when unencumbered (no cap). Used by `_buildEncumberedChanges()` to
   * compute the 'final'-phase downgrade written onto `system.abilities.dex.mod` -
   * `_buildDefenseChanges()`/`_buildSaveAbilityChanges()` run in the later 'post' phase
   * and read that already-downgraded value directly instead of re-deriving the cap.
   */
  private get _encumbranceMaxDexBonus(): number | null {
    if (this.system.encumbrance.tier <= 0) return null;
    return this.system.encumbrance.tier === 1 ? 3 : 1;
  }

  protected _buildEncumberedChanges(): EffectChangeDataSrd35e[] {
    // Tier 0 (light) has no penalty at all. Tier 1 (medium) gets the moderate penalty;
    // tier 2+ (heavy and beyond) gets the severe penalty - SRD does not further intensify
    // max Dex/check penalty past heavy, only speed keeps degrading (see getEncumberedSpeed).
    const maxDexBonus = this._encumbranceMaxDexBonus;
    if (maxDexBonus === null) return [];

    const results: EffectChangeDataSrd35e[] = [];
    const encumbranceTier = this.system.encumbrance.tier;
    const effectLabel = game.i18n.localize(`srd35e.CREATURE.FIELDS.encumbrance.tier.${encumbranceTier}`);

    const pushChange = (key: string, value: number, hideFromEffectsTab = false): void => {
      results.push({
        key,
        target: 'actor',
        isSystem: true,
        type: EFFECT_CHANGE_TYPE.DOWNGRADE,
        value: value,
        priority: 20,
        phase: FINAL_EFFECT_CHANGE_PHASE,
        label: effectLabel,
        hideFromEffectsTab,
      });
    };

    // `this.system.speed.land` is safe to read directly here: `getSelfContributedChanges()`
    // runs from `ActorSrd35e.applyActiveEffects('final')`, which fires after
    // `prepareDerivedData()` has fully settled and before this pass applies its own
    // downgrade - so the value is always fresh, never a stale downgrade from a prior pass.
    const landSpeed = this.system.speed.land;
    const encumberedSpeed = getEncumberedSpeed(landSpeed, encumbranceTier);
    const isModeratelyEncumbered = encumbranceTier === 1;
    const armorCheckPenalty = isModeratelyEncumbered
      ? -3
      : -6;


    pushChange('system.encumbrance.maxDexBonus', maxDexBonus);
    pushChange('system.abilities.dex.mod', maxDexBonus, true);
    pushChange('system.encumbrance.armorCheckPenalty', armorCheckPenalty);
    if (encumberedSpeed < landSpeed) {
      pushChange('system.speed.land', encumberedSpeed);
    }

    return results;
  }

  /**
   * Live, self-contributed AC changes (`system.defense.armorClass`/`.touchAC`).
   * Replaces the old `calculateAC()` live-getter with real 'post'-phase ADD changes so AC
   * flows through the same AE stacking/`effectOverrides` pipeline as saves/encumbrance —
   * showing up in `HasActiveEffectsNotification` and (future) chat card breakdowns.
   *
   * Runs in 'post' (after 'final' fully applies) because the Dex term reads
   * `system.abilities.dex.mod`, which `_buildEncumberedChanges()` may downgrade in that
   * same 'final' pass - reading it here directly is only safe once 'final' has settled.
   *
   * `armorBonus`/`shieldBonus` read `system.defense.*` fields that are always 0 today (no
   * Armor/Shield item type yet) but are real 'initial'-phase AE targets for those future
   * item classes — since item contributions land in the earlier 'initial' phase, they're
   * already settled well before this 'post'-phase method reads them.
   */
  protected _buildDefenseChanges(): EffectChangeDataSrd35e[] {
    const results: EffectChangeDataSrd35e[] = [];

    const pushChange = (
      key: string,
      value: number,
      label: string,
      bonusType?: BonusType,
      hideFromEffectsTab?: boolean,
      forcedIgnoreReason?: string
    ): void => {
      if (value === 0 && !forcedIgnoreReason) return;
      results.push({
        key,
        target: 'actor',
        isSystem: true,
        type: EFFECT_CHANGE_TYPE.ADD,
        value,
        bonusType,
        priority: 20,
        phase: POST_EFFECT_CHANGE_PHASE,
        label,
        hideFromEffectsTab,
        forcedIgnoreReason,
      });
    };

    const baseLabel = game.i18n.localize('srd35e.CREATURE.FIELDS.defense.base.label');
    const dexLabel = game.i18n.localize('srd35e.ABILITY.dex.label');
    const sizeLabel = game.i18n.localize(`srd35e.SIZE.${this.system.size}`);
    const armorLabel = game.i18n.localize('srd35e.CREATURE.FIELDS.defense.armorBonus.label');
    const shieldLabel = game.i18n.localize('srd35e.CREATURE.FIELDS.defense.shieldBonus.label');
    const naturalLabel = game.i18n.localize('srd35e.CREATURE.FIELDS.defense.naturalArmor.label');
    const flatFootedLabel = game.i18n.localize('srd35e.COMBAT.CombatModifiers.FlatFooted.Label');

    const dexMod = this.system.abilities.dex.mod;
    const sizeMod = SIZE_MODIFIERS[this.system.size] ?? 0;
    const armorBonus = this.system.defense.armorBonus;
    const shieldBonus = this.system.defense.shieldBonus;
    const naturalArmor = this.system.defense.naturalArmor;
    const denyDexToAC = this.system.defense.denyDexToAC;

    for (const key of ['armorClass', 'touchAC'] as const) {
      const fieldKey = `system.defense.${key}`;

      // Base/size/Dex are the always-present formula components of AC, not
      // meaningful "effects" on their own - keep them out of the Effects tab.
      pushChange(fieldKey, 10, baseLabel, undefined, true);
      pushChange(fieldKey, sizeMod, sizeLabel, BONUS_TYPE_SIZE, true);
      // Always pushed (even when denied) — `forcedIgnoreReason` authors the stacking
      // result directly rather than omitting the line, so `effectOverrides` (and every
      // reader of it: `HasActiveEffectsNotification`, roll breakdowns) shows Dex struck
      // through with "Flat-Footed" instead of silently vanishing.
      pushChange(fieldKey, dexMod, dexLabel, undefined, true, denyDexToAC ? flatFootedLabel : undefined);

      if (key !== 'touchAC') {
        pushChange(fieldKey, armorBonus, armorLabel, BONUS_TYPE_ARMOR);
        pushChange(fieldKey, shieldBonus, shieldLabel, BONUS_TYPE_SHIELD);
        pushChange(fieldKey, naturalArmor, naturalLabel, BONUS_TYPE_NATURAL);
      }
    }

    return results;
  }

  protected _buildCombatStateChanges(): EffectChangeDataSrd35e[] {
    return [{
      key: 'system.init',
      target: 'actor',
      isSystem: true,
      type: EFFECT_CHANGE_TYPE.ADD,
      value: this.system.abilities.dex.mod,
      bonusType: BONUS_TYPE_UNTYPED,
      priority: 20,
      phase: POST_EFFECT_CHANGE_PHASE,
      label: game.i18n.localize('srd35e.ABILITY.dex.label'),
      hideFromEffectsTab: true,
    }];
  }

  /**
   * Live, actor-targeted encumbrance-penalty, save-ability-mod, and AC changes - see
   * `ActorSrd35e.getSelfContributedChanges()`. Recomputed fresh from this actor's
   * current state on every call; never persisted, so there is no AE document to
   * seed, toggle, or race against. Merges in the base class's prototype-token sync
   * changes (`super.getSelfContributedChanges()`) - Creature fully replaces the base
   * return value rather than extending it, so this must call super explicitly.
   */
  override getSelfContributedChanges(phase: string): EffectChangeDataSrd35e[] {
    return [
      ...super.getSelfContributedChanges(phase),
      ...this._buildEncumberedChanges(),
      ...this._buildSaveAbilityChanges(),
      ...this._buildDefenseChanges(),
      ...this._buildCombatStateChanges(),
    ]
      .filter((change) => change.phase === phase);
  }

  /**
   * Ability-mod contribution to each save (Fort/Con, Reflex/Dex, Will/Wis - SRD default,
   * no per-save override yet). Runs in 'post' (after 'final' fully applies) so it reads
   * the already-settled ability mods - e.g. `_buildEncumberedChanges()` may downgrade
   * `system.abilities.dex.mod` in that same 'final' pass, and reading it here directly
   * would otherwise see the pre-downgrade value. `system.saves.*` is reset to 0 in
   * `prepareBaseData()` specifically so 'initial'/'final'/'post'-phase changes like this
   * one (and future class-save-progression AEs) can add onto it without compounding
   * across passes.
   */
  protected _buildSaveAbilityChanges(): EffectChangeDataSrd35e[] {
    const labels = {
      dex: game.i18n.localize('srd35e.ABILITY.dex.label'),
      con: game.i18n.localize('srd35e.ABILITY.con.label'),
      wis: game.i18n.localize('srd35e.ABILITY.wis.label'),
    };

    return SAVE_KEYS.map((saveKey) => ({
      key: `system.saves.${saveKey}`,
      target: 'actor',
      isSystem: true,
      type: EFFECT_CHANGE_TYPE.ADD,
      value: this.system.abilities[SAVE_ABILITY_MAP[saveKey]].mod,
      priority: 20,
      phase: POST_EFFECT_CHANGE_PHASE,
      label: game.i18n.localize(labels[SAVE_ABILITY_MAP[saveKey]]),
      // The ability-mod contribution is a baseline formula component of the save, not a
      // meaningful "effect" on its own - keep it out of the Effects tab.
      hideFromEffectsTab: true,
    }));
  }

  /**
   * Static registry of lifecycle event names for this class.
   * Subclasses extend via spread:
   *   `static override readonly LifeCycle = { ...Creature.LifeCycle, levelUp: 'levelUp' } as const`
   */
  static override readonly LifeCycle = {
    ...super.LifeCycle,
    ...CreatureLifeCycle,
  } as const;

  async updateHP(
    amount: number,
    adjustmentType: HpAdjustmentType,
    metadata?: HpUpdateMetadata
  ): Promise<boolean> {
    const updateObject: Record<string, number> = {};
    const updatedHp = {
      ...this.system.hp,
    };

    // TODO(alpha, phase not yet assigned): decide where DR applies; see the alpha.1 DR design.
    if (adjustmentType === HP_ADJUSTMENT_TYPE.NONLETHAL_ADJUSTMENT) {
      const { newNonLethal } = handleNonLethalDamageUpdate(this.system.hp, amount, updateObject);
      updatedHp.nonlethal = newNonLethal;
    }    
    else if (adjustmentType === HP_ADJUSTMENT_TYPE.TEMPORARY_ADJUSTMENT) {
      const { newTempHp } = updateTempHp(this.system.hp, amount, updateObject);
      updatedHp.temp = newTempHp;
    }
    else if (adjustmentType === HP_ADJUSTMENT_TYPE.HEALING_ADJUSTMENT) {
      const { newHp, newNonlethal } = handleUpdateHpViaHealing(this.system.hp, amount, updateObject);
      updatedHp.current = newHp;
      updatedHp.nonlethal = newNonlethal;
    }
    else {
      const { newHp, newTempHp } = handleUpdateHpViaDamage(this.system.hp, amount, updateObject);
      updatedHp.current = newHp;
      updatedHp.temp = newTempHp;
    }

    const updateMetadata: HpAdjustmentMetadata = {
      updateType: DOCUMENT_UPDATE_TYPES.HP_ADJUSTMENT_UPDATE,
      sourceDocumentId: metadata?.attackerId,
      sourceMessage: metadata?.source,
      damageType: metadata?.damageType,
      hpAdjustmentType: adjustmentType,
      adjustmentAmount: amount,
    };

    return !!(await this.update(updateObject, { updateMetadata } as DocumentUpdateOptions));
  }
}

registerCreatureEvents();

type CreatureLike = ActorSrd35e & Creature;

export { Creature };
export type {
  CreatureLike,
  CreatureSource,
  HpAdjustmentMetadata,
};
