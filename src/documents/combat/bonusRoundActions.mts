import { applyTotalDefenseAE } from '@actors/creature/logic/combatConditionAEs.mjs';
import { STANDARD_ACTION } from '@constants/actionEconomy.mjs';
import { TOTAL_DEFENSE_CONDITION_ID } from '@constants/conditions.mjs';
import { spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatSrd35e } from '@documents/combat/CombatSrd35e.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';

import { getActiveBonusBudgetId, getActiveBonusRound, runBonusRoundTask } from './bonusRoundStore.mjs';

const BONUS_TOTAL_DEFENSE_REQUEST = 'bonusTotalDefense';

function requireBonusTurnParticipant(combat: CombatSrd35e, combatantId: string, roundId: string, revision: number, userId: string) {
  const round = getActiveBonusRound(combat);
  if (!combat.started || !round || round.id !== roundId || round.revision !== revision
    || round.currentIndex === null || round.participants[round.currentIndex]?.combatantId !== combatantId) {
    throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
  }
  const combatant = combat.combatants.get(combatantId);
  const token = combatant?.token;
  const actor = combatant?.actor;
  const user = game.users.get(userId);
  if (!combatant || !token || !actor || !user || (!user.isGM && !token.testUserPermission(user, 'OWNER'))) {
    throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionNotAuthorized'));
  }
  const budgetId = getActiveBonusBudgetId(combat, combatant.id);
  if (!budgetId) throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
  return { combatant, actor, token, budgetId };
}

async function performBonusTotalDefense(combat: CombatSrd35e, combatantId: string, roundId: string, revision: number, userId: string): Promise<void> {
  await runBonusRoundTask(combat, async () => {
    const { combatant, actor, budgetId } = requireBonusTurnParticipant(combat, combatantId, roundId, revision, userId);
    if (actor.statuses.has(TOTAL_DEFENSE_CONDITION_ID)) {
      throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.AlreadyDefending'));
    }
    const spent = await spendAction(combatant, [STANDARD_ACTION], budgetId);
    if (!spent) throw new Error(game.i18n.localize('srd35e.COMBAT.Maneuver.NoStandardAction'));
    try {
      await applyTotalDefenseAE(actor);
    } catch (error) {
      ui.notifications.error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.DefensePartialFailure'));
      throw error;
    }
  });
}

async function requestBonusTotalDefense(combat: CombatSrd35e, combatantId: string): Promise<void> {
  const round = getActiveBonusRound(combat);
  if (!combat.id || !round || !game.user?.id) throw new Error(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
  if (game.user.isGM && game.users.activeGM?.id === game.user.id) {
    await performBonusTotalDefense(combat, combatantId, round.id, round.revision, game.user.id);
  } else {
    await requestGm(BONUS_TOTAL_DEFENSE_REQUEST, { combatId: combat.id, combatantId, roundId: round.id, revision: round.revision });
  }
}

export { BONUS_TOTAL_DEFENSE_REQUEST, performBonusTotalDefense, requestBonusTotalDefense, requireBonusTurnParticipant };
