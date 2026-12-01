import { type ActionEconomyType,MOVE_ACTION } from '@constants/actionEconomy.mjs';
import { PRONE_CONDITION_ID } from '@constants/conditions.mjs';
import { getActiveBonusBudgetId, getActiveBonusRound, runBonusRoundTask } from '@documents/combat/bonusRoundStore.mjs';
import { spendAction } from '@documents/combat/combatant/combatantActionEconomy.mjs';
import type { CombatantDnd35e } from '@documents/combat/combatant/CombatantDnd35e.mjs';
import type { CombatDnd35e } from '@documents/combat/CombatDnd35e.mjs';
import { DROP_PRONE_MOVEMENT_ACTION, STAND_UP_MOVEMENT_ACTION } from '@documents/token/logic/movementActionGating.mjs';
import { applyProneToggle } from '@documents/token/logic/proneToggle.mjs';
import { requestGm } from '@helpers/gmRequests.mjs';
import type { TokenDocumentDnd35e } from '@scene/index.mjs';
import { buildProneToggleCard } from '@source/dice/index.mjs';

import type { Creature } from '../Creature.mjs';

const DROP_OR_STAND_ACTIONS = [
  DROP_PRONE_MOVEMENT_ACTION,
  STAND_UP_MOVEMENT_ACTION,
] as const;

const BONUS_STAND_UP_REQUEST = 'bonusStandUp';

type DropOrStandAction = typeof DROP_OR_STAND_ACTIONS[number];

async function performBonusStandUp(
  combat: CombatDnd35e,
  combatantId: string,
  roundId: string,
  revision: number,
  userId: string
): Promise<void> {
  await runBonusRoundTask(combat, async () => {
    const round = getActiveBonusRound(combat);
    if (!combat.started || !round || round.id !== roundId || round.revision !== revision
      || round.currentIndex === null || round.participants[round.currentIndex]?.combatantId !== combatantId) {
      throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
    }
    const combatant = combat.combatants.get(combatantId);
    const token = combatant?.token;
    const actor = combatant?.actor;
    const user = game.users.get(userId);
    if (!combatant || !token || !actor || !user || (!user.isGM && !token.testUserPermission(user, 'OWNER'))) {
      throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.StandNotAuthorized'));
    }
    if (!actor.statuses.has(PRONE_CONDITION_ID)) throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.AlreadyStanding'));
    const budgetId = getActiveBonusBudgetId(combat, combatant.id);
    if (!budgetId) throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
    const spent = await spendAction(combatant, [MOVE_ACTION], budgetId);
    if (!spent) throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.NoStandAction'));
    try {
      await applyProneToggle(actor, token, false);
      await buildProneToggleCard(combatant, actor, false, true, spent, budgetId);
    } catch (error) {
      ui.notifications.error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.StandPartialFailure'));
      throw error;
    }
  });
}

const performStandUpOrDropProne = async (
  actor: Creature,
  token: TokenDocumentDnd35e,
  action: DropOrStandAction
): Promise<boolean> => {
  if (!actor) return false;

  const droppedProne = action === DROP_PRONE_MOVEMENT_ACTION;
  const combat = game.combat;
  const tokenId = token.id;
  const combatant = combat?.started && tokenId
    ? (combat.getCombatantsByToken(tokenId)[0] as CombatantDnd35e | undefined)
    : undefined;

  // Standing up is a move action (SRD); dropping prone is free. Spend before toggling
  // so a combatant with no move action left can't stand up at all.
  let spentTiers: ActionEconomyType[] = [];
  if (!droppedProne && combatant) {
    const budgetId = getActiveBonusBudgetId(combat!, combatant.id);
    if (budgetId === null) {
      ui.notifications.warn(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.NotCurrentParticipant'));
      return false;
    }
    if (budgetId !== undefined) {
      try {
        const round = getActiveBonusRound(combat!);
        if (!round || !combat?.id || !game.user?.id || combatant.token?.uuid !== token.uuid) {
          throw new Error(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.ActionTurnChanged'));
        }
        if (game.user.isGM && game.users.activeGM?.id === game.user.id) {
          await performBonusStandUp(combat, combatant.id, round.id, round.revision, game.user.id);
        } else {
          await requestGm(BONUS_STAND_UP_REQUEST, {
            combatId: combat.id, combatantId: combatant.id, roundId: round.id, revision: round.revision,
          });
        }
        return true;
      } catch (error) {
        console.error('dnd35e | Could not stand up during a bonus turn', error);
        ui.notifications.error(error instanceof Error ? error.message : String(error));
        return false;
      }
    }
    const spent = await spendAction(combatant, [MOVE_ACTION]);
    if (!spent) {
      ui.notifications.warn(game.i18n.localize('dnd35e.COMBAT.BONUS_ROUND.NoStandAction'));
      return false;
    }
    spentTiers = spent;
  }

  await applyProneToggle(actor, token, droppedProne);
  if (combatant) await buildProneToggleCard(combatant, actor, droppedProne, !droppedProne, spentTiers);
  return true;
};

export { BONUS_STAND_UP_REQUEST, performBonusStandUp, performStandUpOrDropProne };
