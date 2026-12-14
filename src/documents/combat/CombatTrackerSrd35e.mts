/**
 * CombatTrackerSrd35e — Vue-owned combat tracker (header, turn list, footer).
 *
 * Extends core's `CombatTracker` and layers `useVueAppBaseMixin` on top. That mixin overrides
 * only `_renderHTML`/`_replaceHTML`, replacing Handlebars' `PARTS`-template rendering with a
 * single mounted Vue app — everything else on `CombatTracker` (`_onFirstRender`'s context menus,
 * `_attachFrameListeners`' hover/dblclick/initiative-input wiring, `_onClickAction`'s
 * `data-action` dispatch, `_onRender`'s scroll-into-view) still runs unmodified, because all of
 * it is wired by CSS class/`data-action` against `this.element`, not against Handlebars-rendered
 * nodes specifically. The Vue templates intentionally reuse core's exact class names/actions so
 * none of that needs reimplementing — only markup and context-building are ours.
 *
 * `_prepareContext()` calls `_prepareCombatContext`/`_prepareTrackerContext` directly (the same
 * methods Handlebars' per-part dispatch would have called) and flattens the result into plain
 * data merged with each turn's `actionEconomy`. Foundry Document instances are deliberately
 * excluded from the returned shape — Vue's `reactive()` proxies break class instances that use
 * private (`#`) fields, which core Documents do.
 *
 * One new action is added on top of core's set: `toggleActionEconomy` (GM click on a
 * standard/move/swift/aoo action-economy pip in `CombatTrackerRow.vue`, spending or
 * refunding one use of that pool via `toggleActionAvailability()` — see `combatantActionEconomy.mts`).
 *
 * @module
 */
import type { ApplicationRenderContext } from '@client/applications/_types.mjs';
import type { HandlebarsRenderOptions } from '@client/applications/api/handlebars-application.mjs';
import { AOO_ACTION, FULL_ROUND_ACTION, MOVE_ACTION, STANDARD_ACTION, SWIFT_ACTION } from '@constants/actionEconomy.mjs';
import type { CombatTrackerContext, CombatTrackerTurn } from '@documents/combat/combatTrackerTypes.mjs';
import { isActiveGm } from '@helpers/gmRequests.mjs';
import { recoverAmmo } from '@items/physical/ammo/logic/ammoRecovery.mjs';
import { hasRecoverableAmmo } from '@items/physical/ammo/logic/ammoRecoveryQueue.mjs';
import { useVueAppBaseMixin } from '@vueApps/VueAppBaseMixin.mjs';
import type { App, Component } from 'vue';
import { createApp, reactive } from 'vue';

import { getPendingBonusOperations, reconcileBonusOperation } from './bonusRoundPending.mjs';
import { activateBonusRound, canEndOwnedBonusTurn, discardPendingBonusRound, endActiveBonusRound, getActiveBonusRound, getBonusRounds, runBonusRoundTask, skipActiveBonusTurn } from './bonusRoundStore.mjs';
import { prepareBonusRoundTracker, prepareBonusRoundTurns } from './bonusRoundTracker.mjs';
import { getBonusRoundBudget } from './combatant/bonusRoundBudget.mjs';
import { getActionEconomy, toggleActionAvailability } from './combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from './combatant/CombatantSrd35e.mjs';
import type { CombatSrd35e } from './CombatSrd35e.mjs';
import { BonusRoundPlannerConfig } from './combatTracker/BonusRoundPlannerConfig.mjs';
import CombatTrackerApp from './combatTracker/CombatTrackerApp.vue';

/** Intermediate plain shape `_prepareCombatContext`/`_prepareTrackerContext` mutate in place. */
interface RawTrackerContext extends ApplicationRenderContext {
  user: { isGM: boolean };
  /** `name` is a real Combat schema field at runtime; the ambient Foundry types don't declare it. */
  combat: (CombatSrd35e & { name: string }) | null;
  hasCombat: boolean;
  combats: { id: string; name: string; label: number; active: boolean }[];
  control: boolean;
  css: string;
  currentIndex: number;
  displayCycle: boolean;
  initiativeIcon: { icon: string; hover: string };
  nextId?: string;
  previousId?: string;
  turns: CombatTrackerTurn[];
  hasDecimals: boolean;
}

const CombatTrackerCore = foundry.applications.sidebar.tabs.CombatTracker<CombatSrd35e | null>;
const CombatTrackerVueBase = useVueAppBaseMixin(CombatTrackerCore);

class CombatTrackerSrd35e extends CombatTrackerVueBase {
  static override DEFAULT_OPTIONS = foundry.utils.mergeObject(
    super.DEFAULT_OPTIONS,
    {
      actions: {
        toggleActionEconomy: CombatTrackerSrd35e.#onToggleActionEconomy,
        endBonusRound: CombatTrackerSrd35e.#onEndBonusRound,
        skipBonusTurn: CombatTrackerSrd35e.#onSkipBonusTurn,
        createBonusRound: CombatTrackerSrd35e.#onCreateBonusRound,
        editBonusRound: CombatTrackerSrd35e.#onEditBonusRound,
        startBonusRound: CombatTrackerSrd35e.#onStartBonusRound,
        discardBonusRound: CombatTrackerSrd35e.#onDiscardBonusRound,
        reconcileBonusOperation: CombatTrackerSrd35e.#onReconcileBonusOperation,
        recoverAmmo: CombatTrackerSrd35e.#onRecoverAmmo,
      },
    },
    { inplace: false }
  );

  /** Persistent reactive context handed to the Vue app; mutated in place on every render. */
  private readonly reactiveContext: CombatTrackerContext = reactive({
    isGM: false,
    hasCombat: false,
    hasRecoverableAmmo: false,
    recoveringAmmo: false,
    combatName: null,
    combatRound: 0,
    combatTurnsLength: 0,
    combats: [],
    control: false,
    css: '',
    currentIndex: 0,
    displayCycle: false,
    initiativeIcon: { icon: '', hover: '' },
    nextId: undefined,
    previousId: undefined,
    turns: [],
    bonusTurns: [],
    hasDecimals: false,
    bonusRound: null,
    pendingBonusRounds: [],
    pendingBonusOperations: [],
  });

  protected override get vueComponent (): Component {
    return CombatTrackerApp;
  }

  protected override async _prepareContext (options: HandlebarsRenderOptions): Promise<CombatTrackerContext> {
    const raw = await super._prepareContext(options) as RawTrackerContext;
    await this._prepareCombatContext(raw, options);
    await this._prepareTrackerContext(raw, options);
    // Core's `_prepareTrackerContext` returns early without setting `turns` at all when there's
    // no viewed combat (`if (!combat) return;`).
    raw.turns ??= [];

    const combat = this.viewed;
    const bonus = combat ? getActiveBonusRound(combat) : undefined;
    const participant = bonus?.currentIndex === null || bonus?.currentIndex === undefined
      ? undefined
      : bonus.participants[bonus.currentIndex];
    const bonusCombatant = participant ? combat?.combatants.get(participant.combatantId) : undefined;
    for (const turn of raw.turns) {
      const combatant = combat?.combatants.get(turn.id);
      turn.actionEconomy = combatant ? getActionEconomy(combatant as unknown as CombatantSrd35e) : null;
    }
    const bonusView = bonus ? prepareBonusRoundTracker(bonus, raw.turns, raw.user.isGM) : null;
    const bonusTurns = bonus && bonusView && combat
      ? prepareBonusRoundTurns(bonus, bonusView, raw.turns, (combatantId, budgetId) => {
        const combatant = combat.combatants.get(combatantId);
        if (!combatant) return null;
        return { budget: getBonusRoundBudget(combatant, budgetId), sharedAoO: getActionEconomy(combatant).actions.aoo };
      })
      : [];

    return {
      isGM: raw.user.isGM,
      hasCombat: raw.hasCombat,
      hasRecoverableAmmo: raw.user.isGM && !!combat && hasRecoverableAmmo(combat),
      recoveringAmmo: this.reactiveContext.recoveringAmmo,
      combatName: raw.combat?.name ?? null,
      combatRound: raw.combat?.round ?? 0,
      combatTurnsLength: raw.combat?.turns.length ?? 0,
      combats: raw.combats,
      control: bonus
        ? !!(game.user && combat && bonusCombatant && canEndOwnedBonusTurn(combat, bonusCombatant, game.user))
        : raw.control,
      css: raw.css,
      currentIndex: raw.currentIndex,
      displayCycle: raw.displayCycle,
      initiativeIcon: raw.initiativeIcon,
      nextId: raw.nextId,
      previousId: raw.previousId,
      turns: raw.turns,
      bonusTurns,
      hasDecimals: raw.hasDecimals,
      bonusRound: bonusView,
      pendingBonusRounds: raw.user.isGM && combat
        ? getBonusRounds(combat).filter(round => round.status === 'pending' && !round.aoo).map(round => ({
          id: round.id,
          participants: round.participants.map(participant =>
            raw.turns.find(turn => turn.id === participant.combatantId)?.name
              ?? game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.UnavailableCombatant')),
          total: round.roundIds.length,
        }))
        : [],
      pendingBonusOperations: raw.user.isGM && combat && bonus ? getPendingBonusOperations(combat, bonus) : [],
    };
  }

  protected override async _replaceHTML (context: object, content: HTMLElement, options: object): Promise<void> {
    Object.assign(this.reactiveContext, context as CombatTrackerContext);
    await super._replaceHTML(context as never, content, options as never);
  }

  protected override _createVueApp (): App {
    return createApp(this.vueComponent, { context: this.reactiveContext });
  }

  static async #onRecoverAmmo(this: CombatTrackerSrd35e): Promise<void> {
    if (this.reactiveContext.recoveringAmmo || !game.user?.isGM || !this.viewed) return;
    if (!isActiveGm()) {
      ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.ActiveGmOnly', { localize: true });
      return;
    }
    this.reactiveContext.recoveringAmmo = true;
    try {
      await recoverAmmo(this.viewed);
    } catch (error) {
      console.error('srd35e | Could not recover ammunition', error);
      ui.notifications.error('srd35e.COMBAT.AMMO_RECOVERY.Failed', { localize: true });
    } finally {
      this.reactiveContext.hasRecoverableAmmo = !!this.viewed && hasRecoverableAmmo(this.viewed);
      this.reactiveContext.recoveringAmmo = false;
    }
  }

  static async #onEndBonusRound (this: CombatTrackerSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    if (!game.user?.isGM || !this.viewed) return;
    if (game.users.activeGM?.id !== game.user.id) {
      ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.ActiveGmOnly', { localize: true });
      return;
    }
    const { bonusId, bonusRevision } = target.dataset;
    const revision = Number(bonusRevision);
    if (!bonusId || bonusRevision === undefined || !Number.isSafeInteger(revision)) {
      throw new Error('Invalid bonus-round end control.');
    }
    try {
      await endActiveBonusRound(this.viewed, bonusId, revision);
    } catch (error) {
      console.error('srd35e | Could not end bonus round', error);
      ui.notifications.error(error instanceof Error ? error.message : String(error));
    }
  }

  static async #onSkipBonusTurn (this: CombatTrackerSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    if (!game.user?.isGM || !this.viewed) return;
    if (game.users.activeGM?.id !== game.user.id) {
      ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.ActiveGmOnly', { localize: true });
      return;
    }
    const { bonusId, bonusRevision } = target.dataset;
    const revision = Number(bonusRevision);
    if (!bonusId || bonusRevision === undefined || !Number.isSafeInteger(revision)) {
      throw new Error('Invalid bonus-turn skip control.');
    }
    try {
      await skipActiveBonusTurn(this.viewed, bonusId, revision);
    } catch (error) {
      console.error('srd35e | Could not skip bonus turn', error);
      ui.notifications.error('srd35e.COMBAT.BONUS_ROUND.SkipFailed', { localize: true });
    }
  }

  static #onCreateBonusRound(this: CombatTrackerSrd35e): void {
    if (!game.user?.isGM || !this.viewed) return;
    if (game.users.activeGM?.id !== game.user.id) {
      ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.ActiveGmOnly', { localize: true });
      return;
    }
    void new BonusRoundPlannerConfig(this.viewed, this.reactiveContext.turns).render(true);
  }

  static #onEditBonusRound(this: CombatTrackerSrd35e, _event: PointerEvent, target: HTMLElement): void {
    if (!game.user?.isGM || !this.viewed || !target.dataset.bonusId) return;
    if (game.users.activeGM?.id !== game.user.id) {
      ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.ActiveGmOnly', { localize: true });
      return;
    }
    const round = getBonusRounds(this.viewed).find(candidate => candidate.id === target.dataset.bonusId && candidate.status === 'pending');
    if (!round) {
      ui.notifications.error('srd35e.COMBAT.BONUS_ROUND.EditFailed', { localize: true });
      return;
    }
    void new BonusRoundPlannerConfig(this.viewed, this.reactiveContext.turns, round).render(true);
  }

  static async #onStartBonusRound(this: CombatTrackerSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    if (!game.user?.isGM || !this.viewed || !target.dataset.bonusId) return;
    if (game.users.activeGM?.id !== game.user.id) {
      ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.ActiveGmOnly', { localize: true });
      return;
    }
    try {
      await activateBonusRound(this.viewed, target.dataset.bonusId);
    } catch (error) {
      console.error('srd35e | Could not start bonus round', error);
      ui.notifications.error('srd35e.COMBAT.BONUS_ROUND.StartFailed', { localize: true });
    }
  }

  static async #onDiscardBonusRound(this: CombatTrackerSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    if (!game.user?.isGM || !this.viewed || !target.dataset.bonusId) return;
    if (game.users.activeGM?.id !== game.user.id) {
      ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.ActiveGmOnly', { localize: true });
      return;
    }
    try {
      await discardPendingBonusRound(this.viewed, target.dataset.bonusId);
    } catch (error) {
      console.error('srd35e | Could not discard bonus round', error);
      ui.notifications.error('srd35e.COMBAT.BONUS_ROUND.SetupFailed', { localize: true });
    }
  }

  static async #onReconcileBonusOperation(this: CombatTrackerSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    const combat = this.viewed;
    if (!combat || !game.user?.isGM || game.users.activeGM?.id !== game.user.id) return;
    const { receiptFlag, receiptId } = target.dataset;
    if (!receiptFlag || !receiptId) throw new Error('Invalid bonus-operation recovery control.');
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.RecoveryTitle') },
      content: `<p>${game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.RecoveryConfirm')}</p>`,
    });
    if (!confirmed) return;
    try {
      await runBonusRoundTask(combat, async () => {
        const round = getActiveBonusRound(combat);
        if (!round) throw new Error('The bonus round is no longer active.');
        await reconcileBonusOperation(combat, round, receiptFlag, receiptId);
      });
    } catch (error) {
      console.error('srd35e | Could not reconcile bonus operation', error);
      ui.notifications.error('srd35e.COMBAT.BONUS_ROUND.RecoveryFailed', { localize: true });
    }
  }

  /** Action-economy pip click (GM only, template only renders `data-action` for `isGM`) \u2014 spends/refunds that single pool by 1. */
  static async #onToggleActionEconomy (this: CombatTrackerSrd35e, _event: PointerEvent, target: HTMLElement): Promise<void> {
    if (!game.user?.isGM) return;
    const flag = target.dataset.actionFlag;
    if (
      flag !== STANDARD_ACTION
      && flag !== MOVE_ACTION
      && flag !== SWIFT_ACTION
      && flag !== AOO_ACTION
    ) return;

    const { combatantId } = target.closest<HTMLElement>('[data-combatant-id]')?.dataset ?? {};
    const combat = this.viewed;
    const combatant = combatantId ? combat?.combatants.get(combatantId) : undefined;
    if (!combatant || !combat) return;
    const { bonusId, bonusRevision, bonusBudgetId } = target.dataset;
    const active = getActiveBonusRound(combat);
    if (!bonusId && !active) {
      await toggleActionAvailability(combatant, flag);
      return;
    }
    try {
      await runBonusRoundTask(combat, async () => {
        const round = getActiveBonusRound(combat);
        const participant = round?.participants.find(entry => entry.combatantId === combatant.id);
        const granted = (flag !== SWIFT_ACTION && participant?.grants.includes(flag))
          || ((flag === STANDARD_ACTION || flag === MOVE_ACTION) && participant?.grants.includes(FULL_ROUND_ACTION));
        if (!round || round.id !== bonusId || String(round.revision) !== bonusRevision
          || round.currentRound === null || round.roundIds[round.currentRound] !== bonusBudgetId
          || !granted || flag === AOO_ACTION) {
          throw new Error('The bonus-round action pip has changed.');
        }
        await toggleActionAvailability(combatant, flag, bonusBudgetId);
      });
    } catch (error) {
      console.error('srd35e | Could not change bonus-round action', error);
      ui.notifications.error('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged', { localize: true });
    }
  }

  /**
   * Core's `_onClickAction` reads `this.viewed` directly with no fallback (`combat[target.dataset.action]?.()`)
   * — that field is only refreshed by `_configureRenderOptions` on the app's own render pass, so if a hook fires
   * `ui.combat.render({ combat: null })` (e.g. `Scene#activate`/`deactivate`) and `#inferCombat()` can't find a
   * replacement (combat not marked `active` and its `scene` doesn't match the now-current scene), `viewed` goes
   * null while our Vue-rendered controls are still showing from the previous render, and every button throws
   * `Cannot read properties of null`. Re-sync from `this.combats` before delegating, since a click on a
   * `.combat-control` button only happens when Vue's own context still believes a combat is being viewed.
   */
  protected override async _onClickAction (event: PointerEvent, target: HTMLElement): Promise<void> {
    if (!this.viewed && (event.target as HTMLElement | null)?.closest('.combat-control')) {
      this.viewed = this.combats.find(c => c.active) ?? this.combats[0] ?? null;
    }
    try {
      await super._onClickAction(event, target);
    } finally {
      const combat = this.viewed;
      const bonus = combat && getActiveBonusRound(combat);
      if (target instanceof HTMLButtonElement && target.dataset.action === 'nextTurn' && combat && bonus && !game.user?.isGM) {
        // Core re-enables the button after awaiting the request, even if the tracker already rendered the next turn.
        const participant = bonus.currentIndex === null ? undefined : bonus.participants[bonus.currentIndex];
        const combatant = participant && combat.combatants.get(participant.combatantId);
        target.disabled = !(game.user && combatant && canEndOwnedBonusTurn(combat, combatant, game.user));
      }
    }
  }
}

export { CombatTrackerSrd35e };
