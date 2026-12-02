import { FULL_ROUND_ACTION } from '@constants/actionEconomy.mjs';
import { VUE_APP_CLASS } from '@constants/cssClasses.mjs';
import type { BonusRound } from '@documents/combat/bonusRounds.mjs';
import { BonusRoundAlreadyActiveError, createPendingBonusRound, editPendingBonusRound, saveAndStartBonusRound } from '@documents/combat/bonusRoundStore.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import type { BonusRoundPlan, BonusRoundPlanRow, CombatTrackerTurn } from '@documents/combat/combatTrackerTypes.mjs';
import { SYSTEM_ID } from '@settings/shared.mjs';
import { useVueAppBaseMixin } from '@vueApps/VueAppBaseMixin.mjs';
import type { App, Component } from 'vue';
import { createApp } from 'vue';

import BonusRoundPlanner from './BonusRoundPlanner.vue';

const { ApplicationV2 } = foundry.applications.api;

class BonusRoundPlannerConfig extends useVueAppBaseMixin(ApplicationV2) {
  static override DEFAULT_OPTIONS = foundry.utils.mergeObject(super.DEFAULT_OPTIONS, {
    id: 'dnd35e-bonus-planner-{id}',
    tag: 'div',
    classes: [SYSTEM_ID, VUE_APP_CLASS],
    position: { width: 860, height: 'auto' },
    window: { title: 'dnd35e.COMBAT.BONUS_ROUND.Create', icon: 'fas fa-calendar-plus', resizable: true },
  }, { inplace: false });

  readonly #combat: CombatDnd35e;
  readonly #round: Pick<BonusRound, 'id' | 'revision'> | undefined;
  readonly #plan: BonusRoundPlan;

  constructor(combat: CombatDnd35e, turns: readonly CombatTrackerTurn[], round?: BonusRound) {
    super();
    this.#combat = combat;
    this.#round = round ? { id: round.id, revision: round.revision } : undefined;
    const rows: BonusRoundPlanRow[] = turns.map(turn => ({
      combatantId: turn.id, name: turn.name, active: false, unavailable: false, grants: [FULL_ROUND_ACTION],
    }));
    const participants = (round?.participants ?? []).map(participant => {
      const row = rows.find(candidate => candidate.combatantId === participant.combatantId);
      return {
        combatantId: participant.combatantId,
        name: row?.name ?? participant.combatantId,
        active: true,
        unavailable: !row,
        grants: [...participant.grants],
      };
    });
    const participantIds = new Set(participants.map(participant => participant.combatantId));
    this.#plan = { roundCount: round?.roundIds.length ?? 1, participants: [...participants, ...rows.filter(row => !participantIds.has(row.combatantId))] };
  }

  protected override get vueComponent(): Component {
    return BonusRoundPlanner;
  }

  protected override _createVueApp(): App {
    return createApp(this.vueComponent, {
      initialPlan: this.#plan,
      editing: !!this.#round,
      onSave: this.#save.bind(this),
      onCancel: () => void this.close(),
    });
  }

  async #save(plan: BonusRoundPlan, start: boolean): Promise<void> {
    const participants = plan.participants.filter(row => row.active).map(row => ({
      combatantId: row.combatantId,
      grants: [...row.grants],
    }));
    try {
      if (start) {
        const result = await saveAndStartBonusRound(this.#combat, participants, plan.roundCount, this.#round);
        if (!result.started) {
          console.error('dnd35e | Could not start bonus-round plan', result.error);
          ui.notifications.error('dnd35e.COMBAT.BONUS_ROUND.StartFailedPending', { localize: true });
        }
      } else if (this.#round) {
        await editPendingBonusRound(this.#combat, this.#round.id, this.#round.revision, participants, plan.roundCount);
      } else {
        await createPendingBonusRound(this.#combat, participants, plan.roundCount);
      }
    } catch (error) {
      if (error instanceof BonusRoundAlreadyActiveError) {
        ui.notifications.error('dnd35e.COMBAT.BONUS_ROUND.AlreadyActive', { localize: true });
        return;
      }
      console.error('dnd35e | Could not save bonus-round plan', error);
      ui.notifications.error(this.#round ? 'dnd35e.COMBAT.BONUS_ROUND.EditFailed' : 'dnd35e.COMBAT.BONUS_ROUND.SetupFailed', { localize: true });
      return;
    }
    await this.close();
  }
}

export { BonusRoundPlannerConfig };
