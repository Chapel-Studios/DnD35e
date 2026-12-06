import type { ActorSrd35e } from '@actors/baseActor/index.mjs';
import { getActiveBonusBudgetId, getActiveBonusRound } from '@documents/combat/bonusRoundStore.mjs';
import type { CombatantSrd35e } from '@documents/combat/combatant/CombatantSrd35e.mjs';

function getItemActionBudget(actor: ActorSrd35e): { combatant: CombatantSrd35e; bonusRoundId?: string; combatUuid?: string } | null {
  const combat = game.combat;
  if (!combat?.started) return null;
  const candidates = combat.getCombatantsByActor(actor.id) as CombatantSrd35e[];
  if (!candidates.length) return null;
  const round = getActiveBonusRound(combat);
  const currentId = round?.currentIndex === null || round?.currentIndex === undefined
    ? undefined
    : round.participants[round.currentIndex]?.combatantId;
  const combatant = round
    ? candidates.find(candidate => candidate.id === currentId && candidate.actor?.uuid === actor.uuid)
    : candidates[0];
  if (!combatant) {
    ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ItemOutsideTurn'));
    return null;
  }
  const bonusRoundId = getActiveBonusBudgetId(combat, combatant.id);
  if (bonusRoundId === null) {
    ui.notifications.warn(game.i18n.localize('srd35e.COMBAT.BONUS_ROUND.ItemOutsideTurn'));
    return null;
  }
  if (bonusRoundId !== undefined) {
    if (!combat.uuid) throw new Error('Cannot track an item action without a combat UUID.');
    return { combatant, bonusRoundId, combatUuid: combat.uuid };
  }
  return { combatant };
}

export { getItemActionBudget };
