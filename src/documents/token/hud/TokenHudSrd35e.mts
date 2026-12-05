/**
 * TokenHudSrd35e — Vue-owned Token HUD (poc.10 §10.11). Extends core's `TokenHUD` and layers
 * `useVueAppBaseMixin` on top, exactly like `CombatTrackerSrd35e` — see that class's doc
 * comment for the full rationale. `BasePlaceableHUD`'s `_onSubmit`/`_postRender`/`_updatePosition`
 * and `TokenHUD`'s native `combat`/`target`/`effect`/`level` action handlers all keep running
 * unmodified: they're wired by CSS class/`data-action` against `this.element`, not against
 * Handlebars-rendered nodes specifically, so the Vue template reproduces the exact same
 * classes/`data-*` attributes core's own `token-hud.hbs` uses. `movementActionHudDecoration.mts`'s
 * `renderTokenHUD` hook (grey-out/provokes badge DOM injection) also keeps working unmodified for
 * the same reason.
 *
 * `movementAction` itself IS overridden (see `#onMovementAction`) — the `dropProne`/`standUp`
 * entries are special-cased to call `applyProneToggle()` directly instead of core's default
 * behavior (`document.update({movementAction: ...})`, staging a pending mode for a future
 * confirming drag); every other movement action falls through to that same default update,
 * unchanged. The palette entries themselves (icon/label/position/`canSelect` gating, see
 * `movementActionGating.mts`) are untouched — only the click's effect changes. `standUp` spends
 * a move action first (gated + refundable, same `spendAction`/`refundAction` pattern as every
 * other action-economy consumer) — `dropProne` remains free per SRD.
 *
 * Two more new actions are added on top of core's set: `attackAction` (Weapon Attacks palette
 * entries) and `combatManeuver` (Combat Maneuvers palette entries, §10.11's new bottom-row
 * controls).
 *
 * `_prepareContext()` calls `super._prepareContext()` (the same context core's own Handlebars
 * render would have used) and flattens the result into plain data — Record-shaped fields
 * (`statusEffects`/`movementActions`/`levels`) become arrays, and `movementActionsConfig`
 * (a `CONFIG.Token.movement.actions` entry, which carries function-valued keys like `canSelect`)
 * is narrowed down to just the two primitive fields the template needs (`icon`/`img`) rather than
 * handed to Vue's `reactive()` wholesale. Bar 1's `displayBar1`/`bar1Value`/`bar1Editable` only
 * fall through to core's `raw.displayBar1`/`raw.bar1Data` when `useDefaultHpBar` is on — otherwise
 * they're read straight off the actor's `system.hp.current`/`isOwner`, so the compact widget works
 * regardless of whatever attribute (if any) bar1 is actually configured for.
 *
 * @module
 */
import type { ACTORS_SRD35E } from '@actors/actorTypes.mjs';
import { performStandUpOrDropProne } from '@actors/creature/Actions/ChangeProneStatus.mjs';
import { Creature } from '@actors/creature/index.mjs';
import { applyTotalDefenseAE } from '@actors/creature/logic/combatConditionAEs.mjs';
import { HP_ADJUSTMENT_TYPE } from '@actors/creature/sheet/components/constants.mjs';
import { getHpAdjustmentPermissions, isHpAdjustmentType } from '@actors/creature/sheet/components/hpAdjustmentPermissions.mjs';
import type { ApplicationRenderContext } from '@client/applications/_module.mjs';
import type { HandlebarsRenderOptions } from '@client/applications/api/handlebars-application.mjs';
import { ACTION_ECONOMY } from '@constants/actionEconomy.mjs';
import { requestBonusTotalDefense } from '@documents/combat/bonusRoundActions.mjs';
import { getActiveBonusBudgetId, getActiveBonusRound } from '@documents/combat/bonusRoundStore.mjs';
import { canUseAoO, spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import { getDocumentMasks } from '@documents/document/sheet/maskMap.mjs';
import type { TokenDocumentSrd35e } from '@documents/scene/tokenDocument/TokenDocumentSrd35e.mjs';
import { getTokenGmViewMode, toggleTokenGmViewMode } from '@documents/token/logic/gmViewMode.mjs';
import type { TokenSrd35e } from '@documents/token/TokenSrd35e.mjs';
import { addOrUpdatePlayerEditMask, findOrCreatePlayerEditSecret } from '@effects/secret/playerEditSecret.mjs';
import { useVueAppBaseMixin } from '@vueApps/VueAppBaseMixin.mjs';
import type { App, Component } from 'vue';
import { createApp, reactive } from 'vue';

import { DROP_PRONE_MOVEMENT_ACTION, STAND_UP_MOVEMENT_ACTION } from '../logic/movementActionGating.mjs';
import type { BottomHudBarProps } from './components/BottomHudBar.vue';
import type { LeftHudBarProps } from './components/LeftHudBar.vue';
import type { RightHudBarProps } from './components/RightHudBar.vue';
import { CONCEALMENT_FIELD, getConcealmentPermissions } from './concealmentPermissions.mjs';
import {
  getActiveCombatant,
  getAoOActionChoices,
  getCombatManeuverChoices,
  getConcealmentButtonInfo,
  getConcealmentChoices,
  getWeaponActionChoices,
  isActiveAoOBonusTurn,
} from './tokenHudActions.mjs';
import TokenHudApp from './TokenHudApp.vue';
import type { MiddleHudBarProps, TokenHudContext } from './tokenHudTypes.mjs';

interface RawBarData {
  value: number | string | null;
  editable: boolean;
}

interface RawChoice {
  id: string;
  cssClass: string;
}

interface RawStatusEffect extends RawChoice {
  title: string;
  src: string;
}

interface RawMovementAction extends RawChoice {
  label: string;
  icon?: string;
  img?: string;
}

interface RawLevel extends RawChoice {
  name: string;
}

/** Intermediate merged shape `TokenHUD#_prepareContext()`/`BasePlaceableHUD#_prepareContext()` build. */
interface RawTokenHudContext extends ApplicationRenderContext {
  _id: string;
  id: string;
  isGM: boolean;
  isGamePaused: boolean;
  hidden: boolean;
  locked: boolean;
  elevation: number;
  canConfigure: boolean;
  canToggleCombat: boolean;
  displayBar1: boolean;
  bar1Data: RawBarData | null;
  displayBar2: boolean;
  bar2Data: RawBarData | null;
  combatClass: string;
  targetClass: string;
  statusEffects: Record<string, RawStatusEffect>;
  movementActions: Record<string, RawMovementAction>;
  movementActionsConfig?: { icon?: string; img?: string };
  levels: Record<string, RawLevel>;
  canChangeLevel: boolean;
}

const TokenHUDCore = foundry.applications.hud.TokenHUD;
const TokenHudVueBase = useVueAppBaseMixin(TokenHUDCore);

class TokenHudSrd35e extends TokenHudVueBase {
  /** Persistent reactive context handed to the Vue app; mutated in place on every render. */
  private readonly reactiveContext = reactive<TokenHudContext>({
    id: '',
    _id: '',
    leftHudContext: {
      elevation: 0,
      elevationDisabled: false,
      canChangeLevel: false,
      levels: [],
      locked: false,
      canConfigure: false,
      canToggleGmViewMode: false,
      gmViewModeIsTrue: true,
      canSeeConcealment: false,
      canEditConcealment: false,
      concealmentIconClass: 'fa-regular fa-cloud',
      concealmentTooltip: '',
      concealmentOptions: [],
    },
    rightHudContext: {
      canSelectMovementAction: false,
      canToggleCombat: false,
      combatActive: false,
      targeted: false,
      hidden: false,
      movementActions: [],
      statusEffects: [],
      movementActionIcon: undefined,
      movementActionImg: undefined,
    },
    middleHudContext: {
      useDefaultHpBar: false,
      displayBar1: false,
      bar1Value: null,
      bar1Editable: false,
      displayBar2: false,
      bar2Value: null,
      bar2Editable: false,
    },
    bottomHudContext: {
      canShowWeaponAttacks: false,
      canShowCombatManeuvers: false,
      canShowAoOAttacks: false,
      combatManeuvers: [],
      aooActions: [],
      weaponActions: [],
    },
  });

  static override DEFAULT_OPTIONS = foundry.utils.mergeObject(
    super.DEFAULT_OPTIONS,
    {
      actions: {
        attackAction: TokenHudSrd35e.#onAttackAction,
        adjustHp: TokenHudSrd35e.#onAdjustHp,
        aooAttackAction: TokenHudSrd35e.#onAoOAttackAction,
        combatManeuver: TokenHudSrd35e.#onCombatManeuver,
        concealment: TokenHudSrd35e.#onConcealment,
        movementAction: TokenHudSrd35e.#onMovementAction,
        toggleGmViewMode: TokenHudSrd35e.#onToggleGmViewMode,
      },
    },
    { inplace: false }
  );

  protected override get vueComponent (): Component {
    return TokenHudApp;
  }

  protected override async _prepareContext(options: HandlebarsRenderOptions): Promise<TokenHudContext> {
    const raw = await super._prepareContext(options) as RawTokenHudContext;
    const actor = this.actor;
    // Per-token GM preview toggle (poc.10 Story I, added after review) — a GM previewing
    // "play" mode for this token sees exactly what a non-GM viewer would; non-GM viewers
    // always resolve to 'play' regardless of this token's stored flag.
    const viewMode = getTokenGmViewMode(this.document);
    const isGmTrueView = game.user.isGM && viewMode === 'true';

    // Compact widget reads HP straight off the actor rather than through bar1Data — it must
    // work regardless of whatever attribute (if any) bar1 happens to be configured for.
    const creature = actor instanceof Creature ? actor : null;
    const hpAdjustmentPermissions = getHpAdjustmentPermissions(creature, this.document.isOwner);
    const useDefaultHpBar = Boolean(this.document.getFlag('srd35e', 'useDefaultHpBar'));
    const displayBar1 = useDefaultHpBar
      ? raw.displayBar1
      : Object.values(hpAdjustmentPermissions).some(permission => permission.visible);
    // Mask-aware (poc.10 Story I HUD extension): mirrors the concealment mask check below —
    // a viewer in play mode (non-GM always, or a GM previewing this token) with
    // visible-but-masked HP sees the masked value, never the true one.
    let compactBar1Value: number | null = creature?.system.hp.current ?? null;
    if (creature && !isGmTrueView && hpAdjustmentPermissions[HP_ADJUSTMENT_TYPE.DAMAGE_ADJUSTMENT]?.visible) {
      const masks = getDocumentMasks(creature);
      const maskedCurrent = masks?.['system.hp.current'];
      if (typeof maskedCurrent === 'number') compactBar1Value = maskedCurrent;
    }
    const bar1Value = useDefaultHpBar
      ? (raw.bar1Data?.value ?? null)
      : compactBar1Value;
    const bar1Editable = useDefaultHpBar
      ? (raw.bar1Data?.editable ?? false)
      : Object.values(hpAdjustmentPermissions).some(permission => permission.editable);

    const concealmentPermissions = getConcealmentPermissions(creature, this.document.isOwner);
    let concealmentValue: unknown = creature?.system.defense.concealment ?? 0;
    if (creature && !isGmTrueView && concealmentPermissions.visible) {
      const masks = getDocumentMasks(creature);
      if (masks && CONCEALMENT_FIELD in masks) concealmentValue = masks[CONCEALMENT_FIELD];
    }
    if (typeof concealmentValue !== 'number' || !Number.isFinite(concealmentValue)) {
      console.warn('Invalid player-visible HUD concealment value.');
      concealmentPermissions.visible = false;
      concealmentPermissions.editable = false;
    }
    const concealmentPercent = concealmentPermissions.visible && typeof concealmentValue === 'number'
      ? concealmentValue
      : 0;
    const concealmentButtonInfo = getConcealmentButtonInfo(concealmentPercent);

    const leftHudContext: LeftHudBarProps = {
      elevation: raw.elevation,
      elevationDisabled: raw.locked 
        || (raw.isGamePaused && !raw.isGM),
      canChangeLevel: raw.canChangeLevel,
      levels: Object.values(raw.levels),
      locked: raw.locked,
      canConfigure: raw.canConfigure,
      canToggleGmViewMode: game.user.isGM,
      gmViewModeIsTrue: viewMode === 'true',
      canSeeConcealment: concealmentPermissions.visible,
      canEditConcealment: concealmentPermissions.editable,
      concealmentIconClass: concealmentButtonInfo.iconClass,
      concealmentTooltip: concealmentButtonInfo.tooltip,
      concealmentOptions: concealmentPermissions.editable
        ? getConcealmentChoices(concealmentPercent)
        : [],
    };

    const rightHudContext: RightHudBarProps = {
      canSelectMovementAction: game.user.isGM || this.document.isOwner,
      hidden: raw.hidden,
      statusEffects: Object.values(raw.statusEffects),
      movementActionIcon: raw.movementActionsConfig?.icon,
      movementActionImg: raw.movementActionsConfig?.img,
      movementActions: game.user.isGM || this.document.isOwner
        ? Object.values(raw.movementActions)
        : [],
      targeted: raw.targetClass === 'active',
      canToggleCombat: raw.canToggleCombat,
      combatActive: raw.combatClass === 'active',
    };

    const middleHudContext: MiddleHudBarProps = {
      hpAdjustmentPermissions,
      useDefaultHpBar,
      displayBar1,
      bar1Value,
      bar1Editable,
      displayBar2: raw.displayBar2,
      bar2Value: raw.bar2Data?.value ?? null,
      bar2Editable: raw.bar2Data?.editable ?? false,
    };

    const hudToken = this.document.object as unknown as TokenSrd35e | undefined;
    const isCreature = actor && actor instanceof Creature;
    const canUseCreatureControls = !!isCreature && (game.user.isGM || this.document.isOwner);
    const weaponActions = canUseCreatureControls && isCreature && hudToken
      ? await getWeaponActionChoices(actor, hudToken)
      : [];
    const combatManeuvers = canUseCreatureControls && isCreature && hudToken
      ? getCombatManeuverChoices(hudToken)
      : [];
    const canShowAoOAttacks = canUseCreatureControls && !!hudToken && isActiveAoOBonusTurn(hudToken);
    const aooActions = canShowAoOAttacks && isCreature && hudToken
      ? await getAoOActionChoices(actor, hudToken)
      : [];
    const bottomHudContext: BottomHudBarProps = {
      canShowWeaponAttacks: canUseCreatureControls,
      canShowCombatManeuvers: canUseCreatureControls,
      canShowAoOAttacks,
      weaponActions: weaponActions,
      combatManeuvers: combatManeuvers,
      aooActions,
    };

    return {
      id: raw.id,
      _id: raw._id,
      leftHudContext,
      rightHudContext,
      bottomHudContext,
      middleHudContext,
    };
  }

  protected override async _replaceHTML (context: object, content: HTMLElement, options: object): Promise<void> {
    Object.assign(this.reactiveContext, context as TokenHudContext);
    await super._replaceHTML(context as never, content, options as never);
  }

  protected override _createVueApp (): App {
    return createApp(this.vueComponent, { context: this.reactiveContext });
  }

  /**
   * Weapon Attacks palette entry click — mirrors the sheet Actions tab's `onAttack()` (ActionsSection.vue).
   * Passes `this.document.object` as the acting token so `PrepareActionContext()` reads
   * wield mode/action economy/BAB from the exact token whose HUD was clicked, not a
   * re-resolved (and potentially wrong, for a linked actor with multiple placed tokens) fallback.
   */
  static async #onAttackAction (this: TokenHudSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    if (!game.user.isGM && !this.document.isOwner) {
      console.warn('Cannot attack from a token HUD without ownership.');
      return;
    }
    const { itemId, actionId, enabled } = target.dataset;
    if (!itemId || !actionId || enabled === 'false') return;

    const actor = this.actor;
    if (!(actor instanceof Creature)) return;

    const targetTokens = game.user?.targets ?? [];
    if (targetTokens.size === 0 && game.combat?.started) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.SelectTargetFirst'));
      return;
    }

    await actor.useAction(itemId, actionId, [...targetTokens] as TokenSrd35e[], {
      actorToken: this.document.object as unknown as TokenSrd35e | undefined,
    });
  }

  /** AoO attacks are only executable during the active participant's AoO bonus turn. */
  static async #onAoOAttackAction (this: TokenHudSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    if (!game.user.isGM && !this.document.isOwner) {
      console.warn('Cannot use an attack of opportunity from a token HUD without ownership.');
      return;
    }
    const { itemId, actionId, enabled } = target.dataset;
    if (!itemId || !actionId || enabled === 'false') return;

    const actor = this.actor;
    const hudToken = this.document.object as unknown as TokenSrd35e | undefined;
    if (!(actor instanceof Creature) || !hudToken || !isActiveAoOBonusTurn(hudToken)) return;
    const choices = await getAoOActionChoices(actor, hudToken);
    if (!choices.some(action => action.itemId === itemId && action.actionId === actionId && action.enabled)) return;

    const targets = [...(game.user?.targets ?? [])] as TokenSrd35e[];
    const detectedRound = game.combat && getActiveBonusRound(game.combat)?.aoo;
    if (!detectedRound && (targets.length !== 1 || !targets[0].actor || targets[0].document.uuid === hudToken.document.uuid)) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.SelectSingleAoOTarget'));
      return;
    }
    const combatant = getActiveCombatant(hudToken);
    if (!combatant || !canUseAoO(combatant)) return;

    await actor.useAction(itemId, actionId, targets, {
      actorToken: hudToken,
      asAoO: true,
    });
  }

  /** Compact bar1 HP widget's apply button (TokenHpUpdater.vue) — reads the amount/type staged in the button's own data attributes since the Vue tree has no document/store access here. */
  static async #onAdjustHp (this: TokenHudSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    const actor = this.actor;
    if (!(actor instanceof Creature)) return;

    const amount = Number(target.dataset.amount);
    const adjustmentType = target.dataset.adjustmentType;
    if (!isHpAdjustmentType(adjustmentType) || !Number.isFinite(amount) || amount === 0) {
      console.warn('Invalid HUD HP adjustment.', target.dataset);
      return;
    }
    if (!getHpAdjustmentPermissions(actor, this.document.isOwner)[adjustmentType].editable) {
      console.warn('Cannot use a hidden or locked HUD HP adjustment.');
      return;
    }

    await actor.updateHP(amount, adjustmentType);
  }

  /**
   * Combat Maneuvers palette entry click (poc.10 Story E) — Total Defense is a standard
   * action (SRD): spend it, then apply the +4 AC dodge bonus via the native-duration AE
   * (see `combatConditionAEs.mts`). Outside an active encounter there's no action economy
   * to spend against, so the maneuver is a no-op with a warning (mirrors `#onAttackAction`'s
   * "select a target first" guard style).
   */
  static async #onCombatManeuver (this: TokenHudSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    if (!game.user.isGM && !this.document.isOwner) {
      console.warn('Cannot use combat maneuvers from a token HUD without ownership.');
      return;
    }
    if (target.dataset.enabled === 'false') return;

    const actor = this.actor;
    if (!(actor instanceof Creature)) return;

    const hudToken = this.document.object as unknown as TokenSrd35e | undefined;
    const combatant = hudToken ? getActiveCombatant(hudToken) : undefined;
    const combat = game.combat;
    if (!combatant || !combat?.started) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.Maneuver.MustBeInCombat'));
      return;
    }

    const budgetId = getActiveBonusBudgetId(combat, combatant.id);
    if (budgetId === null) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.NotCurrentParticipant'));
      return;
    }
    if (budgetId !== undefined) {
      try {
        if (combatant.token?.uuid !== this.document.uuid) throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
        await requestBonusTotalDefense(combat, combatant.id);
      } catch (error) {
        console.error('srd35e | Could not use Total Defense during a bonus turn', error);
        ui.notifications.error(error instanceof Error ? error.message : String(error));
      }
      return;
    }
    const spent = await spendAction(combatant, [ACTION_ECONOMY.STANDARD], budgetId);
    if (spent === null) {
      ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.Maneuver.NoStandardAction'));
      return;
    }

    await applyTotalDefenseAE(actor);
  }

  /**
   * Flips this token's GM preview toggle between 'true' (see real values, the default) and
   * 'play' (preview exactly what a non-GM viewer sees) — poc.10 Story I, added after review.
   * A no-op for non-GM users (the action is also hidden from them in the template).
   */
  static async #onToggleGmViewMode (this: TokenHudSrd35e): Promise<void> {
    const token = this.document;
    await toggleTokenGmViewMode(token);
  }

  /**
   * Concealment presets follow the sheet's field permissions and player-secret edit route.
   * Unmasked edits change the persisted baseline; Active Effects still layer on top.
   */
  static async #onConcealment (this: TokenHudSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    const actor = this.actor;
    if (!(actor instanceof Creature) || !getConcealmentPermissions(actor, this.document.isOwner).editable) {
      console.warn('Cannot change hidden or locked HUD concealment.');
      return;
    }

    const rawValue = target.dataset.concealmentValue;
    if (!['0', '20', '50'].includes(rawValue ?? '')) {
      console.warn('Invalid HUD concealment selection.');
      return;
    }
    const value = Number(rawValue);

    const masks = getDocumentMasks(actor);
    if (!game.user.isGM && masks && CONCEALMENT_FIELD in masks) {
      const secret = await findOrCreatePlayerEditSecret(actor);
      await addOrUpdatePlayerEditMask(secret, CONCEALMENT_FIELD, value);
    }
    else {
      await actor.update({ system: { defense: { concealment: value } } });
    }
    this.togglePalette(null);
  }

  /**
   * Movement-action palette entry click — overrides core's `TokenHUD#onSelectMovementAction`
   * wholesale (same `movementAction` action id) so the `dropProne`/`standUp` entries can be
   * special-cased to an instant toggle; every other entry falls through to the same plain
   * `document.update({movementAction})` core's own (private, un-callable-through) handler does.
   */
  static async #onMovementAction (this: TokenHudSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    if (!game.user.isGM && !this.document.isOwner) {
      console.warn('Cannot select movement actions from a token HUD without ownership.');
      return;
    }
    const action = target.dataset.movementAction || null;
    const token = this.document;
    // Assume success by default; will be updated if the action is drop prone or stand up.
    let wasSuccess = true;

    if (action === DROP_PRONE_MOVEMENT_ACTION || action === STAND_UP_MOVEMENT_ACTION) {
      const actor = this.actor;
      if (!actor || !(actor instanceof Creature)) return;

      wasSuccess = await performStandUpOrDropProne(actor, token, action);

      return;
    }

    if (wasSuccess) {
      await token.update({ movementAction: action });
    }
  }
}

// Type-only override merged onto the class — base getters resolve through the untyped
// Foundry `Actor`/`TokenDocument`, not `ACTORS_SRD35E`/`TokenDocumentSrd35e`.
interface TokenHudSrd35e {
  get actor(): ACTORS_SRD35E | undefined;
  get document(): TokenDocumentSrd35e;
}

export { TokenHudSrd35e };
