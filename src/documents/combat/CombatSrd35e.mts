/**
 * CombatSrd35e — client-side Combat document subclass.
 *
 * poc.10 Story A:
 * - `_onStartRound()` auto-applies Flat-Footed to every combatant's actor on combat's
 *   actual first round, silently (no chat card — the condition's own token status icon is
 *   sufficient). Story B adds `_onStartTurn()` (action economy reset) to this same class
 *   additively.
 * - `rollInitiative()` bypasses Foundry's built-in formula-based initiative entirely (this
 *   codebase has no `getRollData()`/`@attr` bridge — see WISHLIST.md) and instead calls
 *   `Creature.rollInitiativeCheck()` per combatant, which opens the D20 roll dialog, evaluates a
 *   `D20Roll`, posts a chat card, and sets `combatant.update({ initiative })` itself. The
 *   tracker's per-row roll button always calls this with a single id (dialog shown); the
 *   "Roll All"/"Roll NPCs" buttons call it with multiple ids at once — showing a modal per
 *   combatant in that case would be unusable, so bulk rolls skip the dialog. Passes
 *   `combatant.token` through explicitly (poc.10 Story I follow-up) — `Actor#token` only
 *   identifies the owning token of a synthetic (unlinked) actor, so a linked Character's
 *   per-token GM preview toggle (`gmViewMode.mts`) would otherwise never be seen by
 *   `rollInitiativeCheck()`, regardless of which specific placed token is actually rolling.
 *
 * Foundry v14's real client-side `Combat` class calls `_onStartRound`/`_onStartTurn` with a
 * `context` parameter at runtime even though the bundled `.d.mts` was stale on this (patched
 * locally in `types/foundry/client/documents/combat.d.mts` — see phase-10-basic-combat.md §10.1).
 *
 * @module
 */
import { Creature } from '@actors/creature/index.mjs';
import type { CombatRoundEventContext, CombatTurnEventContext } from '@client/_types.mjs';
import type { RollInitiativeOptions } from '@client/documents/combat.mjs';
import type { DatabaseDeleteCallbackOptions } from '@common/abstract/_types.mjs';
import type EmbeddedCollection from '@common/abstract/embedded-collection.mjs';
import { FLAT_FOOTED_CONDITION_ID } from '@constants/conditions.mjs';
import { isActiveGm } from '@helpers/gmRequests.mjs';
import { recoverAmmo } from '@items/physical/ammo/logic/ammoRecovery.mjs';
import { hasRecoverableAmmo } from '@items/physical/ammo/logic/ammoRecoveryQueue.mjs';
import { COMBAT_KEYS } from '@settings/combat/constants.mjs';
import { getSystemSetting } from '@settings/shared/systemSettings.mjs';

import { requestBonusTurn } from './bonusRoundRequests.mjs';
import { advanceActiveBonusRound, getActiveBonusRound, rewindActiveBonusRound } from './bonusRoundStore.mjs';
import { resetActionEconomy } from './combatant/combatantActionEconomy.mjs';
import type { CombatantSrd35e } from './combatant/CombatantSrd35e.mjs';
import { resetMovementSession } from './combatant/movementSession.mjs';

class CombatSrd35e extends foundry.documents.Combat {
  declare readonly combatants: EmbeddedCollection<CombatantSrd35e<this>>;

  private async navigateBonusRound(direction: 'next' | 'previous' | 'nextRound' | 'previousRound'): Promise<boolean> {
    const active = getActiveBonusRound(this);
    if (!active) return false;
    if (!game.user?.isGM && direction === 'next' && active.currentIndex !== null) {
      try {
        await requestBonusTurn(this, active);
      } catch (error) {
        console.error('srd35e | Could not advance bonus turn', error);
        ui.notifications.error(error instanceof Error ? error.message : String(error));
      }
      return true;
    }
    if (!game.user?.isGM || game.users?.activeGM?.id !== game.user.id) {
      ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.ActiveGmOnly', { localize: true });
      return true;
    }
    if (direction === 'next' || direction === 'nextRound') {
      if (active.currentIndex === null) {
        ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.AwaitingEnd', { localize: true });
        return true;
      }
      await advanceActiveBonusRound(this, active.id, direction === 'nextRound', direction === 'nextRound');
    } else {
      if (direction === 'previousRound' && active.currentRound === 0) {
        ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.FirstRound', { localize: true });
        return true;
      }
      if (active.currentRound === 0 && active.currentIndex === 0) {
        ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.FirstTurn', { localize: true });
        return true;
      }
      await rewindActiveBonusRound(this, active.id, direction === 'previousRound');
    }
    return true;
  }

  override async nextTurn(): Promise<this> {
    if (!await this.navigateBonusRound('next')) return super.nextTurn();
    return this;
  }

  override async nextRound(): Promise<this> {
    if (!await this.navigateBonusRound('nextRound')) return super.nextRound();
    return this;
  }

  override async previousTurn(): Promise<this> {
    if (!await this.navigateBonusRound('previous')) return super.previousTurn();
    return this;
  }

  override async previousRound(): Promise<this> {
    if (!await this.navigateBonusRound('previousRound')) return super.previousRound();
    return this;
  }

  /**
   * `super.endCombat()` is only a confirm dialog that deletes on "yes", with no hook between
   * confirmation and deletion. Ammunition recovery must run there (and can cancel the end), so
   * we only defer to core when nothing is queued.
   */
  override async endCombat(): Promise<this> {
    if (getActiveBonusRound(this)) {
      ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.ResolveBeforeEnding', { localize: true });
      return this;
    }
    if (!hasRecoverableAmmo(this)) return super.endCombat();
    if (!isActiveGm()) {
      ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.ActiveGmOnly', { localize: true });
      return this;
    }

    const automatic = getSystemSetting(COMBAT_KEYS.USE_AUTO_AMMO_RECOVERY);
    const content = `<p>${game.i18n.localize('COMBAT.EndConfirmation')}</p>`;
    const choice = automatic
      ? await foundry.applications.api.DialogV2.confirm({
        window: { icon: 'fa-solid fa-xmark', title: 'COMBAT.EndTitle' },
        content,
        modal: true,
      })
      : await foundry.applications.api.DialogV2.wait({
        window: { icon: 'fa-solid fa-xmark', title: 'COMBAT.EndTitle' },
        content: `${content}<p>${game.i18n.localize('srd35e.COMBAT.AMMO_RECOVERY.EndWarning')}</p>`,
        buttons: [
          { action: 'recover', label: 'srd35e.COMBAT.AMMO_RECOVERY.RecoverAndEnd', icon: 'fa-solid fa-bullseye' },
          { action: 'ignore', label: 'srd35e.COMBAT.AMMO_RECOVERY.IgnoreAndEnd', icon: 'fa-solid fa-xmark' },
          { action: 'cancel', label: 'COMMON.Cancel', default: true },
        ],
        modal: true,
      });
    if (choice !== true && choice !== 'recover' && choice !== 'ignore') return this;
    if (choice !== 'ignore') {
      try {
        await recoverAmmo(this);
      } catch (error) {
        console.error('srd35e | Could not recover ammunition before ending combat', error);
        ui.notifications.error('srd35e.COMBAT.AMMO_RECOVERY.Failed', { localize: true });
        return this;
      }
      if (hasRecoverableAmmo(this)) {
        ui.notifications.warn('srd35e.COMBAT.AMMO_RECOVERY.NewAmmo', { localize: true });
        return this;
      }
    }
    await this.delete();
    return this;
  }

  protected override async _preDelete(
    options: DatabaseDeleteCallbackOptions,
    user: foundry.documents.BaseUser
  ): Promise<boolean | void> {
    if (getActiveBonusRound(this)) {
      ui.notifications.warn('srd35e.COMBAT.BONUS_ROUND.ResolveBeforeEnding', { localize: true });
      return false;
    }
    return super._preDelete(options, user);
  }

  protected override async _onStartRound(context: CombatRoundEventContext): Promise<void> {
    await super._onStartRound(context);
    if (context.round !== 1) return; // only combat's actual first round applies Flat-Footed (Story A)
    const applications = this.combatants.map((combatant) =>
      combatant.actor?.toggleStatusEffect(FLAT_FOOTED_CONDITION_ID, { active: true })
    );
    await Promise.all(applications);
  }

  protected override async _onStartTurn(combatant: CombatantSrd35e<this>, context: CombatTurnEventContext): Promise<void> {
    await super._onStartTurn(combatant, context);
    const actor = combatant.actor;
    if (context.round === 1) await actor?.toggleStatusEffect(FLAT_FOOTED_CONDITION_ID, { active: false }); // Flat-Footed ends at the start of the first turn of combat
    // Charge/Defensive Fighting/Total Defense (poc.10 Story E, §10.7) last "until your next turn" —
    // expire natively via their own `duration: { value: 1, units: 'turns' }` (see conditions.mts);
    // no manual clearing needed here, Foundry's ActiveEffectRegistry handles turnStart expiry.
    if (actor instanceof Creature) await resetActionEconomy(combatant, actor);
    await resetMovementSession(combatant);
  }

  override async rollInitiative(ids: string | string[], _options?: RollInitiativeOptions): Promise<this> {
    const idList = Array.isArray(ids) ? ids : [ids];
    // Rolling several combatants at once (Roll All/Roll NPCs) would otherwise pop a modal
    // dialog per combatant in sequence — skip the dialog for bulk rolls, keep it for the
    // tracker's single-row roll button.
    const skipDialog = idList.length > 1;
    for (const id of idList) {
      const combatant = this.combatants.get(id);
      if (!combatant) continue;
      const actor = combatant.actor;
      if (actor instanceof Creature) {
        await actor.rollInitiativeCheck({ skipDialog, token: combatant.token });
      }
    }

    return this;
  }
}

export { CombatSrd35e };
